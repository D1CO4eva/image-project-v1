"""CUDA tiled inference for Real-ESRGAN general, anime, and animation models."""

from __future__ import annotations

import io
import os
from pathlib import Path
from threading import Lock
from time import perf_counter

import numpy as np
import torch
from PIL import Image
from torch import nn
from torch.nn import functional as F


class ResidualDenseBlock(nn.Module):
    def __init__(self, features: int = 64, growth: int = 32) -> None:
        super().__init__()
        self.conv1 = nn.Conv2d(features, growth, 3, 1, 1)
        self.conv2 = nn.Conv2d(features + growth, growth, 3, 1, 1)
        self.conv3 = nn.Conv2d(features + 2 * growth, growth, 3, 1, 1)
        self.conv4 = nn.Conv2d(features + 3 * growth, growth, 3, 1, 1)
        self.conv5 = nn.Conv2d(features + 4 * growth, features, 3, 1, 1)
        self.lrelu = nn.LeakyReLU(0.2, inplace=True)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        x1 = self.lrelu(self.conv1(x))
        x2 = self.lrelu(self.conv2(torch.cat((x, x1), 1)))
        x3 = self.lrelu(self.conv3(torch.cat((x, x1, x2), 1)))
        x4 = self.lrelu(self.conv4(torch.cat((x, x1, x2, x3), 1)))
        x5 = self.conv5(torch.cat((x, x1, x2, x3, x4), 1))
        return x5 * 0.2 + x


class RRDB(nn.Module):
    def __init__(self, features: int = 64, growth: int = 32) -> None:
        super().__init__()
        self.rdb1 = ResidualDenseBlock(features, growth)
        self.rdb2 = ResidualDenseBlock(features, growth)
        self.rdb3 = ResidualDenseBlock(features, growth)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        out = self.rdb1(x)
        out = self.rdb2(out)
        out = self.rdb3(out)
        return out * 0.2 + x


class RRDBNet(nn.Module):
    """Real-ESRGAN RRDB network for general and Anime6B checkpoints."""

    def __init__(self, num_blocks: int = 23) -> None:
        super().__init__()
        self.conv_first = nn.Conv2d(3, 64, 3, 1, 1)
        self.body = nn.Sequential(*(RRDB() for _ in range(num_blocks)))
        self.conv_body = nn.Conv2d(64, 64, 3, 1, 1)
        self.conv_up1 = nn.Conv2d(64, 64, 3, 1, 1)
        self.conv_up2 = nn.Conv2d(64, 64, 3, 1, 1)
        self.conv_hr = nn.Conv2d(64, 64, 3, 1, 1)
        self.conv_last = nn.Conv2d(64, 3, 3, 1, 1)
        self.lrelu = nn.LeakyReLU(0.2, inplace=True)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        feat = self.conv_first(x)
        feat = feat + self.conv_body(self.body(feat))
        feat = self.lrelu(self.conv_up1(F.interpolate(feat, scale_factor=2, mode="nearest")))
        feat = self.lrelu(self.conv_up2(F.interpolate(feat, scale_factor=2, mode="nearest")))
        return self.conv_last(self.lrelu(self.conv_hr(feat)))


_models: dict[str, nn.Module] = {}
_model_lock = Lock()


class SRVGGNetCompact(nn.Module):
    """Official compact Real-ESRGAN general and animation networks."""

    def __init__(self, num_conv: int = 32) -> None:
        super().__init__()
        layers: list[nn.Module] = [nn.Conv2d(3, 64, 3, 1, 1), nn.PReLU(64)]
        for _ in range(num_conv):
            layers.extend((nn.Conv2d(64, 64, 3, 1, 1), nn.PReLU(64)))
        layers.extend((nn.Conv2d(64, 3 * 4 * 4, 3, 1, 1), nn.PixelShuffle(4)))
        self.body = nn.Sequential(*layers)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.body(x) + F.interpolate(x, scale_factor=4, mode="nearest")


def _load_model(kind: str, weights_path: Path) -> nn.Module:
    if kind in _models:
        return _models[kind]
    with _model_lock:
        if kind not in _models:
            if not torch.cuda.is_available():
                raise RuntimeError("The CUDA upscaling engine cannot see a GPU.")
            checkpoint = torch.load(weights_path, map_location="cpu", weights_only=True)
            state = checkpoint.get("params_ema", checkpoint.get("params"))
            if state is None:
                raise RuntimeError("The Real-ESRGAN weights file is incomplete.")
            if kind == "anime":
                model: nn.Module = RRDBNet(num_blocks=6)
            elif kind == "animation":
                model = SRVGGNetCompact(num_conv=16)
            elif kind == "fast":
                model = SRVGGNetCompact(num_conv=32)
            elif kind == "high-detail":
                model = RRDBNet(num_blocks=23)
            else:
                raise ValueError(f"Unsupported model {kind}")
            model.load_state_dict(state, strict=True)
            _models[kind] = model.eval().half().to(torch.device("cuda:0"))
    return _models[kind]


