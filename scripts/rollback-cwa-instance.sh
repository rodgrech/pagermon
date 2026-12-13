#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
if [[ ! -f data/.previous-pagermon-image ]]; then
  echo 'No previous CWA image recorded.' >&2
  exit 1
fi
previous_image="$(<data/.previous-pagermon-image)"
docker image inspect "$previous_image" >/dev/null
docker image tag "$previous_image" pagermon:latest
docker compose -p pagermon up -d --no-deps --force-recreate --no-build pagermon
echo 'Previous CWA image restored; check container health and logs.'
