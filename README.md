# EtchLab

EtchLab is a browser-based image workbench for preparing artwork for laser workflows. It includes Real-ESRGAN upscaling, U²-Net background removal with SAM-guided Magic Select, image tiling, manual adjustments, DeepSeek-guided edits, and black-and-white laser preparation. Processing runs in the app container; source uploads and results use temporary memory or disk and are not persisted after the request.

## Tools

- **Upscale:** Real-ESRGAN Fast General (x4v3), General (x4plus), Anime (Anime6B), and Animation (animevideov3) models. Export at 2×, 3×, 4×, 6×, 8×, 10×, 12×, 16×, or 20×. Exports above 4× use one 4× AI restoration pass followed by Lanczos resizing.
- **Cut out:** Full U²-Net foreground extraction with color decontamination and optional alpha matting for hair and soft edges. Guided Magic Select uses SAM point prompts: add Keep points to multiple subjects and Exclude points to correct the selection. Magic Select allows up to 32 points and 12 requests per hour per running instance; its model downloads on first use.
- **Tile:** Even grid splitting with individually numbered PNGs in a ZIP archive.
- **Edit:** Live local preview with centered crop ratios, fine pixel crop controls, rotation, resizing, brightness, contrast, saturation, and monochrome. Built-in looks, undo/redo, reset, and original comparison keep changes reversible until PNG export.
- **AI edit:** DeepSeek analyzes a reduced image preview and a natural-language request, then the app applies validated brightness, contrast, color, sharpness, and grayscale adjustments to the full-size source. DeepSeek receives the preview and request. It returns an edit plan, not image pixels; object removal and higher-resolution generation are not supported by this feature. AI requests are limited to five per hour per running instance (up to ten per hour across the service's two-instance cap).
- **Laser prep:** Live source/prepared comparison with brightness, contrast, gamma, transparency-background, threshold, Floyd–Steinberg, and inversion controls. Exports a 1-bit PNG at the original pixel dimensions plus a settings summary; laser power, speed, and material settings remain in the user's laser software.

The app accepts PNG, JPEG, WebP, BMP, and TIFF files up to 24 MB and 12 megapixels. Upscaling allows up to 96 megapixels of output. The browser previews the export dimensions and disables sizes that exceed that limit. Larger PNGs take additional time to resize, encode, and transfer. Threshold, dither, and background-removal output should be previewed in the user's laser software before production.

Enable **Repair pixelation** in Upscale for images with a repeating grid of enlarged square pixels. **Smooth edges** samples the underlying grid and runs the selected restoration model at 4×. With either General model selected, **Refine photo detail** runs the full General model on that grid, brings out local texture, and uses the grid’s tones to temper changes near soft areas. Both styles render a PNG at the selected export size. If detection finds no regular grid, the app uses standard upscaling and reports it. Fine texture lost from the source can remain soft.

For API callers, use `restoration=pixelation` for **Smooth edges** or `restoration=photo-detail` for **Refine photo detail** with `operation=upscale`. The response header `X-EtchLab-Restoration` reports `applied`, `photo-detail`, or `no-grid`. The default is `standard`.

## Run locally with Docker

The container uses the Linux Real-ESRGAN ncnn Vulkan build and Mesa's software Vulkan driver. This is for local development and build checks. Fast General requires the CUDA runtime.

```sh
docker build -t etchlab .
docker run --rm -p 8080:8080 etchlab
```

Open `http://localhost:8080`.

The original Windows command-line wrapper remains available in `upscale.py`; see [README_windows.md](README_windows.md).

## Google Cloud deployment

The existing service runs in two regions. The us-east1 workbench starts the us-east4 L4 service by requesting its health endpoint when the page opens. The browser submits upscale requests directly to us-east4. Older clients should follow HTTP 307 redirects for upscale POSTs on us-east1. The other tools continue to use their local endpoints.

Both services can scale to zero and have a two-instance cap. A cold GPU instance loads all four models, checks their output and warms CUDA before accepting a request. If the page has been idle, startup can add to the first request. A GPU error fails the job instead of running it on the CPU. Keep the us-east4 service configured with an L4, 8 vCPUs and 16 GiB RAM.

Cloud Build uses `cloudbuild.yaml` to smoke-check the CPU image, add the CUDA runtime and checkpoints, and update the existing us-east4 service before us-east1. The regional updater preserves runtime identities, secrets, scaling and GPU allocation. It configures two concurrent requests on each GPU instance and one on each CPU instance. For manual releases use `scripts/deploy_cloud_run_region.py --stage` with the project, service, region and image. Verify the tagged GPU revision before using `--promote` with the same image. Promote us-east4 first.

### Measuring 4× generation

In the integrated browser, upload a small JPEG and run all four models at 4×. The status measures the time from clicking Run until the PNG has been received. Verify the preview dimensions are four times the source in each direction. Repeat on both public URLs and record cold page load separately. Treat any error or result at or above 10 seconds as a miss.

Cloud Logging entries with `jsonPayload.event="upscale_timing"` contain the selected model, image dimensions, output size, cache hit, inference, PNG encoding and handler time. Compare these with request latency and the browser time to locate startup, queueing or transfer delays. Avoid logging source files and names.

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for upstream software and model attributions.

## Tests

The **Test Image Processor** workflow runs backend checks and the Chromium suite on pull requests that change the app or tests. After the workflow is on the default branch, open **GitHub → Actions → Test Image Processor → Run workflow** and choose `all`, `backend`, `upscale`, `restoration`, `cutout`, `tile`, `edit`, `ai-edit`, or `laser`. The Chromium job publishes its report and failure traces.

Run the backend checks locally from the repository root.

```sh
python -m pip install -r requirements.txt -r requirements-test.txt
python -m unittest discover -s tests -v
```

On Windows, point `REALESRGAN_BIN` at the bundled Windows executable with `$env:REALESRGAN_BIN = (Resolve-Path ./realesrgan-ncnn-vulkan.exe).Path`. Run Chromium with the full suite or filter it by a tag.

```sh
npm ci
npx playwright install chromium
npm run test:browser
npm run test:browser -- --grep @restoration
```

The Chromium setup starts an isolated local app. It runs real Real-ESRGAN and U²-Net, substitutes a SAM mask predictor, and provides a local DeepSeek response so it needs no provider keys. The Linux workflow uses the app's Docker image. GPU deployment still needs a separate live inference check.
