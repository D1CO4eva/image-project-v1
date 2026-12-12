# EtchLab

EtchLab is a browser-based image workbench for preparing artwork for laser workflows. It includes Real-ESRGAN upscaling, U²-Net background removal with SAM-guided Magic Select, image tiling, manual adjustments, DeepSeek-guided edits, and black-and-white laser preparation. Processing runs in the app container; source uploads and results use temporary memory or disk and are not persisted after the request.

## Tools

- **Upscale:** Real-ESRGAN general, anime, and animation models at 2×, 3×, or 4×.
- **Cut out:** Full U²-Net foreground extraction with color decontamination and optional alpha matting for hair and soft edges. Guided Magic Select uses SAM point prompts: add Keep points to multiple subjects and Exclude points to correct the selection. Magic Select allows up to 32 points and 12 requests per hour per running instance; its model downloads on first use.
- **Tile:** Even grid splitting with individually numbered PNGs in a ZIP archive.
- **Edit:** Live local preview with centered crop ratios, fine pixel crop controls, rotation, resizing, brightness, contrast, saturation, and monochrome. Built-in looks, undo/redo, reset, and original comparison keep changes reversible until PNG export.
- **AI edit:** DeepSeek analyzes a reduced image preview and a natural-language request, then the app applies validated brightness, contrast, color, sharpness, and grayscale adjustments to the full-size source. DeepSeek receives the preview and request. It returns an edit plan, not image pixels; object removal and higher-resolution generation are not supported by this feature. AI requests are limited to five per hour per running instance (up to ten per hour across the service's two-instance cap).
- **Laser prep:** Live source/prepared comparison with brightness, contrast, gamma, transparency-background, threshold, Floyd–Steinberg, and inversion controls. Exports a 1-bit PNG at the original pixel dimensions plus a settings summary; laser power, speed, and material settings remain in the user's laser software.

The app accepts PNG, JPEG, WebP, BMP, and TIFF files up to 24 MB and 12 megapixels. AI upscaling is limited to 48 megapixels of output; the browser selects the largest scale that fits that limit for each uploaded image. Threshold, dither, and background-removal output should be previewed in the user's laser software before production.

## Run locally with Docker

The container uses the Linux Real-ESRGAN ncnn Vulkan build and Mesa's software Vulkan driver. This allows the bundled model workflow to run on Cloud Run's CPU instances; processing speed depends on image dimensions and available CPU.

```sh
docker build -t etchlab .
docker run --rm -p 8080:8080 etchlab
```

Open `http://localhost:8080`.

The original Windows command-line wrapper remains available in `upscale.py`; see [README_windows.md](README_windows.md).

## Google Cloud deployment

Cloud Build uses `cloudbuild.yaml` to build a Linux container, run an HTTP smoke check across the deterministic image operations, push the commit-tagged image to Artifact Registry, and deploy the Cloud Run service. The intended trigger watches pushes to `main`, so merging a pull request to `main` publishes that revision. The `deepseek-api-key` Secret Manager secret is attached to Cloud Run at deployment; the runtime service account needs Secret Manager Secret Accessor permission.

Defaults in the build config:

- Project: `image-project-v1`
- Region: `us-east1`
- Artifact Registry repository: `image-project-v1`
- Cloud Run service: `image-project-v1`
- Cloud Run: 8 vCPU, 16 GiB memory, concurrency 1, 0–2 instances, 600 second request timeout

The service is configured for unauthenticated access with a two-instance cap. The DeepSeek API key is kept in Secret Manager and is never sent to the browser. Uploaded images are processed in temporary memory or disk and are not saved after a request. Cloud Run logs service events and errors; don't log image contents or user files. Public access means anyone with the URL can submit images; the AI endpoint has a per-instance request cap.

Before the first deployment, create the Artifact Registry repository and runtime service account, grant the Cloud Build deploy identity Artifact Registry Writer and Cloud Run Admin, allow it to act as the runtime service account, connect GitHub to Cloud Build, and create a push-to-`main` trigger using `cloudbuild.yaml`. Cloud Build, Cloud Run, and Artifact Registry APIs must be enabled.

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for upstream software and model attributions.
