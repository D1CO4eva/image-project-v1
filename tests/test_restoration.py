import unittest

import numpy as np
from PIL import Image

from app.restoration import prepare_pixelation_repair, refine_photo_detail
from tests.fixtures import pixelate, reference_photo


class PixelationRepairTests(unittest.TestCase):
    def test_restoration_improves_a_mosaic_with_known_reference(self):
        reference = reference_photo()
        mosaic = pixelate(reference)
        repair = prepare_pixelation_repair(mosaic)
        self.assertIsNotNone(repair)
        self.assertIn(repair.image.width, range(39, 43))
        self.assertIn(repair.image.height, range(31, 35))

        width, height = repair.image.size
        left, top, right, bottom = repair.crop
        reconstructed = repair.image.resize(
            reference.size,
            Image.Resampling.LANCZOS,
            box=(left * width, top * height, right * width, bottom * height),
        )
        reference_pixels = np.asarray(reference, dtype=float)
        raw_error = np.mean(np.abs(reference_pixels - np.asarray(mosaic)))
        repaired_error = np.mean(np.abs(reference_pixels - np.asarray(reconstructed)))
        self.assertLess(repaired_error, raw_error * 0.7)

    def test_photo_detail_reduces_model_tone_shift_without_erasing_texture(self):
        grid = Image.new("RGB", (40, 32), (100, 115, 130))
        y, x = np.mgrid[0:128, 0:160]
        texture = 8 * ((x + y) % 2 * 2 - 1)
        reference = np.asarray(grid.resize((160, 128)), dtype=np.int16) + texture[:, :, None]
        model_output = Image.fromarray((reference + [22, -18, 25]).astype(np.uint8))

        result = refine_photo_detail(grid, model_output)
        self.assertEqual(result.size, model_output.size)
        pixels = np.asarray(result, dtype=np.int16)[8:-8, 8:-8]
        expected = reference[8:-8, 8:-8]
        original_error = np.abs(np.asarray(model_output, dtype=np.int16)[8:-8, 8:-8] - expected).mean()
        self.assertLess(np.abs(pixels - expected).mean(), original_error * 0.7)
        self.assertGreaterEqual(np.abs(np.diff(pixels, axis=1)).mean(), 14)

    def test_photo_detail_boosts_soft_texture_without_accentuating_hard_edges(self):
        y, x = np.mgrid[0:128, 0:160]
        tones = np.where(x < 80, 72, 176) + 8 * np.sin(2 * np.pi * y / 12)
        model_output = Image.fromarray(tones.astype(np.uint8)).convert("RGB")
        grid = model_output.resize((40, 32), Image.Resampling.BOX)

        result = np.asarray(refine_photo_detail(grid, model_output), dtype=float)[:, :, 0]
        original = np.asarray(model_output, dtype=float)[:, :, 0]
        self.assertGreater(result[12:-12, 20].std(), original[12:-12, 20].std())
        np.testing.assert_allclose(result[:, 79:81], original[:, 79:81], atol=1)

    def test_detection_survives_fractional_display_scale_and_crop(self):
        mosaic = pixelate(reference_photo()).resize((275, 220), Image.Resampling.NEAREST)
        repair = prepare_pixelation_repair(mosaic.crop((3, 4, 269, 211)))
        self.assertIsNotNone(repair)
        self.assertLess(repair.image.width, 44)
        self.assertLess(repair.image.height, 36)
        left, top, right, bottom = repair.crop
        self.assertTrue(0 <= left < right <= 1)
        self.assertTrue(0 <= top < bottom <= 1)

    def test_clean_photo_and_one_axis_patterns_keep_standard_path(self):
        x = np.arange(240)
        stripes = Image.fromarray(np.tile(((x // 6) % 2 * 255).astype(np.uint8), (192, 1)))
        for image in [reference_photo(), stripes, Image.new("RGB", (240, 192), "white"),
                      Image.new("RGB", (10, 10))]:
            with self.subTest(image=image):
                self.assertIsNone(prepare_pixelation_repair(image))
