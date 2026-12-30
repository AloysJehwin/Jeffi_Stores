#!/usr/bin/env bash
# Render entry point for the render box (never the laptop): install, check the content, render, write the manifest.
#   infra/scripts/social-videos/run-batch.sh --batch 1
#   infra/scripts/social-videos/run-batch.sh --all --skip-existing --jobs 4
#   infra/scripts/social-videos/run-batch.sh --batch 1 --smoke        stills only, to look before a full render
# Any argument goes to render.mjs. Output lands in infra/scripts/social-videos/out/ (gitignored).
set -euo pipefail
cd "$(dirname "$0")"

command -v ffmpeg >/dev/null || { echo "ffmpeg is not installed (apt install ffmpeg)"; exit 1; }
node -e 'process.exit(+process.versions.node.split(".")[0] >= 20 ? 0 : 1)' || { echo "needs Node 20 or newer"; exit 1; }
[ "$(ffmpeg -hide_banner -encoders 2>/dev/null | grep -c libx264)" -gt 0 ] || { echo "this ffmpeg has no libx264"; exit 1; }

[ -d node_modules/gsap ] || npm install --no-audit --no-fund --loglevel=error

# Playwright comes from the repo root (@playwright/test). It uses the system Chrome when there is one, else its own Chromium.
if ! command -v google-chrome >/dev/null && ! command -v google-chrome-stable >/dev/null; then
  node -e "const r=require('module').createRequire(require('path').resolve('../../../package.json'));let p;try{p=r('playwright')}catch{p=r('@playwright/test')};require('fs').accessSync(p.chromium.executablePath())" 2>/dev/null \
    || (cd ../../.. && npx playwright install chromium)
fi

node build-icons.mjs
node check-content.mjs --quiet
node render.mjs "$@"
node manifest.mjs
