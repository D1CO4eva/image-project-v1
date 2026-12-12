#!/bin/sh
set -eu
# The slim SDK image bundles Python without putting it on PATH.
sdk_python="$(gcloud info --format='value(basic.python_location)')"
exec "$sdk_python" scripts/deploy_cloud_run_region.py "$@"
