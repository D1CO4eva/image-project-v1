from __future__ import annotations

import base64
import io
import json
import logging
import os
import re
import subprocess
import tempfile
import urllib.error
import urllib.request
import zipfile
from collections import deque
from contextlib import asynccontextmanager
from pathlib import Path
from threading import Lock
from time import monotonic
from typing import Literal
from urllib.parse import quote

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageDraw, ImageEnhance, ImageOps, UnidentifiedImageError

from app.restoration import prepare_pixelation_repair, refine_photo_detail

ROOT = Path(__file__).resolve().parent.parent
STATIC = Path(__file__).resolve().parent / "static"
UPSCALE_BIN = Path(os.getenv("REALESRGAN_BIN", "/opt/realesrgan/realesrgan-ncnn-vulkan"))
MODEL_DIR = Path(os.getenv("REALESRGAN_MODELS", str(ROOT / "models")))
MAX_UPLOAD_BYTES = 24 * 1024 * 1024
MAX_PIXELS = 12_000_000
MAX_UPSCALE_OUTPUT_PIXELS = 96_000_000
UPSCALE_SCALES = (2, 3, 4, 6, 8, 10, 12, 16, 20)
GPU_MODELS = {
    "realesr-general-x4v3": ("fast", "realesr-general-x4v3.pth"),
    "realesrgan-x4plus": ("high-detail", "RealESRGAN_x4plus.pth"),
    "realesrgan-x4plus-anime": ("anime", "RealESRGAN_x4plus_anime_6B.pth"),
    "realesr-animevideov3": ("animation", "realesr-animevideov3.pth"),
}
PHOTO_MODELS = {"realesr-general-x4v3", "realesrgan-x4plus"}
USE_GPU = os.getenv("UPSCALE_GPU") == "1"
GPU_ORIGIN = "https://image-project-v1-i2cd7plpoq-uk.a.run.app"
FORWARD_UPSCALE = os.getenv("UPSCALE_FORWARD") == "1"
DEFAULT_MODEL = "realesr-general-x4v3" if USE_GPU or FORWARD_UPSCALE else "realesrgan-x4plus"


@asynccontextmanager
async def lifespan(app: FastAPI):
    if USE_GPU:
        from app.torch_upscale import warm_up

        warm_up(GPU_MODELS, MODEL_DIR)
    elif os.getenv("K_SERVICE") and not FORWARD_UPSCALE:
        raise RuntimeError("Cloud Run requires a GPU or an explicit GPU destination.")
    yield


app = FastAPI(title="EtchLab", docs_url=None, redoc_url=None, lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://image-project-v1-i2cd7plpoq-ue.a.run.app",
        "https://image-project-v1-749938871572.us-east1.run.app",
        "https://www.asptemple.org",
        "https://asptemple.org",
    ],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
    expose_headers=["Content-Disposition", "Server-Timing", "X-EtchLab-Restoration"],
)
app.mount("/static", StaticFiles(directory=STATIC), name="static")
_rembg_session = None
_sam_session = None
_magic_limit_lock = Lock()
_magic_requests: deque[float] = deque()
MAGIC_REQUESTS_PER_HOUR = 12
MAGIC_REQUEST_WINDOW_SECONDS = 3600
_rembg_lock = Lock()
_ai_limit_lock = Lock()
_ai_requests: deque[float] = deque()
DEEPSEEK_URL = "https://api.deepseek.com/chat/completions"
AI_REQUESTS_PER_HOUR = 5
AI_REQUEST_WINDOW_SECONDS = 3600


@app.get("/", response_class=HTMLResponse)
def home() -> str:
    html = (STATIC / "index.html").read_text(encoding="utf-8")
    origin = GPU_ORIGIN if FORWARD_UPSCALE and not USE_GPU else ""
    return (
        html.replace("GPU_ORIGIN_PLACEHOLDER", origin)
        .replace("FAST_GENERAL_PLACEHOLDER", "yes" if USE_GPU or FORWARD_UPSCALE else "no")
        .replace("UPSCALE_SCALES_PLACEHOLDER", ",".join(map(str, UPSCALE_SCALES)))
        .replace("UPSCALE_PIXEL_LIMIT_PLACEHOLDER", str(MAX_UPSCALE_OUTPUT_PIXELS))
    )


