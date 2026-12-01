# World Arena API. Build from the repository root:
#   docker build -f backend/Dockerfile -t arena-api .
# The context is the root because the engine reads ../rules and ../scenarios.
FROM python:3.13-slim AS base

# Build identity (scripts/prod-up.sh stamps it from git; plain `docker compose
# up --build` falls back to the VERSION file). Served by GET /api/version.
ARG APP_VERSION=""
ARG APP_BUILD_DATE=""

# uv installs from the lock file, so an image build can never drift from CI.
COPY --from=ghcr.io/astral-sh/uv:0.9.9 /uv /usr/local/bin/uv

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PROJECT_ENVIRONMENT=/app/backend/.venv \
    PATH="/app/backend/.venv/bin:$PATH" \
    ARENA_BUILD_VERSION=${APP_VERSION} \
    ARENA_BUILD_DATE=${APP_BUILD_DATE}

LABEL org.opencontainers.image.title="World Arena API" \
    org.opencontainers.image.source="https://github.com/yakirill99/UN-not-model" \
    org.opencontainers.image.version="${APP_VERSION}" \
    org.opencontainers.image.created="${APP_BUILD_DATE}"

WORKDIR /app/backend

# Dependencies first: this layer is cached until the lock file changes.
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY backend/ ./
# Rule sets and scenarios are data, not code: settings point at ../rules and ../scenarios.
COPY rules/ /app/rules/
COPY scenarios/ /app/scenarios/
# The semver half of the build version (the git half arrives via APP_VERSION).
COPY VERSION /app/VERSION

# The app runs from source and the venv holds only the locked dependencies.
# Installing the project itself (`uv sync --frozen --no-dev`) would build a wheel
# and fetch the build backend (hatchling) from PyPI at image build time — the
# network dependency that broke offline builds on 2026-12-01
# (`Failed to fetch: https://pypi.org/simple/hatchling/`, pypi.org unreachable
# from the build host). With no project install the image needs the network only
# when the lock file actually changes; PYTHONPATH makes the source importable.
ENV PYTHONPATH=/app/backend
# Fail the image build, not the first request, if the app cannot even import.
RUN ["python", "-c", "import arena.main"]

# Never run the API as root: the container only needs to read its own files.
RUN useradd --system --uid 10001 arena && chown -R arena:arena /app
USER arena

EXPOSE 8000
CMD ["uvicorn", "arena.main:app", "--host", "0.0.0.0", "--port", "8000"]
