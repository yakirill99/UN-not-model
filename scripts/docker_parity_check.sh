#!/usr/bin/env bash
# Replicates backend/Dockerfile's install steps without Docker (for machines
# where docker is unavailable, e.g. the agent sandbox).
#
# The 2026-12-01 fix's crucial property: after the deps layer is cached, the
# rest of the image build needs no PyPI — `uv sync --frozen --no-dev
# --no-install-project` never builds the project wheel, so hatchling is never
# fetched. Step 1 warms the cache exactly once (Docker does this on the first
# build); step 2 builds a fresh env with UV_OFFLINE=1, the equivalent of every
# later image build on that machine. Then the app must import and serve.
set -euo pipefail
cd "$(dirname "$0")/../backend"

ENV_DIR="$(mktemp -d)/venv"
echo "== 1) warm the wheel cache (the first-ever docker build; needs PyPI) =="
UV_PROJECT_ENVIRONMENT="$ENV_DIR" uv sync --frozen --no-dev --no-install-project >/dev/null
rm -rf "$ENV_DIR"

echo "== 2) fresh env, UV_OFFLINE=1 — every later build after the deps layer =="
ENV_DIR="$(mktemp -d)/venv"
UV_OFFLINE=1 UV_PROJECT_ENVIRONMENT="$ENV_DIR" uv sync --frozen --no-dev --no-install-project

echo "== 3) the Dockerfile import smoke: python -c 'import arena.main' =="
PYTHONPATH="$PWD" "$ENV_DIR/bin/python" -c "import arena.main; print('arena.main imports OK')"

echo "== 4) uvicorn boots and /api/version answers =="
ARENA_BUILD_VERSION="v0.5.0-38-g77687c1" ARENA_BUILD_DATE="2026-12-01" \
PYTHONPATH="$PWD" "$ENV_DIR/bin/uvicorn" arena.main:app --port 8110 >/tmp/parity-uvicorn.log 2>&1 &
UVPID=$!
trap 'kill $UVPID 2>/dev/null || true' EXIT
for _ in $(seq 1 40); do
  curl -sf http://127.0.0.1:8110/healthz >/dev/null 2>&1 && break
  sleep 0.25
done
echo "healthz: $(curl -s http://127.0.0.1:8110/healthz)"
echo "version: $(curl -s http://127.0.0.1:8110/api/version)"
curl -sf http://127.0.0.1:8110/api/version | grep -q 'v0.5.0-38-g77687c1'
echo "PARITY CHECK PASSED: cached deps build offline; app imports and serves"
