import unittest

import numpy as np
from PIL import Image

from app.restoration import prepare_pixelation_repair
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
