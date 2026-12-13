#!/usr/bin/env bash
set -euo pipefail

# Run from the clean CWA checkout. Keep the database/config in its mounted data directory.
cd "$(dirname "$0")/.."
if [[ -n "$(git status --porcelain)" ]]; then
  echo 'Checkout has local changes; deployment stopped.' >&2
  exit 1
fi
if [[ ! -f data/config.json ]]; then
  echo 'Persistent data/config.json is missing; deployment stopped.' >&2
  exit 1
fi

git fetch origin master
git merge --ff-only origin/master

previous_image="$(docker image inspect pagermon:latest --format '{{.Id}}')"
printf '%s\n' "$previous_image" > data/.previous-pagermon-image
docker compose -p pagermon build pagermon

rollback() {
  echo 'New CWA container failed its health check; restoring the previous image.' >&2
  docker image tag "$previous_image" pagermon:latest
  docker compose -p pagermon up -d --no-deps --force-recreate --no-build pagermon
}

if ! docker compose -p pagermon up -d --no-deps --force-recreate --no-build pagermon; then
  rollback
  exit 1
fi

for _ in {1..45}; do
  state="$(docker inspect pagermon --format '{{.State.Health.Status}}' 2>/dev/null || true)"
  if [[ "$state" == healthy ]]; then
    echo "CWA healthy at commit $(git rev-parse --short HEAD)"
    exit 0
  fi
  if [[ "$state" == unhealthy ]]; then break; fi
  sleep 2
done

rollback
exit 1