def _image(data: bytes) -> Image.Image:
    try:
        image = Image.open(io.BytesIO(data))
        if image.format not in {"PNG", "JPEG", "WEBP", "BMP", "TIFF"}:
            raise HTTPException(415, "Use a PNG, JPEG, WebP, BMP, or TIFF image.")
        if image.width * image.height > MAX_PIXELS:
            raise HTTPException(413, "This image is too large. The limit is 12 megapixels.")
        image.load()
        return ImageOps.exif_transpose(image)
    except HTTPException:
        raise
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise HTTPException(415, "The uploaded file is not a readable image.") from exc


def _encoded(image: Image.Image, fmt: str = "PNG", quality: int = 92) -> bytes:
    stream = io.BytesIO()
    if fmt == "JPEG" and image.mode not in ("RGB", "L"):
        background = Image.new("RGB", image.size, "white")
        if "A" in image.getbands():
            background.paste(image, mask=image.getchannel("A"))
        else:
            background.paste(image.convert("RGB"))
        image = background
    image.save(stream, format=fmt, quality=quality)
    return stream.getvalue()


def _attachment(payload: bytes, name: str, content_type: str = "image/png") -> Response:
    safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", name).strip("._") or "edited-image"
    headers = {"Content-Disposition": f'attachment; filename="{safe_name}"', "Cache-Control": "no-store"}
    # Cloud Run caps HTTP/1 responses at 32 MiB unless they are streamed.
    if len(payload) > 32 * 1024 * 1024:
        chunk_size = 256 * 1024
        chunks = (payload[start:start + chunk_size] for start in range(0, len(payload), chunk_size))
        return StreamingResponse(chunks, media_type=content_type, headers=headers)
    return Response(payload, media_type=content_type, headers=headers)


def _deepseek_plan(image: Image.Image, instruction: str) -> dict:
    api_key = os.getenv("DEEPSEEK_API_KEY", "").strip()
    if not api_key:
        raise HTTPException(503, "AI Edit is not configured on this deployment.")
    instruction = instruction.strip()
    if not instruction or len(instruction) > 500:
        raise HTTPException(400, "Describe the change in 1 to 500 characters.")

    # Send only a downsized visual analysis copy. Apply the returned plan to the
    # full-resolution image held by this request; no upload is persisted.
    preview = image.copy()
    preview.thumbnail((1536, 1536), Image.Resampling.LANCZOS)
    preview_payload = _encoded(preview.convert("RGB"), "JPEG", 82)
    image_url = "data:image/jpeg;base64," + base64.b64encode(preview_payload).decode("ascii")
    prompt = (
        "You are a careful global-tone assistant for an image workspace. Inspect the supplied image and the user's request. "
        "Return only a JSON object with keys summary, brightness, contrast, saturation, sharpness, grayscale. "
        "summary is a short plain-language description. The four numeric values are multipliers in [0.75,1.25]; "
        "use 1.0 for unchanged and change only controls that clearly help. grayscale is boolean. Choose subtle, image-aware global adjustments that preserve natural colors, skin tones, highlights, and shadow detail. "
        "Do not claim local/selective edits, object or background removal, content generation, cropping, or upscaling; "
        "those operations are unavailable. If the requested change cannot be represented by these controls, "
        "return neutral values and say briefly in summary what this tool can do instead. Describe the actual adjustment, not a guaranteed visual outcome. User request: " + instruction
    )
    body = json.dumps({
        "model": "deepseek-flash",
        "messages": [{"role": "user", "content": [
            {"type": "text", "text": prompt},
            {"type": "image_url", "image_url": {"url": image_url}},
        ]}],
        "response_format": {"type": "json_object"},
        "max_tokens": 300,
        "temperature": 0.1,
    }).encode("utf-8")
    request = urllib.request.Request(
        DEEPSEEK_URL, data=body,
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=45) as response:
            raw = json.loads(response.read(64 * 1024))
        plan = json.loads(raw["choices"][0]["message"]["content"])
    except urllib.error.HTTPError as exc:
        # Never relay provider body; it may contain sensitive diagnostics.
        if exc.code in (401, 403):
            raise HTTPException(503, "DeepSeek rejected the configured API key.") from exc
        raise HTTPException(502, "DeepSeek could not analyze this image. Please retry.") from exc
    except (urllib.error.URLError, TimeoutError, KeyError, IndexError, TypeError, ValueError) as exc:
        raise HTTPException(502, "DeepSeek could not analyze this image. Please retry.") from exc

    if not isinstance(plan, dict):
        raise HTTPException(502, "DeepSeek returned an unusable edit plan. Please retry.")
    summary = plan.get("summary")
    if not isinstance(summary, str):
        raise HTTPException(502, "DeepSeek returned an unusable edit plan. Please retry.")
    safe_plan = {"summary": summary[:240], "grayscale": plan.get("grayscale") is True}
    for key in ("brightness", "contrast", "saturation", "sharpness"):
        value = plan.get(key, 1.0)
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not 0.75 <= value <= 1.25:
            raise HTTPException(502, "DeepSeek returned an unsafe edit plan. Please retry.")
        safe_plan[key] = float(value)
    return safe_plan


