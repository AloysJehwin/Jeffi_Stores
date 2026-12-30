#!/bin/bash
# Release the Razer box's LLM service at a commit: fetch that commit's AI service folders from GitHub, build the PaddleOCR
# and translation images into k3s containerd, apply the razer overlay, roll them out and check they answer. The
# translation checkpoints are gated on Hugging Face: its build needs a read token in /etc/jeffi/hf_token (root only);
# without one, translation is left out and the rest is released. The old gateway copy local dev still calls (:8080)
# is rebuilt only by `gateway`. The file keeps its name because the installed copy and the forced-command key point at
# /usr/local/sbin/ai-gateway-release. The pipeline reaches it over SSM -> the EC2 core -> Tailscale SSH with a key
# whose authorized_keys entry forces this script (--ssh), so that key can do nothing else.
#   ai-gateway-release release <sha> [--dry-run]   (dry run: kubectl diff only)
#   ai-gateway-release gateway <sha>
#   ai-gateway-release status | pin
#   ai-gateway-release retire-gateway              (once nothing calls it: removes the old gateway + Redis)
set -euo pipefail
REPO_TARBALL=https://codeload.github.com/AloysJehwin/Jeffi_Stores/tar.gz
LIVE=$HOME/jeffi-ai-platform
OCR=http://localhost:8866
MT=http://localhost:8870
HF_TOKEN_FILE=/etc/jeffi/hf_token
KUBECTL="sudo -n kubectl"

if [ "${1:-}" = --ssh ]; then
  # Forced command: the client's words arrive in SSH_ORIGINAL_COMMAND; only the shapes above are accepted.
  read -r -a args <<<"${SSH_ORIGINAL_COMMAND:-}"
  set -- "${args[@]}"
fi

status() {
  echo "ocr image: $(sudo -n ctr -n k8s.io images ls -q 2>/dev/null | grep -m1 'jeffi/paddleocr:latest' || echo none)"
  $KUBECTL -n ai-platform get deploy paddleocr -o wide || true
  echo "ocr health: $(curl -fsS --max-time 10 "$OCR/health?ready=1" || echo unreachable)"
  echo "translation: $(curl -fsS --max-time 10 "$MT/health?ready=1" || echo unreachable)"
  echo "ollama: $(curl -fsS --max-time 10 http://localhost:11434/api/version || echo unreachable)"
  echo "image server: $(curl -fsS --max-time 10 -o /dev/null http://localhost:7860/sdapi/v1/options && echo up || echo unreachable)"
  echo "old gateway: $($KUBECTL -n ai-platform get deploy ai-gateway --no-headers 2>/dev/null | cut -c1-40 || true)"
  echo "pinned: $(sudo -n ctr -n k8s.io images ls 2>/dev/null | awk '/^docker\.io\/jeffi\// && /pinned=pinned/ {print $1}' | paste -sd' ' -)"
}

# The jeffi/* images exist only here (imagePullPolicy Never), so one that kubelet image GC deletes (disk over 85% while
# its pod is not running) stays gone: ErrImageNeverPull until the next build (ai-gateway 3-14 Dec, paddleocr 4-13 Dec
# 2026). GC skips pinned images. A build replaces the image record and drops the label, so pin after every build.
pin_images() {
  local img
  for img in $(sudo -n ctr -n k8s.io images ls -q 2>/dev/null | grep '^docker\.io/jeffi/'); do
    sudo -n ctr -n k8s.io images label "$img" io.cri-containerd.pinned=pinned >/dev/null
  done
}

fetch() {
  [[ "${1:-}" =~ ^[0-9a-f]{7,40}$ ]] || { echo "bad sha: ${1:-}" >&2; exit 2; }
  work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
  echo "== Fetching the AI services at ${1:0:8}"
  # Download, then unpack: a DNS or network blip on the box is retried instead of handing tar a broken stream.
  curl -fsSL --retry 5 --retry-delay 10 --retry-all-errors --max-time 300 -o "$work/src.tar.gz" "$REPO_TARBALL/$1"
  # One folder per service; the manifests are under infra/deploy/ai-platform. An older commit has none of them.
  mkdir "$work/tree"
  tar -xzf "$work/src.tar.gz" -C "$work/tree" --strip-components=1 --wildcards \
    '*/ai-gateway-service/*' '*/ocr-service/*' '*/translate-service/*' '*/infra/deploy/ai-platform/*'
  src=$work/tree
  [ -f "$src/ocr-service/Dockerfile" ] || { echo "AI services not found at $1" >&2; exit 1; }
}

buildkit() {
  pgrep buildkitd >/dev/null || {
    sudo -n nohup /opt/buildkit/bin/buildkitd --oci-worker=false --containerd-worker=true \
      --containerd-worker-addr=/run/k3s/containerd/containerd.sock --containerd-worker-namespace=k8s.io >/tmp/buildkitd.log 2>&1 &
    sleep 3
  }
}

