"""Deploy an existing container image to a Cloud Run region via API v2.

Preserve the existing regional compute, scaling, secret and identity settings.
Configure GPU inference in us-east4 and forward upscales from us-east1.
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request


API_ROOT = "https://run.googleapis.com/v2"


def access_token() -> str:
    result = subprocess.run(
        [shutil.which("gcloud") or "gcloud", "auth", "print-access-token"],
        check=True,
        capture_output=True,
        text=True,
    )
    return result.stdout.strip()


def api_request(token: str, method: str, url: str, payload: dict | None = None) -> dict:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    request = urllib.request.Request(
        url,
        data=data,
        method=method,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        message = error.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Cloud Run API returned HTTP {error.code}: {message}") from error


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", required=True)
    parser.add_argument("--region", required=True)
    parser.add_argument("--service", required=True)
    parser.add_argument("--image", required=True)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--stage", action="store_true", help="Leave existing traffic on the current revision")
    mode.add_argument("--promote", action="store_true", help="Move traffic to the already staged image")
    args = parser.parse_args()

    service_name = f"projects/{args.project}/locations/{args.region}/services/{args.service}"
    service_url = f"{API_ROOT}/{service_name}"
    token = access_token()
    service = api_request(token, "GET", service_url)
    containers = service.get("template", {}).get("containers", [])
    if len(containers) != 1:
        raise RuntimeError(
            f"Expected one container in {service_name}; found {len(containers)}."
        )

    gpu = args.region == "us-east4"
    if args.region not in {"us-east4", "us-east1"}:
        raise ValueError("Unsupported region")
    update = {"name": service_name, "etag": service["etag"]}
    masks = ["traffic"]
    latest = {"type": "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST", "percent": 100}
    existing = service.get("trafficStatuses", [])
    if any(t.get("tag") not in (None, "checkcuda") for t in existing) or sum(
        t.get("percent") == 100 for t in existing
    ) != 1:
        raise RuntimeError("Review existing traffic splits first")
    if args.promote:
        revision = api_request(token, "GET", f"{API_ROOT}/{service['latestCreatedRevision']}")
        ready = any(c["type"] == "Ready" and c["state"] == "CONDITION_SUCCEEDED"
                    for c in revision.get("conditions", []))
        if containers[0]["image"] != args.image or not ready:
            raise RuntimeError("Expected image is not the latest ready revision")
        update["traffic"] = [latest]
    else:
        if gpu and service["template"].get("nodeSelector", {}).get("accelerator") != "nvidia-l4":
            raise RuntimeError("An L4 is required for the inference revision")
        container = containers[0]
        container["image"] = args.image
        variables = [v for v in container.get("env", []) if v["name"] not in {
            "UPSCALE_GPU", "UPSCALE_TILE_SIZE", "UPSCALE_FORWARD"
        }]
        settings = {"UPSCALE_GPU":"1", "UPSCALE_TILE_SIZE":"512"} if gpu else {"UPSCALE_FORWARD":"1"}
        container["env"] = variables + [{"name": k, "value": v} for k, v in settings.items()]
        update["template"] = {"containers": containers, "maxInstanceRequestConcurrency": 2 if gpu else 1}
        masks.extend(["template.containers", "template.maxInstanceRequestConcurrency"])
        update["traffic"] = [latest]
        if args.stage:
            active = next(t for t in existing if t.get("percent") == 100)
            update["traffic"] = [{
                "type": "TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION",
                "revision": active["revision"].split("/")[-1], "percent": 100,
            }]
            if gpu:
                update["traffic"].append({"type": latest["type"], "tag": "checkcuda"})
    query = urllib.parse.urlencode({"updateMask": ",".join(masks)})
    operation = api_request(token, "PATCH", f"{service_url}?{query}", update)
    operation_url = f"{API_ROOT}/{operation['name']}"
    deadline = time.monotonic() + 600

    while not operation.get("done"):
        if time.monotonic() >= deadline:
            raise TimeoutError(f"Timed out waiting for {operation['name']}.")
        time.sleep(5)
        operation = api_request(token, "GET", operation_url)

    if operation.get("error"):
        raise RuntimeError(f"Cloud Run deployment failed: {operation['error']}")

    revision = operation.get("response", {}).get("latestCreatedRevision", "unknown")
    print(f"Deployed {args.image} to {args.region}; revision: {revision}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(str(error), file=sys.stderr)
        raise SystemExit(1)
