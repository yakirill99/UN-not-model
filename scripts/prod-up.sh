#!/usr/bin/env bash
# DevOps entrypoint for the prod stand: stamp the build with the exact git
# version, then rebuild. The version appears in the UI badge (top right),
# at GET /api/version and as a docker image tag, so test sessions and
# simulation reports can name the build they ran on.
#
#   bash scripts/prod-up.sh          # build + up (the command from SETUP.md)
#
# A plain `docker compose -f compose.prod.yaml --env-file .env.prod up -d --build`
# still works, but without git information the images fall back to the semver
# from the VERSION file (no commit id, one shared `manual` tag).
set -euo pipefail
cd "$(dirname "$0")/.."

semver="$(cat VERSION 2>/dev/null || echo 0.0.0)"
sha="$(git rev-parse --short HEAD 2>/dev/null || echo nogit)"
count="$(git rev-list --count HEAD 2>/dev/null || echo 0)"
date="$(git log -1 --format=%cs 2>/dev/null || date +%F)"
dirty=""
git diff --quiet 2>/dev/null || dirty="-dirty"

export APP_VERSION="v${semver}-${count}-g${sha}${dirty}"
export APP_BUILD_DATE="${date}"

echo "World Arena ${APP_VERSION} (built ${APP_BUILD_DATE})"
exec docker compose -f compose.prod.yaml --env-file .env.prod up -d --build
