# Third-party software and model notices

## Real-ESRGAN

EtchLab uses the Real-ESRGAN ncnn Vulkan executable and model files. The upstream Real-ESRGAN project is distributed under the BSD 3-Clause License. The Linux executable is downloaded from the upstream `v0.2.5.0` release during the container build. Model files in `models/` originate from the Real-ESRGAN ncnn Vulkan release bundled with the original project.

- Project: https://github.com/xinntao/Real-ESRGAN
- Linux release: https://github.com/xinntao/Real-ESRGAN/releases/tag/v0.2.5.0
- License: https://github.com/xinntao/Real-ESRGAN/blob/master/LICENSE

## U²-Net and SAM / rembg

Automatic background removal uses the `rembg` Python package and the full U²-Net model (`u2net`) distributed by rembg. Guided Magic Select uses the SAM ViT-B model weights distributed by rembg. The rembg source code is MIT-licensed; U²-Net and Segment Anything Model weights are released under Apache-2.0.

- rembg: https://github.com/danielgatis/rembg
- U²-Net: https://github.com/xuebinqin/U-2-Net
- Segment Anything: https://github.com/facebookresearch/segment-anything
- Apache License 2.0: https://www.apache.org/licenses/LICENSE-2.0
- MIT License: https://opensource.org/license/mit

## Python packages

FastAPI, Uvicorn, Pillow, python-multipart, ONNX Runtime, and rembg retain their respective upstream licenses and notices. Their packages are pinned in `requirements.txt`.

## CUDA upscaling

The GPU runtime uses PyTorch 2.7.1 with CUDA 12.8 and the official Real-ESRGAN checkpoints for x4plus, Anime6B, general x4v3 and animevideov3. Network definitions follow the [upstream inference configuration](https://github.com/xinntao/Real-ESRGAN/blob/master/inference_realesrgan.py). See [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN/blob/master/LICENSE), [BasicSR](https://github.com/XPixelGroup/BasicSR/blob/master/LICENSE) and [PyTorch](https://github.com/pytorch/pytorch/blob/main/LICENSE) for their respective notices.
