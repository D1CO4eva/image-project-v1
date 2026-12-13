import io

import numpy as np
from PIL import Image


def png(image: Image.Image) -> bytes:
    stream = io.BytesIO()
    image.save(stream, format="PNG")
    return stream.getvalue()


def reference_photo() -> Image.Image:
    """A continuous-tone fixture with curved edges, a highlight, and fine variation."""
    y, x = np.mgrid[0:192, 0:240]
    oval = np.clip(95 - np.sqrt((x - 103)**2 + ((y - 96) * 1.25)**2), 0, 18)
    highlight = 67 * np.exp(-((x - 126)**2 + (y - 62)**2) / 230)
    pixel = (25 + 0.18*x + 0.22*y + 4.9*oval + highlight).clip(0, 255)
    rgb = np.stack((pixel, pixel * 0.84 + 12, pixel * 0.66 + 18), axis=2)
    return Image.fromarray(rgb.astype(np.uint8))


def pixelate(image: Image.Image, step: int = 6) -> Image.Image:
    return image.resize((image.width // step, image.height // step), Image.Resampling.BOX).resize(
        image.size, Image.Resampling.NEAREST
    )
