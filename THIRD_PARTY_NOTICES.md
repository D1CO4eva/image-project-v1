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
