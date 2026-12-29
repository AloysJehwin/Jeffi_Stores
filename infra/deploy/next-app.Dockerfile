# syntax=docker/dockerfile:1
# One image per Next app: docker buildx build -f infra/deploy/next-app.Dockerfile --build-arg APP=<controller|storefront|admin|business|showcase>-service .
# Build context: the repo root (the app imports infra/shared/store-core and the workspace packages under infra/shared/).
FROM node:20-alpine AS base
# Gentler installs: fewer sockets + retries survive flaky links (Docker Desktop NAT drops bursts).
ENV npm_config_maxsockets=6 npm_config_fetch_retries=5 npm_config_fetch_retry_mintimeout=20000 npm_config_fetch_retry_maxtimeout=120000

# ---- Dependencies ----
FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# xlsx is vendored: SheetJS ships it from its own CDN, which some networks can't reach.
COPY infra/vendor ./infra/vendor
# npm workspaces: the lockfile links @jeffi/* to infra/shared/*, so every workspace manifest must exist.
COPY infra/shared ./infra/shared
COPY messaging-service/package.json messaging-service/
COPY document-service/package.json document-service/
COPY public-api-service/package.json public-api-service/
RUN --mount=type=cache,target=/root/.npm,sharing=locked npm ci --omit=dev

# ---- Builder ----
FROM base AS builder
ARG APP
WORKDIR /app
COPY package.json package-lock.json ./
# xlsx is vendored: SheetJS ships it from its own CDN, which some networks can't reach.
COPY infra/vendor ./infra/vendor
# npm workspaces: the lockfile links @jeffi/* to infra/shared/*, so every workspace manifest must exist.
COPY infra/shared ./infra/shared
COPY messaging-service/package.json messaging-service/
COPY document-service/package.json document-service/
COPY public-api-service/package.json public-api-service/
RUN --mount=type=cache,target=/root/.npm,sharing=locked npm ci
COPY . .

# Build the Next.js app in standalone mode
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_OPTIONS="--max-old-space-size=4096"

ARG DATABASE_URL
ARG JWT_SECRET
ARG NEXT_PUBLIC_APP_URL
ARG SKIP_DB_CHECK
ARG NEXT_PUBLIC_GOOGLE_CLIENT_ID
ARG NEXT_PUBLIC_RAZORPAY_KEY_ID
ARG NEXT_PUBLIC_ENABLE_RAZORPAY
ARG NEXT_PUBLIC_ENABLE_GST
ARG NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
ARG NEXT_PUBLIC_BASE_URL
ARG NEXT_PUBLIC_ENABLE_ONDEVICE_SUMMARY
ARG NEXT_PUBLIC_APP_VERSION
ARG NEXT_PUBLIC_GIT_SHA
# Only a deployment under its own domain, CDN and buckets sets these (infra/deploy/test-store): next.base.js bakes them into
# the pages' security rules. Empty means live's.
ARG PLATFORM_ROOT_DOMAIN
ARG CLOUDFRONT_URL
ARG S3_BUCKET_NAME
ARG VAULT_S3_BUCKET
ENV PLATFORM_ROOT_DOMAIN=$PLATFORM_ROOT_DOMAIN CLOUDFRONT_URL=$CLOUDFRONT_URL S3_BUCKET_NAME=$S3_BUCKET_NAME VAULT_S3_BUCKET=$VAULT_S3_BUCKET
ENV DATABASE_URL=$DATABASE_URL
ENV JWT_SECRET=$JWT_SECRET
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL
ENV SKIP_DB_CHECK=$SKIP_DB_CHECK
ENV NEXT_PUBLIC_GOOGLE_CLIENT_ID=$NEXT_PUBLIC_GOOGLE_CLIENT_ID
ENV NEXT_PUBLIC_RAZORPAY_KEY_ID=$NEXT_PUBLIC_RAZORPAY_KEY_ID
ENV NEXT_PUBLIC_ENABLE_RAZORPAY=$NEXT_PUBLIC_ENABLE_RAZORPAY
ENV NEXT_PUBLIC_ENABLE_GST=$NEXT_PUBLIC_ENABLE_GST
ENV NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=$NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
ENV NEXT_PUBLIC_BASE_URL=$NEXT_PUBLIC_BASE_URL
ENV NEXT_PUBLIC_ENABLE_ONDEVICE_SUMMARY=$NEXT_PUBLIC_ENABLE_ONDEVICE_SUMMARY
ENV NEXT_PUBLIC_APP_VERSION=$NEXT_PUBLIC_APP_VERSION
ENV NEXT_PUBLIC_GIT_SHA=$NEXT_PUBLIC_GIT_SHA