def _check_ai_rate_limit() -> None:
    now = monotonic()
    with _ai_limit_lock:
        while _ai_requests and now - _ai_requests[0] >= AI_REQUEST_WINDOW_SECONDS:
            _ai_requests.popleft()
        if len(_ai_requests) >= AI_REQUESTS_PER_HOUR:
            raise HTTPException(429, "AI Edit is limited to 5 requests per hour per running instance.")
        _ai_requests.append(now)


def _check_magic_rate_limit() -> None:
    now = monotonic()
    with _magic_limit_lock:
        while _magic_requests and now - _magic_requests[0] >= MAGIC_REQUEST_WINDOW_SECONDS:
            _magic_requests.popleft()
        if len(_magic_requests) >= MAGIC_REQUESTS_PER_HOUR:
            raise HTTPException(429, "Magic Select is limited to 12 requests per hour per running instance.")
        _magic_requests.append(now)


@app.post("/api/ai-edit")
def ai_edit(file: UploadFile = File(...), instruction: str = Form(...)) -> Response:
    # Keep the public API-key-backed endpoint bounded. The limit is per instance;
    # Cloud Run currently runs at most two instances.
    _check_ai_rate_limit()
    data = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "The upload limit is 24 MB.")
    if not data:
        raise HTTPException(400, "Choose an image first.")
    image = _image(data)
    plan = _deepseek_plan(image, instruction)
    enhancers = {"brightness": "Brightness", "contrast": "Contrast", "saturation": "Color", "sharpness": "Sharpness"}
    for key, enhancer_name in enhancers.items():
        if plan[key] != 1.0:
            image = ImageEnhance.__dict__[enhancer_name](image).enhance(plan[key])
    if plan["grayscale"]:
        image = ImageOps.grayscale(image)
    response = _attachment(_encoded(image), f"{Path(file.filename or 'image').stem[:80]}_ai_edit.png")
    response.headers["X-EtchLab-AI-Summary"] = quote(plan["summary"][:240])
    response.headers["Access-Control-Expose-Headers"] = "X-EtchLab-AI-Summary"
    return response


