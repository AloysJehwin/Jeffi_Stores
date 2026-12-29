# syntax=docker/dockerfile:1
# The test store's release tools: the repository with its dev dependencies, psql and migra. Runs settings.ts, db.sh and
# store.ts at the commit being released. Never holds the box's signing key, only the short-lived tokens it signs.
FROM node:20-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates postgresql-client python3 python3-venv \
  && rm -rf /var/lib/apt/lists/* \
  && python3 -m venv /opt/migra && /opt/migra/bin/pip install --quiet --no-cache-dir migra psycopg2-binary "psycopg[binary]" "setuptools<81"
ENV MIGRA_VENV=/opt/migra npm_config_fetch_retries=5 npm_config_fetch_retry_maxtimeout=120000 npm_config_update_notifier=false
WORKDIR /repo
COPY package.json package-lock.json ./
COPY infra/vendor ./infra/vendor
COPY infra/shared ./infra/shared
COPY messaging-service/package.json messaging-service/
COPY document-service/package.json document-service/
COPY public-api-service/package.json public-api-service/
# `server-only` is Next's own marker; outside a Next build it has to resolve to nothing.
RUN --mount=type=cache,target=/root/.npm,sharing=locked npm ci \
  && mkdir -p node_modules/server-only && echo 'module.exports = {}' > node_modules/server-only/index.js
COPY . .
