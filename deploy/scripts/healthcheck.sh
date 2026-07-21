#!/usr/bin/env bash

set -euo pipefail

URL="${1:-http://127.0.0.1:3000/api/v1/ready}"

echo "Checking: $URL"

curl \
  --fail \
  --silent \
  --show-error \
  --max-time 10 \
  "$URL"

echo
echo "Health check passed."
