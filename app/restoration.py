"""Reconstruct the sample grid of screenshots that contain enlarged pixels."""

from dataclasses import dataclass
from math import ceil

import numpy as np
from PIL import Image, ImageFilter


@dataclass(frozen=True)
class PixelationRepair:
    image: Image.Image
    # Crop of the original image in normalized coordinates of the recovered grid.
    crop: tuple[float, float, float, float]


def refine_photo_detail(grid: Image.Image, restored: Image.Image) -> Image.Image:
    """Preserve model contours and bring out subtle texture at native model resolution."""
    # Taper the adjustments where the local contrast indicates a strong edge.
    luma = restored.convert("L")
    local_range = np.asarray(luma.filter(ImageFilter.MaxFilter(5)), dtype=np.float32)
    local_range -= np.asarray(luma.filter(ImageFilter.MinFilter(5)))
    tone_mask = np.clip((32 - local_range) / 20, 0, 1)
    detail_mask = Image.fromarray(np.rint(np.clip((49 - local_range) / 32, 0, 1) * 255).astype(np.uint8))
    detail_mask = np.asarray(detail_mask.filter(ImageFilter.GaussianBlur(1)), dtype=np.float32) / 255

    # Use the reconstructed grid for tone, with the model supplying the texture.
    reference = grid.resize(restored.size, Image.Resampling.BICUBIC)
    blur = ImageFilter.GaussianBlur(2)
    tone_correction = np.asarray(reference.filter(blur), dtype=np.float32)
    tone_correction -= np.asarray(restored.filter(blur))
    tone_correction *= 0.55 * tone_mask[:, :, None]
    detail = np.asarray(luma.filter(ImageFilter.GaussianBlur(0.6)), dtype=np.float32)
    detail -= np.asarray(luma.filter(blur))
    detail = np.clip(1.2 * detail, -11, 11) * detail_mask
    tone_correction += detail[:, :, None]
    tone_correction += np.asarray(restored)
    np.rint(tone_correction, out=tone_correction)
    return Image.fromarray(np.clip(tone_correction, 0, 255, out=tone_correction).astype(np.uint8))


def _grid_axis(edges: np.ndarray, origin: int) -> tuple[float, float] | None:
    """Estimate cell width and boundary phase from repeated changes in brightness."""
    if len(edges) < 48 or edges.mean() < 0.25:
        return None

    centered = edges - edges.mean()
    fft_size = 16 * (1 << (len(edges) - 1).bit_length())
    spectrum = np.abs(np.fft.rfft(centered, n=fft_size))
    # Ignore fine noise, broad scene structures and periods with too few repetitions.
    low = ceil(fft_size / min(32, len(edges) / 8))
    high = fft_size // 3
    strongest = float(spectrum[low:high + 1].max())
    if strongest < 0.32 * edges.sum():
        return None

    # A strong cell boundary produces harmonics. Pick the lowest comparable peak.
    peaks = np.flatnonzero(
        (spectrum[low:high + 1] >= 0.94 * strongest)
        & (spectrum[low:high + 1] >= spectrum[low - 1:high])
        & (spectrum[low:high + 1] >= spectrum[low + 1:high + 2])
    )
    bin_index = low + (int(peaks[0]) if peaks.size else int(np.argmax(spectrum[low:high + 1])))
    period = fft_size / bin_index
    boundary_positions = origin + 1 + np.arange(len(edges))
    phase = np.dot(centered, np.exp(-2j * np.pi * boundary_positions / period))
    boundary = (-np.angle(phase) * period / (2 * np.pi)) % period
    return period, boundary


def _samples(length: int, period: float, boundary: float) -> tuple[np.ndarray, float, float]:
    first_boundary = boundary - period
    cells = ceil((length - first_boundary) / period)
    centers = first_boundary + (np.arange(cells) + 0.5) * period
    indices = np.clip(np.floor(centers).astype(int), 0, length - 1)
    grid_width = cells * period
    return indices, -first_boundary / grid_width, (length - first_boundary) / grid_width


def prepare_pixelation_repair(image: Image.Image) -> PixelationRepair | None:
    """Sample inside mosaic cells before inference so the model sees the underlying low-res image.

    Require strong periodic edges on both axes and similar cell sizes. Otherwise
    keep the input intact. A single periodic axis could be a fence or fabric.
    """
    width, height = image.size
    x = max(0, (width - 1024) // 2)
    y = max(0, (height - 1024) // 2)
    sample = image.crop((x, y, min(width, x + 1024), min(height, y + 1024)))
    gray = np.asarray(sample.convert("L"), dtype=np.float32)
    # Ignore the screenshot border when measuring periodic edges.
    gray = gray[4:-4, 4:-4]
    if min(gray.shape) < 49:
        return None

    horizontal = _grid_axis(np.abs(np.diff(gray, axis=1)).mean(axis=0), x + 4)
    vertical = _grid_axis(np.abs(np.diff(gray, axis=0)).mean(axis=1), y + 4)
    if horizontal is None or vertical is None:
        return None
    if max(horizontal[0], vertical[0]) > min(horizontal[0], vertical[0]) * 1.15:
        return None

    columns, left, right = _samples(width, *horizontal)
    rows, top, bottom = _samples(height, *vertical)
    pixels = np.asarray(image.convert("RGB"))
    return PixelationRepair(Image.fromarray(pixels[np.ix_(rows, columns)]), (left, top, right, bottom))