def _local_upscale(image: Image.Image, model: str, scale: int) -> bytes:
    if not UPSCALE_BIN.is_file() or not MODEL_DIR.is_dir():
        raise HTTPException(503, "The upscaling engine is not available in this deployment.")
    with tempfile.TemporaryDirectory(prefix="etchlab-") as folder:
        source = Path(folder) / "source.png"
        target = Path(folder) / "upscaled.png"
        image.save(source, format="PNG")
        engine_env = os.environ.copy()
        if os.name != "nt":
            engine_env.setdefault("VK_ICD_FILENAMES", "/usr/share/vulkan/icd.d/lvp_icd.x86_64.json")
        try:
            result = subprocess.run(
                [str(UPSCALE_BIN), "-i", str(source), "-o", str(target), "-m", str(MODEL_DIR),
                 "-n", model, "-s", str(scale), "-t", "256"],
                capture_output=True, text=True, timeout=540, check=False, env=engine_env,
            )
        except subprocess.TimeoutExpired as exc:
            raise HTTPException(504, "Upscaling took too long. Try a smaller source image.") from exc
        if result.returncode != 0 or not target.is_file():
            detail = (result.stderr or result.stdout or "No diagnostic was returned.")[-1200:]
            raise HTTPException(503, f"The upscaling engine could not process this image: {detail}")
        return target.read_bytes()


def _encode_upscale(
    image: Image.Image,
    size: tuple[int, int],
    timings: dict,
    crop: tuple[float, float, float, float] | None = None,
    detail_grid: Image.Image | None = None,
) -> bytes:
    if detail_grid is not None:
        detail_started = monotonic()
        image = refine_photo_detail(detail_grid, image)
        timings["photo_detail_ms"] = round((monotonic() - detail_started) * 1000, 2)
    if crop is not None or image.size != size:
        resize_started = monotonic()
        box = None
        if crop is not None:
            left, top, right, bottom = crop
            box = (left * image.width, top * image.height, right * image.width, bottom * image.height)
        image = image.resize(size, Image.Resampling.LANCZOS, box=box)
        timings["final_resize_ms"] = round((monotonic() - resize_started) * 1000, 2)

    encode_started = monotonic()
    stream = io.BytesIO()
    image.save(stream, format="PNG", compress_level=1)
    timings["encode_ms"] = round((monotonic() - encode_started) * 1000, 2)
    return stream.getvalue()


