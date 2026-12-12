"""Deploy an existing container image to a Cloud Run region via API v2.

This preserves the service's region-specific template settings, including GPU
configuration, while replacing its container image with the image built by the
current Cloud Build run.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request


API_ROOT = "https://run.googleapis.com/v2"


def access_token() -> str:
    result = subprocess.run(
        ["gcloud", "auth", "print-access-token"],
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

    containers[0]["image"] = args.image
    update = {
        "name": service_name,
        "etag": service.get("etag"),
        "template": {"containers": containers},
    }
    query = urllib.parse.urlencode({"updateMask": "template.containers"})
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
