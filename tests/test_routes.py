import io
import json
import sys
import unittest
import zipfile
from types import SimpleNamespace
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient
from PIL import Image

from app import main
from tests.fixtures import pixelate, png, reference_photo


class RouteTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app)
        self.addCleanup(self.client.close)
        self.source = reference_photo()
        self.upload = png(self.source)

    def process(self, operation, payload=None, **form):
        return self.client.post("/api/process", data={"operation": operation, **form},
                                files={"file": ("fixture.png", payload or self.upload, "image/png")})

    @staticmethod
    def local_engine(image, model, scale):
        return png(image.resize((image.width * scale, image.height * scale), Image.Resampling.BICUBIC))

    def test_every_scale_preserves_exact_dimensions_and_caps_inference(self):
        with patch.object(main, "_local_upscale", wraps=self.local_engine) as engine:
            for scale in main.UPSCALE_SCALES:
                with self.subTest(scale=scale):
                    response = self.process("upscale", model="realesrgan-x4plus", scale=str(scale))
                    self.assertEqual(response.status_code, 200, response.text[:120] if response.status_code != 200 else "")
                    self.assertEqual(Image.open(io.BytesIO(response.content)).size,
                                     (self.source.width * scale, self.source.height * scale))
                    self.assertEqual(engine.call_args.args[2], min(scale, 4))

    def test_invalid_or_oversized_requests_fail_before_inference(self):
        with patch.object(main, "_local_upscale") as engine:
            self.assertEqual(self.process("upscale", scale="5").status_code, 400)
            self.assertEqual(self.process("upscale", restoration="unknown").status_code, 422)
            self.assertEqual(self.process("upscale", model="realesrgan-x4plus-anime",
                                          restoration="photo-detail").status_code, 400)
            too_large = png(Image.new("RGB", (512, 512)))
            response = self.process("upscale", payload=too_large, scale="20")
            self.assertEqual(response.status_code, 413)
            self.assertIn("Choose 16×", response.json()["detail"])
            engine.assert_not_called()

    def test_cuda_route_applies_repair_before_model_and_reports_restore_status(self):
        def upscale(image, scale, weights, *, kind, timings):
            timings["inference_and_copy_ms"] = 1
            return image.resize((image.width * scale, image.height * scale), Image.Resampling.BICUBIC)

        with patch.object(main, "USE_GPU", True), patch.dict(sys.modules, {
            "app.torch_upscale": SimpleNamespace(upscale=Mock(side_effect=upscale))
        }):
            engine = sys.modules["app.torch_upscale"].upscale
            mosaic = png(pixelate(self.source))
            for style, status, kind in [("pixelation", "applied", "fast"),
                                        ("photo-detail", "photo-detail", "high-detail")]:
                with self.subTest(style=style):
                    engine.reset_mock()
                    response = self.process("upscale", payload=mosaic, scale="8",
                                            model="realesr-general-x4v3", restoration=style)
                    self.assertEqual(response.status_code, 200)
                    self.assertEqual(response.headers["X-EtchLab-Restoration"], status)
                    self.assertEqual(Image.open(io.BytesIO(response.content)).size, (1920, 1536))
                    engine.assert_called_once()
                    self.assertLess(engine.call_args.args[0].width, 50)
                    self.assertEqual(engine.call_args.args[1], 4)
                    self.assertEqual(engine.call_args.kwargs["kind"], kind)
                    self.assertIn("resize;dur=", response.headers["Server-Timing"])

    def test_opt_in_repair_leaves_non_mosaic_output_identical(self):
        with patch.object(main, "_local_upscale", side_effect=self.local_engine):
            fields = {"model": "realesrgan-x4plus", "scale": "2"}
            default = self.process("upscale", **fields)
            self.assertEqual(default.status_code, 200)
            for style in ("pixelation", "photo-detail"):
                with self.subTest(style=style):
                    opted_in = self.process("upscale", restoration=style, **fields)
                    self.assertEqual(opted_in.headers["X-EtchLab-Restoration"], "no-grid")
                    self.assertEqual(opted_in.content, default.content)

    def test_tile_archive_contains_grid_tiles_and_manifest(self):
        response = self.process("split", rows="2", columns="3")
        self.assertEqual(response.status_code, 200)
        with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
            self.assertEqual(len(archive.read("fixture_tile_manifest.csv").splitlines()), 7)
            self.assertEqual(Image.open(io.BytesIO(archive.read("fixture_r01_c01.png"))).size, (80, 96))

    def test_edit_and_laser_return_expected_modes_and_sizes(self):
        edited = self.process("edit", width="120", grayscale="true")
        self.assertEqual(edited.status_code, 200)
        image = Image.open(io.BytesIO(edited.content))
        self.assertEqual((image.size, image.mode), ((120, 96), "L"))
        laser = self.process("laser", laser_method="dither")
        self.assertEqual(laser.status_code, 200)
        image = Image.open(io.BytesIO(laser.content))
        self.assertEqual((image.size, image.mode), (self.source.size, "1"))

    def test_magic_select_requires_a_valid_keep_point(self):
        points = [{"type": "point", "label": 0, "data": [100, 100]}]
        response = self.process("magic-select", sam_prompt_json=json.dumps(points))
        self.assertEqual(response.status_code, 400)
        self.assertIn("Keep point", response.json()["detail"])