@app.post("/api/process")
def process_image(
    file: UploadFile = File(...),
    operation: str = Form(...),
    model: str = Form(DEFAULT_MODEL),
    scale: int = Form(4),
    restoration: Literal["standard", "pixelation", "photo-detail"] = Form("standard"),
    rows: int = Form(2),
    columns: int = Form(2),
    tile_overlap: int = Form(0),
    rotation: int = Form(0),
    width: int = Form(0),
    height: int = Form(0),
    brightness: float = Form(1.0),
    contrast: float = Form(1.0),
    saturation: float = Form(1.0),
    grayscale: bool = Form(False),
    crop_x: int = Form(0),
    crop_y: int = Form(0),
    crop_width: int = Form(0),
    crop_height: int = Form(0),
    threshold: int = Form(128),
    laser_method: str = Form("threshold"),
    invert: bool = Form(False),
    laser_brightness: float = Form(1.0),
    laser_contrast: float = Form(1.0),
    laser_gamma: float = Form(1.0),
    laser_transparent: str = Form("white"),
    alpha_matting: bool = Form(False),
    sam_prompt_json: str = Form("[]"),
) -> Response:
    global _rembg_session, _sam_session
    started = monotonic()
    if operation == "upscale" and FORWARD_UPSCALE and not USE_GPU:
        # Old browser bundles and API clients keep their multipart POST on redirect.
        return RedirectResponse(f"{GPU_ORIGIN}/api/process", status_code=307)
    data = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "The upload limit is 24 MB.")
    if not data:
        raise HTTPException(400, "Choose an image first.")
    image = _image(data)
    stem = Path(file.filename or "image").stem[:80]

    if operation == "upscale":
        if model not in GPU_MODELS or scale not in UPSCALE_SCALES:
            raise HTTPException(400, "Choose a supported model and scale.")
        if restoration == "photo-detail" and model not in PHOTO_MODELS:
            raise HTTPException(400, "Photo detail requires a General model.")
        output_pixels = image.width * image.height * scale * scale
        if output_pixels > MAX_UPSCALE_OUTPUT_PIXELS:
            max_scale = max(
                available for available in UPSCALE_SCALES
                if image.width * image.height * available ** 2 <= MAX_UPSCALE_OUTPUT_PIXELS
            )
            raise HTTPException(
                413,
                f"At {scale}× this image would exceed the {MAX_UPSCALE_OUTPUT_PIXELS // 1_000_000} MP output limit. "
                f"Choose {max_scale}× or lower, or use a smaller image.",
            )
        timings: dict = {}
        repair = None
        if restoration != "standard":
            repair_started = monotonic()
            repair = prepare_pixelation_repair(image)
            timings["repair_prepare_ms"] = round((monotonic() - repair_started) * 1000, 2)
        inference_input = repair.image if repair else image
        inference_scale = 4 if repair else min(scale, 4)
        crop = repair.crop if repair else None
        output_size = (image.width * scale, image.height * scale)
        name = f"{stem}_{scale}x.png"
        repair_status = "no-grid"
        detail_grid = None
        inference_model = model
        if repair is not None:
            repair_status = "applied"
            if restoration == "photo-detail":
                inference_model = "realesrgan-x4plus"
                detail_grid = repair.image
                repair_status = "photo-detail"

        if not USE_GPU:
            if inference_model == "realesr-general-x4v3":
                raise HTTPException(503, "Fast general requires a CUDA deployment.")
            payload = _local_upscale(inference_input, inference_model, inference_scale)
            if repair or scale > 4:
                with Image.open(io.BytesIO(payload)) as restored:
                    payload = _encode_upscale(restored, output_size, timings, crop, detail_grid)
            response = _attachment(payload, name)
            if restoration != "standard":
                response.headers["X-EtchLab-Restoration"] = repair_status
            return response

        from app.torch_upscale import upscale

        kind, weights = GPU_MODELS[inference_model]
        try:
            restored = upscale(inference_input, inference_scale, MODEL_DIR / weights, kind=kind, timings=timings)
            payload = _encode_upscale(restored, output_size, timings, crop, detail_grid)
        except Exception as exc:
            logging.exception("CUDA upscale failed for %s", kind)
            raise HTTPException(503, "Upscaling failed. Please retry.") from exc
        duration = round((monotonic() - started) * 1000, 2)
        print(json.dumps({
            "event": "upscale_timing", "engine": "cuda", "model": model, "scale": scale,
            "inference_model": inference_model, "restoration_scale": inference_scale, "restoration": restoration,
            "pixel_grid_repaired": repair is not None,
            "inference_width": inference_input.width, "inference_height": inference_input.height,
            "width": image.width, "height": image.height, "output_bytes": len(payload),
            "handler_total_ms": duration, **timings,
        }), flush=True)
        response = _attachment(payload, name)
        if restoration != "standard":
            response.headers["X-EtchLab-Restoration"] = repair_status
        response.headers["Server-Timing"] = (
            f"handler;dur={duration}, inference;dur={timings['inference_and_copy_ms']}, "
            f"png;dur={timings['encode_ms']}"
        )
        if "final_resize_ms" in timings:
            response.headers["Server-Timing"] += f", resize;dur={timings['final_resize_ms']}"
        return response

    if operation in {"remove-background", "magic-select"}:
        try:
            from rembg import new_session, remove

            remove_kwargs = {}
            if operation == "magic-select":
                try:
                    prompts = json.loads(sam_prompt_json)
                except (TypeError, json.JSONDecodeError) as exc:
                    raise HTTPException(400, "The Magic Select points are invalid.") from exc
                if not isinstance(prompts, list) or not 1 <= len(prompts) <= 32:
                    raise HTTPException(400, "Add between 1 and 32 Magic Select points.")
                for prompt in prompts:
                    if (not isinstance(prompt, dict) or prompt.get("type") != "point"
                            or not isinstance(prompt.get("label"), int) or isinstance(prompt.get("label"), bool)
                            or prompt.get("label") not in (0, 1)
                            or not isinstance(prompt.get("data"), list) or len(prompt["data"]) != 2
                            or any(not isinstance(value, (int, float)) or isinstance(value, bool)
                                   for value in prompt["data"])):
                        raise HTTPException(400, "The Magic Select points are invalid.")
                    x, y = prompt["data"]
                    if not (0 <= x < image.width and 0 <= y < image.height):
                        raise HTTPException(400, "A Magic Select point is outside the image.")
                if not any(point["label"] == 1 for point in prompts):
                    raise HTTPException(400, "Add at least one Keep point on a subject.")
                _check_magic_rate_limit()
                remove_kwargs = {"sam_prompt": prompts}

            with _rembg_lock:
                if operation == "magic-select":
                    if _sam_session is None:
                        _sam_session = new_session("sam", sam_model="sam_vit_b_01ec64", sam_quant=True)
                    session = _sam_session
                    suffix = "_magic_cutout.png"
                else:
                    if _rembg_session is None:
                        _rembg_session = new_session("u2net")
                    session = _rembg_session
                    suffix = "_cutout.png"
                cutout = remove(
                    data,
                    session=session,
                    alpha_matting=alpha_matting,
                    alpha_matting_foreground_threshold=240,
                    alpha_matting_background_threshold=10,
                    alpha_matting_erode_size=10,
                    decontaminate=True,
                    post_process_mask=False,
                    force_return_bytes=True,
                    **remove_kwargs,
                )
            return _attachment(cutout, f"{stem}{suffix}")
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(503, "Background removal could not run. Please retry in a moment.") from exc

    if operation == "split":
        if not (1 <= rows <= 12 and 1 <= columns <= 12 and rows * columns <= 64):
            raise HTTPException(400, "Choose a grid of at most 64 tiles.")
        if not 0 <= tile_overlap <= 512:
            raise HTTPException(400, "Tile overlap must be between 0 and 512 pixels.")
        if tile_overlap * 2 >= min(image.width / columns, image.height / rows):
            raise HTTPException(400, "Overlap must be less than half the width and height of each tile.")
        archive = io.BytesIO()
        manifest = ["tile,row,column,x,y,width,height"]
        tile_previews: list[tuple[str, Image.Image]] = []
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as bundle:
            for row in range(rows):
                top = round(row * image.height / rows)
                bottom = round((row + 1) * image.height / rows)
                for col in range(columns):
                    left = round(col * image.width / columns)
                    right = round((col + 1) * image.width / columns)
                    x0, y0 = max(0, left - tile_overlap), max(0, top - tile_overlap)
                    x1, y1 = min(image.width, right + tile_overlap), min(image.height, bottom + tile_overlap)
                    filename = f"{stem}_r{row + 1:02}_c{col + 1:02}.png"
                    tile = image.crop((x0, y0, x1, y1))
                    bundle.writestr(filename, _encoded(tile))
                    manifest.append(f"{filename},{row + 1},{col + 1},{x0},{y0},{tile.width},{tile.height}")
                    thumbnail = tile.copy()
                    thumbnail.thumbnail((150, 110), Image.Resampling.LANCZOS)
                    tile_previews.append((f"R{row + 1} · C{col + 1}", thumbnail.convert("RGB")))
            bundle.writestr(f"{stem}_tile_manifest.csv", "\n".join(manifest) + "\n")
            bundle.writestr(
                f"{stem}_README.txt",
                f"Tile layout: {rows} rows x {columns} columns\n"
                f"Source: {image.width} x {image.height} px\n"
                f"Overlap: {tile_overlap} px on each internal edge\n"
                "Tiles are numbered from the top-left, row by row. Use the CSV manifest for source coordinates.\n",
            )
            cell_width, cell_height = 170, 142
            contact_sheet = Image.new("RGB", (columns * cell_width, rows * cell_height), "#eef1f5")
            draw = ImageDraw.Draw(contact_sheet)
            for index, (label, thumbnail) in enumerate(tile_previews):
                col, row = index % columns, index // columns
                x, y = col * cell_width, row * cell_height
                contact_sheet.paste(thumbnail, (x + (cell_width - thumbnail.width) // 2, y + 4))
                draw.text((x + 8, y + 119), label, fill="#26334b")
            bundle.writestr(f"{stem}_tile_map.png", _encoded(contact_sheet))
        return _attachment(archive.getvalue(), f"{stem}_tiles.zip", "application/zip")

    if operation == "edit":
        if crop_width > 0 and crop_height > 0:
            x0, y0 = max(0, crop_x), max(0, crop_y)
            x1, y1 = min(image.width, x0 + crop_width), min(image.height, y0 + crop_height)
            if x1 <= x0 or y1 <= y0:
                raise HTTPException(400, "The crop rectangle must overlap the image.")
            image = image.crop((x0, y0, x1, y1))
        if rotation not in (0, 90, 180, 270):
            raise HTTPException(400, "Rotation must be 0, 90, 180, or 270 degrees.")
        if rotation:
            image = image.rotate(-rotation, expand=True)
        if not (0.25 <= brightness <= 2.0 and 0.25 <= contrast <= 2.0 and 0.0 <= saturation <= 2.0):
            raise HTTPException(400, "Brightness and contrast must be between 0.25 and 2, and saturation between 0 and 2.")
        if brightness != 1:
            image = ImageEnhance.Brightness(image).enhance(brightness)
        if contrast != 1:
            image = ImageEnhance.Contrast(image).enhance(contrast)
        if saturation != 1:
            image = ImageEnhance.Color(image).enhance(saturation)
        if grayscale:
            image = ImageOps.grayscale(image)
        if width or height:
            if not (0 <= width <= 12000 and 0 <= height <= 12000):
                raise HTTPException(400, "Output dimensions must be between 1 and 12,000 pixels.")
            if not width:
                width = max(1, round(image.width * height / image.height))
            if not height:
                height = max(1, round(image.height * width / image.width))
            if width * height > 24_000_000:
                raise HTTPException(413, "The edited output may not exceed 24 megapixels.")
            image = image.resize((width, height), Image.Resampling.LANCZOS)
        return _attachment(_encoded(image), f"{stem}_edited.png")

    if operation == "laser":
        if (not 0 <= threshold <= 255 or laser_method not in ("threshold", "dither")
                or not 0.5 <= laser_brightness <= 1.5 or not 0.5 <= laser_contrast <= 1.8
                or not 0.5 <= laser_gamma <= 2.0 or laser_transparent not in ("white", "black")):
            raise HTTPException(400, "Choose valid laser tone, transparency, and method settings.")
        rgba = image.convert("RGBA")
        background = Image.new("RGBA", rgba.size, (255, 255, 255, 255) if laser_transparent == "white" else (0, 0, 0, 255))
        background.alpha_composite(rgba)
        gray = ImageOps.grayscale(background)
        gray = gray.point(lambda value: max(0, min(255, round((value * laser_brightness - 128) * laser_contrast + 128))))
        gamma_lut = [round(255 * (value / 255) ** laser_gamma) for value in range(256)]
        gray = gray.point(gamma_lut)
        if laser_method == "dither":
            result = gray.convert("1", dither=Image.Dither.FLOYDSTEINBERG).convert("L")
        else:
            result = gray.point(lambda value: 255 if value >= threshold else 0, mode="1").convert("L")
        if invert:
            result = ImageOps.invert(result)
        result = result.convert("1")
        return _attachment(_encoded(result), f"{stem}_laser.png")

    raise HTTPException(400, "Choose a supported image operation.")


@app.get("/healthz")
def health() -> dict[str, str]:
    return {"status": "ok"}