# Every database/ folder (each service's, each shared package's), kept at its path, for the runner.
RUN mkdir -p /db && for d in *-service/database infra/shared/*/database; do \
      if [ -d "$d" ]; then mkdir -p "/db/$(dirname "$d")" && cp -R "$d" "/db/$d"; fi; \
    done

# Only the storefront has public/ files; the others get an empty one so the runner's COPY holds.
# The same heap the CI build job gives next build: Node's default ran out on admin and controller, 12 GB on a runner of 16.
ARG NEXT_BUILD_HEAP_MB=8192
# `off` leaves lint and types out (next.base.js): the pipeline checks them before it builds.
ARG NEXT_BUILD_CHECKS
RUN test -n "$APP" && mkdir -p "$APP/public" && NEXT_BUILD_CACHE=off NODE_OPTIONS="--max-old-space-size=$NEXT_BUILD_HEAP_MB" npx next build "$APP"

# ---- Runner ----
FROM base AS runner
ARG APP
WORKDIR /app

ENV NODE_ENV=production
# Re-declared for the runtime stage: /api/health reads these per request.
ARG NEXT_PUBLIC_APP_VERSION
ARG NEXT_PUBLIC_GIT_SHA
ENV NEXT_PUBLIC_APP_VERSION=$NEXT_PUBLIC_APP_VERSION
ENV NEXT_PUBLIC_GIT_SHA=$NEXT_PUBLIC_GIT_SHA
ENV NEXT_TELEMETRY_DISABLED=1

RUN apk add --no-cache openssl

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

# Standalone output traced from the repo root: $APP/server.js + root node_modules/packages.
COPY --from=builder --chown=nextjs:nodejs /app/${APP}/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/${APP}/.next/static ./${APP}/.next/static
COPY --from=builder /app/${APP}/public ./${APP}/public
# Files the server reads from disk (fonts, PDF images, the shipping-label logo).
COPY --from=builder /app/infra/shared/store-core/assets ./infra/shared/store-core/assets

# pdfjs require()s @napi-rs/canvas at run time to render scanned PDFs; the tracer can't see it.
COPY --from=deps /app/node_modules/@napi-rs ./node_modules/@napi-rs
# Copy pdfkit + full dependency tree (serverExternalPackages not bundled by Next.js)
COPY --from=deps /app/node_modules/pdfkit ./node_modules/pdfkit
COPY --from=deps /app/node_modules/@noble ./node_modules/@noble
COPY --from=deps /app/node_modules/fontkit ./node_modules/fontkit
COPY --from=deps /app/node_modules/@swc ./node_modules/@swc
COPY --from=deps /app/node_modules/tslib ./node_modules/tslib
COPY --from=deps /app/node_modules/brotli ./node_modules/brotli
COPY --from=deps /app/node_modules/base64-js ./node_modules/base64-js
COPY --from=deps /app/node_modules/clone ./node_modules/clone
COPY --from=deps /app/node_modules/dfa ./node_modules/dfa
COPY --from=deps /app/node_modules/fast-deep-equal ./node_modules/fast-deep-equal
COPY --from=deps /app/node_modules/restructure ./node_modules/restructure
COPY --from=deps /app/node_modules/tiny-inflate ./node_modules/tiny-inflate
COPY --from=deps /app/node_modules/unicode-properties ./node_modules/unicode-properties
COPY --from=deps /app/node_modules/unicode-trie ./node_modules/unicode-trie
COPY --from=deps /app/node_modules/pako ./node_modules/pako
COPY --from=deps /app/node_modules/js-md5 ./node_modules/js-md5
COPY --from=deps /app/node_modules/linebreak ./node_modules/linebreak
COPY --from=deps /app/node_modules/png-js ./node_modules/png-js

# Copy qrcode + bwip-js (used for packing slip PDF QR and barcode generation)
COPY --from=deps /app/node_modules/qrcode ./node_modules/qrcode
COPY --from=deps /app/node_modules/pngjs ./node_modules/pngjs
COPY --from=deps /app/node_modules/dijkstrajs ./node_modules/dijkstrajs
COPY --from=deps /app/node_modules/bwip-js ./node_modules/bwip-js

# Copy cluster server wrapper
COPY --from=builder --chown=nextjs:nodejs /app/infra/deploy/next-cluster-server.js ./${APP}/cluster-server.js

# Copy secrets bootstrap script (fetches from AWS Secrets Manager, or Key Vault with SECRETS_BACKEND=keyvault, at container start)
COPY --from=builder --chown=nextjs:nodejs /app/infra/deploy/load-secrets.mjs ./infra/deploy/load-secrets.mjs
# The secrets library it imports (../shared/store-core/src/lib/secrets/index.mjs), at the same path as in the repo
COPY --from=builder --chown=nextjs:nodejs /app/infra/shared/store-core/src/lib/secrets/index.mjs ./infra/shared/store-core/src/lib/secrets/index.mjs
COPY --from=builder --chown=nextjs:nodejs /app/infra/deploy/k8s-cron.mjs ./infra/deploy/k8s-cron.mjs
# The cron runner and its list of jobs (infra/deploy/k8s/platform/45-cron-runner.yaml runs them from the controller's image)
COPY --from=builder --chown=nextjs:nodejs /app/infra/deploy/cron-runner.mjs /app/infra/deploy/cron-jobs.json ./infra/deploy/

# Schema and migration files: each <service>/database/ (the controller's tenant fan-out reads them)
COPY --from=builder --chown=nextjs:nodejs /db/ ./

# Copy entire @aws-sdk + @smithy trees (rds-signer + s3 + secrets-manager + all transitive deps — not bundled by Next.js standalone)
COPY --from=deps /app/node_modules/@aws-sdk ./node_modules/@aws-sdk
COPY --from=deps /app/node_modules/@smithy ./node_modules/@smithy

# Copy ioredis + deps (not bundled by Next.js standalone — required for Redis OTP storage)
COPY --from=deps /app/node_modules/ioredis ./node_modules/ioredis
COPY --from=deps /app/node_modules/@ioredis ./node_modules/@ioredis
COPY --from=deps /app/node_modules/cluster-key-slot ./node_modules/cluster-key-slot
COPY --from=deps /app/node_modules/denque ./node_modules/denque
COPY --from=deps /app/node_modules/lodash.defaults ./node_modules/lodash.defaults
COPY --from=deps /app/node_modules/lodash.isarguments ./node_modules/lodash.isarguments
COPY --from=deps /app/node_modules/redis-errors ./node_modules/redis-errors
COPY --from=deps /app/node_modules/redis-parser ./node_modules/redis-parser
COPY --from=deps /app/node_modules/standard-as-callback ./node_modules/standard-as-callback

# Copy pg module for migration runner
COPY --from=deps /app/node_modules/pg ./node_modules/pg
COPY --from=deps /app/node_modules/pg-pool ./node_modules/pg-pool
COPY --from=deps /app/node_modules/pg-protocol ./node_modules/pg-protocol
COPY --from=deps /app/node_modules/pg-types ./node_modules/pg-types
COPY --from=deps /app/node_modules/pgpass ./node_modules/pgpass
COPY --from=deps /app/node_modules/pg-connection-string ./node_modules/pg-connection-string

USER nextjs

EXPOSE 3000

ENV PORT=3000
ENV HOSTNAME="0.0.0.0"
# Idle keep-alive above Traefik's backend idleConnTimeout (90 s); Node's 5 s default lets Traefik reuse a socket
# the server just closed, an occasional 502. The standalone server.js reads it.
ENV KEEP_ALIVE_TIMEOUT=95000

# load-secrets.mjs injects Secrets Manager values into process.env, then (with
# SPAWN_APP=1) spawns cluster-server.js as a child that INHERITS that env. This
# must be one process chain — the old `load-secrets && cluster-server` ran the
# server separately, so injected secrets never reached the app (JWT_SECRET etc.
# were undefined and the container failed health checks on deploy).
ENV SPAWN_APP=1
ENV APP_ENTRY=${APP}/cluster-server.js
CMD ["node", "infra/deploy/load-secrets.mjs"]
