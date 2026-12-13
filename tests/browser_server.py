"""Start the real app with deterministic SAM and DeepSeek responses for browser tests."""

import json
import os

import uvicorn
from fastapi import HTTPException
from PIL import Image, ImageDraw

from app import main


class TestPromptSession:
    def predict(self, image, *, sam_prompt, **kwargs):
        mask = Image.new("L", image.size)
        draw = ImageDraw.Draw(mask)
        for point in sam_prompt:
            x, y = point["data"]
            radius = 24 if point["label"] else 8
            draw.ellipse((x - radius, y - radius, x + radius, y + radius),
                         fill=255 if point["label"] else 0)
        return [mask]


@main.app.post("/__test__/deepseek", include_in_schema=False)
def mock_deepseek(payload: dict):
    content = payload["messages"][0]["content"]
    if not content[1]["image_url"]["url"].startswith("data:image/jpeg;base64,"):
        raise HTTPException(400, "Expected an image preview")
    plan = {"summary": "Converted to grayscale.", "grayscale": True}
    return {"choices": [{"message": {"content": json.dumps(plan)}}]}


if __name__ == "__main__":
    port = int(os.getenv("BROWSER_TEST_PORT", "8766"))
    main._sam_session = TestPromptSession()
    main.DEEPSEEK_URL = f"http://127.0.0.1:{port}/__test__/deepseek"
    os.environ["DEEPSEEK_API_KEY"] = "local-browser-test"
    uvicorn.run(main.app, host=os.getenv("BROWSER_TEST_HOST", "127.0.0.1"), port=port)
