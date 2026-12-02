# World Arena web. Build from the repository root:
#   docker build -f frontend/Dockerfile -t arena-web .
# Stage 1 compiles the SPA, stage 2 serves it and proxies /api to the API container.
ARG APP_VERSION=""
ARG APP_BUILD_DATE=""

FROM node:22-alpine AS build
ARG APP_VERSION

RUN corepack enable
WORKDIR /app/frontend

# Dependencies first: cached until the lock file changes.
COPY frontend/package.json frontend/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY frontend/ ./
# The semver half of the build version: stamped by scripts/prod-up.sh from git
# (APP_VERSION), or the VERSION file for a plain `docker compose up --build`.
# Baked in at build time and shown in the corner badge next to the theme switch.
COPY VERSION ./VERSION
RUN VITE_APP_VERSION="${APP_VERSION:-v$(cat VERSION)}" pnpm build


FROM nginx:1.29-alpine AS runtime
ARG APP_VERSION
ARG APP_BUILD_DATE

COPY --from=build /app/frontend/dist /usr/share/nginx/html
COPY deploy/compose/nginx.conf /etc/nginx/conf.d/default.conf

LABEL org.opencontainers.image.title="World Arena web" \
    org.opencontainers.image.source="https://github.com/yakirill99/UN-not-model" \
    org.opencontainers.image.version="${APP_VERSION}" \
    org.opencontainers.image.created="${APP_BUILD_DATE}"

EXPOSE 80