# Keeps its own ConfigMap and Secret on the box; only the image changes.
gateway() {
  fetch "$1"
  buildkit
  echo "== Building jeffi/ai-gateway:latest"
  (cd "$src/ai-gateway-service" && sudo -n /opt/buildkit/bin/buildctl build --frontend dockerfile.v0 --local context=. --local dockerfile=gateway \
    --output type=image,name=docker.io/jeffi/ai-gateway:latest,unpack=true)
  pin_images
  $KUBECTL -n ai-platform rollout restart deploy/ai-gateway
  $KUBECTL -n ai-platform rollout status deploy/ai-gateway --timeout=300s
  curl -fsS --max-time 10 http://localhost:8080/healthz; echo
  echo "Rebuilt the old gateway at ${1:0:8}"
}

# The gateway and its Redis now run in the main cluster. Run this only once local dev no longer defaults to this box
# (infra/deploy/k8s/README.md, "AI gateway cutover"). The Redis volume is kept: delete ai-redis-data by hand later.
retire_gateway() {
  $KUBECTL -n ai-platform delete deploy/ai-gateway hpa/ai-gateway svc/ai-gateway svc/ai-gateway-lb \
    statefulset/ai-redis svc/ai-redis sa/ai-gateway cm/ai-gateway-config --ignore-not-found
  echo "Retired the Razer gateway. Secret ai-gateway-secret and PVC ai-redis-data are kept; delete them when sure."
}

case "${1:-}" in
  status) status; exit 0 ;;
  pin) pin_images; status; exit 0 ;;
  gateway) gateway "${2:-}"; exit 0 ;;
  retire-gateway) retire_gateway; exit 0 ;;
  release) ;;
  *) echo "usage: release <sha> [--dry-run] | gateway <sha> | status | pin | retire-gateway" >&2; exit 2 ;;
esac
SHA=${2:-}
DRY=false; [ "${3:-}" = --dry-run ] && DRY=true
fetch "$SHA"

if $DRY; then
  echo "== Dry run: kubectl diff (nothing is built or applied)"
  $KUBECTL diff -k "$src/infra/deploy/ai-platform/overlays/razer" || [ $? -eq 1 ]
  exit 0
fi

echo "== Building jeffi/paddleocr:latest"
buildkit
# The first build fetches Paddle and the PP-OCRv5 models (a few minutes); later ones are cache hits.
(cd "$src/ocr-service" && sudo -n /opt/buildkit/bin/buildctl build --frontend dockerfile.v0 --local context=. --local dockerfile=. \
  --output type=image,name=docker.io/jeffi/paddleocr:latest,unpack=true)

if sudo -n test -s "$HF_TOKEN_FILE"; then
  echo "== Building jeffi/translate:latest"
  (cd "$src/translate-service" && sudo -n /opt/buildkit/bin/buildctl build --frontend dockerfile.v0 --local context=. --local dockerfile=. \
    --secret id=hf_token,src="$HF_TOKEN_FILE" --output type=image,name=docker.io/jeffi/translate:latest,unpack=true)
else
  echo "(no $HF_TOKEN_FILE: translation is not rebuilt)"
fi
translate=false; sudo -n ctr -n k8s.io images ls -q 2>/dev/null | grep -q 'jeffi/translate:latest' && translate=true
pin_images

echo "== Applying the razer overlay and rolling out"
$KUBECTL apply -k "$src/infra/deploy/ai-platform/overlays/razer"
$KUBECTL -n ai-platform rollout restart deploy/paddleocr
# Ready means the model is loaded; the old pod serves until then.
$KUBECTL -n ai-platform rollout status deploy/paddleocr --timeout=300s
if $translate; then
  $KUBECTL -n ai-platform rollout restart deploy/translate
  $KUBECTL -n ai-platform rollout status deploy/translate --timeout=300s
else
  # No image yet: nothing to run.
  $KUBECTL -n ai-platform scale deploy/translate --replicas=0
fi

echo "== Smoke test"
ok=false
for _ in $(seq 1 20); do curl -fsS --max-time 5 "$OCR/health?ready=1" >/dev/null && { ok=true; break; }; sleep 3; done
$ok || { echo "PaddleOCR not ready after rollout" >&2; exit 1; }
# A sample the way KYB reads a document, straight at the sidecar (the gateway in the main cluster forwards to it).
printf '{"data":"%s","mime_type":"image/png"}' "$(base64 -w0 "$src/ocr-service/sample.png")" \
  | curl -sS --fail-with-body --max-time 60 -H 'Content-Type: application/json' --data-binary @- $OCR/ocr; echo
if $translate; then
  curl -sS --fail-with-body --max-time 60 -H 'Content-Type: application/json' \
    --data '{"source":"en","target":"ta","segments":["Free delivery today."]}' $MT/translate; echo
fi

echo "== Keeping the source as $LIVE (previous in $LIVE.prev)"
rm -rf "$LIVE.prev"; [ -d "$LIVE" ] && mv "$LIVE" "$LIVE.prev"
mv "$src" "$LIVE"
# This script updates itself to the released version (skipped, not fatal, when that commit predates it).
self=$LIVE/infra/deploy/ai-platform/overlays/razer/host/ai-gateway-release.sh
if [ -f "$self" ]; then sudo -n install -m 0755 "$self" /usr/local/sbin/ai-gateway-release; else echo "(no release script at ${SHA:0:8}; kept the installed one)"; fi
echo "Released the Razer LLM service at ${SHA:0:8}"