def upscale(
    image: Image.Image,
    scale: int,
    weights_path: Path,
    kind: str = "high-detail",
    timings: dict[str, float | bool] | None = None,
) -> bytes:
    """Run Real-ESRGAN on CUDA in overlapped tiles and return a PNG payload."""
    model_was_loaded = kind in _models
    started = perf_counter()
    model = _load_model(kind, weights_path)
    torch.cuda.synchronize()
    if timings is not None:
        timings["model_load_ms"] = round((perf_counter() - started) * 1000, 2)
        timings["model_cache_hit"] = model_was_loaded

    started = perf_counter()
    rgb = np.asarray(image.convert("RGB"), dtype=np.uint8)
    height, width = rgb.shape[:2]
    # Pillow already supplies the RGB order expected by the PyTorch models.
    source = torch.from_numpy(rgb.copy()).permute(2, 0, 1).unsqueeze(0).to(
        device="cuda:0", dtype=torch.float16
    ).div_(255.0)
    torch.cuda.synchronize()
    if timings is not None:
        timings["preprocess_ms"] = round((perf_counter() - started) * 1000, 2)

    tile_size = max(64, min(768, int(os.getenv("UPSCALE_TILE_SIZE", "384"))))
    tile_pad = 20 if kind in {"fast", "animation"} else 10
    output = np.empty((height * scale, width * scale, 3), dtype=np.uint8)
    torch.cuda.synchronize()
    inference_started = perf_counter()
    gpu_started = torch.cuda.Event(enable_timing=True)
    gpu_finished = torch.cuda.Event(enable_timing=True)
    gpu_started.record()
    resize_ms = 0.0
    with torch.inference_mode():
        for top in range(0, height, tile_size):
            bottom = min(top + tile_size, height)
            top_pad, bottom_pad = max(0, top - tile_pad), min(height, bottom + tile_pad)
            for left in range(0, width, tile_size):
                right = min(left + tile_size, width)
                left_pad, right_pad = max(0, left - tile_pad), min(width, right + tile_pad)
                result = model(source[:, :, top_pad:bottom_pad, left_pad:right_pad])
                crop = result[
                    0,
                    :,
                    (top - top_pad) * 4 : (bottom - top_pad) * 4,
                    (left - left_pad) * 4 : (right - left_pad) * 4,
                ]
                pixels = crop.float().clamp_(0, 1).mul_(255).round_().byte()
                pixels = pixels.permute(1, 2, 0).cpu().numpy()
                if scale != 4:
                    resize_started = perf_counter()
                    tile = Image.fromarray(pixels)
                    tile = tile.resize(((right - left) * scale, (bottom - top) * scale), Image.Resampling.LANCZOS)
                    pixels = np.asarray(tile)
                    resize_ms += (perf_counter() - resize_started) * 1000
                output[top * scale : bottom * scale, left * scale : right * scale] = pixels
                del result, crop, pixels
    gpu_finished.record()
    torch.cuda.synchronize()
    if timings is not None:
        timings["inference_and_copy_ms"] = round((perf_counter() - inference_started) * 1000, 2)
        timings["gpu_model_ms"] = round(gpu_started.elapsed_time(gpu_finished), 2)
        timings["tile_resize_ms"] = round(resize_ms, 2)

    enhanced = Image.fromarray(output)
    del source, output
    encode_started = perf_counter()
    stream = io.BytesIO()
    enhanced.save(stream, format="PNG", compress_level=1)
    if timings is not None:
        timings["encode_ms"] = round((perf_counter() - encode_started) * 1000, 2)
    return stream.getvalue()


def warm_up(models: dict[str, tuple[str, str]], directory: Path) -> None:
    """Fail startup before taking traffic if CUDA or a checkpoint is broken."""
    torch.set_num_threads(2)
    with torch.inference_mode():
        sample = torch.zeros((1, 3, 64, 64), device="cuda:0", dtype=torch.float16)
        for kind, filename in models.values():
            model = _load_model(kind, directory / filename)
            result = model(sample)
            if result.shape != (1, 3, 256, 256) or not torch.isfinite(result).all().item():
                raise RuntimeError(f"Invalid warm-up result for {kind}")
    print(f"Ready on {torch.cuda.get_device_name(0)} with {len(models)} upscale models", flush=True)
