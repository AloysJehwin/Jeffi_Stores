#!/usr/bin/env bash
# Set one AI gateway provider key live and local, restart the gateways that read it and check they can use it.
# The value is asked for hidden (or read from --file); it is never printed or put on a command line.
#
#   infra/scripts/set-gateway-key.sh                         # GOOGLE_AI_API_KEY: Gemini images, Imagen, Veo
#   infra/scripts/set-gateway-key.sh REPLICATE_API_TOKEN
#   flags: --file <path>   --only live,local,aws   --dry-run (check the value and the plan, write nothing)
#          --yes (no questions)   --no-check (skip the provider check)
#
#   live   Key Vault jeffi-prod-kv: jeffi-ai-gateway-production, jeffi-production, jeffi-store; then this one key in the
#          cluster Secret ai-gateway and a gateway restart. Not ai-gateway-secret.sh: it copies every Key Vault value,
#          and the vault's Azure OpenAI endpoint/key can lag what the running gateway uses.
#   local  Key Vault jeffi-local, .env.local.overrides, ~/.jeffi/google-ai-key, the Razer gateway (ai-platform/ai-gateway-secret)
#   aws    Secrets Manager jeffi/ai-gateway/production, jeffi/production, jeffi/store, jeffi/local (infra/scripts/set-secret.sh);
#          skipped with a note when `aws login` has expired
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
export KUBECONFIG=${JEFFI_KUBECONFIG:-$HOME/.kube/jeffi-azure.yaml}
export AZ_KEY_VAULT=${AZ_KEY_VAULT:-jeffi-prod-kv}
RAZER=${RAZER_HOST:-razer-gpu}
GW=jeffi-stores-ai-gateway-service

KEY=GOOGLE_AI_API_KEY FILE="" ONLY=live,local,aws DRY=false YES=false CHECK=true
while [ $# -gt 0 ]; do
  case $1 in
    --file) FILE=$2; shift ;;
    --only) ONLY=$2; shift ;;
    --dry-run) DRY=true ;;
    --yes) YES=true ;;
    --no-check) CHECK=false ;;
    -h|--help) sed -n '2,14p' "$0"; exit 0 ;;
    -*) echo "Unknown flag: $1" >&2; exit 1 ;;
    *) KEY=$1 ;;
  esac
  shift
done
[[ "$KEY" =~ ^[A-Z][A-Z0-9_]*$ ]] || { echo "Bad key name: $KEY" >&2; exit 1; }
want() { [[ ",$ONLY," == *",$1,"* ]]; }
# A merge patch of a Secret setting KEY only; it also drops the last-applied annotation (a plain-text copy of every key).
patch_json() { K="$KEY" python3 -I -c 'import json, os, sys
print(json.dumps({"metadata": {"annotations": {"kubectl.kubernetes.io/last-applied-configuration": None}},
                  "stringData": {os.environ["K"]: open(sys.argv[1]).read()}}))' "$TMP/val" > "$TMP/patch.json"; }
ok() { printf '  ok    %s\n' "$*"; }
warn() { printf '  WARN  %s\n' "$*"; }

# ── the value ──
if [ -n "$FILE" ]; then
  FILE=${FILE/#\~/$HOME}; [ -f "$FILE" ] || { echo "No such file: $FILE" >&2; exit 1; }
  tr -d '[:space:]' < "$FILE" > "$TMP/val"
else
  printf 'Value for %s (hidden): ' "$KEY" > /dev/tty
  IFS= read -r -s v < /dev/tty; echo > /dev/tty
  printf '%s' "$v" | tr -d '[:space:]' > "$TMP/val"; unset v
fi
[ -s "$TMP/val" ] || { echo "Empty value: nothing to set." >&2; exit 1; }
echo "$KEY: $(wc -c < "$TMP/val" | tr -d ' ') chars, sha256 $(shasum -a 256 "$TMP/val" | cut -c1-8)…"

# ── does the provider accept it? ──
# <file with the key> → the HTTP status; the body (no key in it) goes to $TMP/resp.json.
probe() {
  case $KEY in
    GOOGLE_AI_API_KEY) printf 'x-goog-api-key: %s\n' "$(cat "$1")" |
      curl -sS -m 20 -H @- -o "$TMP/resp.json" -w '%{http_code}' 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000' ;;
    REPLICATE_API_TOKEN) printf 'Authorization: Bearer %s\n' "$(cat "$1")" |
      curl -sS -m 20 -H @- -o "$TMP/resp.json" -w '%{http_code}' https://api.replicate.com/v1/account ;;
    *) echo skip ;;
  esac
}
if $CHECK; then
  code=$(probe "$TMP/val" || true); code=${code:-000}
  if [ "$code" = skip ]; then echo "  (no provider check for $KEY)"
  elif [ "$code" != 200 ]; then
    msg=$(python3 -I -c 'import json,sys
try: d = json.load(open(sys.argv[1])); e = d.get("error") or d; print(e.get("message") or e.get("detail") or e)
except Exception: print("no JSON answer")' "$TMP/resp.json" 2>/dev/null | head -c 300)
    echo "The provider refused this key (HTTP $code): $msg. Nothing written." >&2
    if grep -q ACCESS_TOKEN_TYPE_UNSUPPORTED "$TMP/resp.json" 2>/dev/null; then
      echo "Google rejects this key type for the Gemini API. Copy the full key with \"Copy key\" in the key's detail view in" >&2
      echo "AI Studio (the list shows a masked value), and check the key's API restrictions allow the Generative Language API." >&2
    fi
    exit 1
  else
    ok "provider accepts the key"
    if [ "$KEY" = GOOGLE_AI_API_KEY ]; then
      # The gateway's default models (ai-gateway-service/gateway/src/providers/google.ts) must be visible to this key.
      python3 -I -c 'import json,sys
names = {m["name"].split("/")[-1] for m in json.load(open(sys.argv[1])).get("models", [])}
for m in sys.argv[2:]: print("  %s %s" % ("ok   " if m in names else "WARN ", m + ("" if m in names else ": not visible to this key")))' \
        "$TMP/resp.json" gemini-3.1-flash-image gemini-3-pro-image veo-3.1-fast-generate-preview
    fi
  fi
fi

# ── plan ──
LIVE_KV="jeffi-ai-gateway-production jeffi-production jeffi-store"
echo
echo "Plan:"
want live && echo "  live   Key Vault $AZ_KEY_VAULT: $LIVE_KV; $KEY in Secret jeffi/ai-gateway; restart $GW"
if want local; then
  echo "  local  Key Vault $AZ_KEY_VAULT: jeffi-local; .env.local.overrides"
  [ "$KEY" = GOOGLE_AI_API_KEY ] && [ -f "$HOME/.jeffi/google-ai-key" ] && echo "         ~/.jeffi/google-ai-key"
  echo "         Razer ($RAZER): Secret ai-platform/ai-gateway-secret; restart ai-gateway"
fi
want aws && echo "  aws    Secrets Manager jeffi/ai-gateway/production, jeffi/production, jeffi/store, jeffi/local (infra/scripts/set-secret.sh)"

kv_patch() { # <vault secret>: dry run unless writing
  local apply=--apply out; $DRY && apply=""
  out=$(bash infra/deploy/azure/kv-sync.sh --patch "$1" "$KEY" $apply < "$TMP/val" 2>&1) || { echo "$out" >&2; echo "Key Vault: $1 failed" >&2; exit 1; }
  printf '%s\n' "$out" | grep -v -i -e "value for" -e "^$" | sed "s/^/         $1: /" || true
}
if $DRY; then
  echo; echo "Dry run:"
  if want live; then for s in $LIVE_KV; do kv_patch "$s"; done; fi
  if want local; then kv_patch jeffi-local; fi
  patch_json
  if want live; then
    kubectl -n jeffi patch secret ai-gateway --type=merge --patch-file "$TMP/patch.json" --dry-run=server -o name >/dev/null &&
      ok "live Secret jeffi/ai-gateway accepts the patch" || warn "live Secret patch refused (cluster: KUBECONFIG=$KUBECONFIG)"
  fi
  if want local; then
    ssh -o BatchMode=yes -o ConnectTimeout=8 "$RAZER" 'sudo kubectl -n ai-platform patch secret ai-gateway-secret --type=merge --patch-file /dev/stdin --dry-run=server -o name >/dev/null' < "$TMP/patch.json" &&
      ok "Razer Secret ai-platform/ai-gateway-secret accepts the patch" || warn "Razer patch refused or $RAZER unreachable"
  fi
  echo "Nothing written."; exit 0
fi
if ! $YES; then read -r -p "Write these? Type yes: " a < /dev/tty; [ "$a" = yes ] || { echo "Stopped."; exit 1; }; fi

# Inside a gateway pod: does the provider accept the key the pod has? Prints the status line.
pod_check='const k = process.env.GOOGLE_AI_API_KEY
if (!k) { console.log("no GOOGLE_AI_API_KEY in the pod"); process.exit(1) }
fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { headers: { "x-goog-api-key": k } })
  .then(r => { console.log("Google answers the pod key with HTTP " + r.status); process.exit(r.status === 200 ? 0 : 1) })
  .catch(e => { console.log("Google unreachable: " + e.message); process.exit(1) })'

# ── live ──
if want live; then
  echo; echo "== live"
  for s in $LIVE_KV; do kv_patch "$s"; done
  patch_json
  kubectl -n jeffi patch secret ai-gateway --type=merge --patch-file "$TMP/patch.json" >/dev/null
  ok "Secret jeffi/ai-gateway"
  kubectl -n jeffi rollout restart deploy/$GW >/dev/null
  kubectl -n jeffi rollout status deploy/$GW --timeout=300s >/dev/null && ok "gateway restarted" || warn "gateway not ready: kubectl -n jeffi get pods | grep ai-gateway"
  if [ "$KEY" = GOOGLE_AI_API_KEY ]; then
    kubectl -n jeffi exec deploy/$GW -c gateway -- node -e "$pod_check" && ok "live gateway can use the key" || warn "live gateway check failed"
  fi
  echo "  The apps reading jeffi-production / jeffi-store only see it after their next restart (they call the gateway, not the provider)."
fi

# ── local ──
if want local; then
  echo; echo "== local"
  kv_patch jeffi-local
  OV=.env.local.overrides
  touch "$OV"
  K="$KEY" python3 -I -c 'import os, sys
k, v = os.environ["K"], open(sys.argv[2]).read()
lines = open(sys.argv[1]).read().splitlines()
hit = [i for i, l in enumerate(lines) if l.startswith(k + "=")]
if hit: lines[hit[0]] = k + "=" + v; lines = [l for i, l in enumerate(lines) if i not in hit[1:]]
else: lines.append(k + "=" + v)
open(sys.argv[1], "w").write("\n".join(lines) + "\n")' "$OV" "$TMP/val"
  ok "$OV"
  if [ "$KEY" = GOOGLE_AI_API_KEY ] && [ -f "$HOME/.jeffi/google-ai-key" ]; then cp "$TMP/val" "$HOME/.jeffi/google-ai-key"; ok "~/.jeffi/google-ai-key"; fi
  if ssh -o BatchMode=yes -o ConnectTimeout=8 "$RAZER" true 2>/dev/null; then
    patch_json
    ssh "$RAZER" 'sudo kubectl -n ai-platform patch secret ai-gateway-secret --type=merge --patch-file /dev/stdin >/dev/null' < "$TMP/patch.json"
    ok "Razer Secret ai-platform/ai-gateway-secret"
    ready=$(ssh "$RAZER" 'sudo kubectl -n ai-platform get deploy ai-gateway -o jsonpath="{.status.readyReplicas}"' 2>/dev/null || true)
    if [ "${ready:-0}" -gt 0 ] 2>/dev/null; then
      ssh "$RAZER" 'sudo kubectl -n ai-platform rollout restart deploy/ai-gateway >/dev/null && sudo kubectl -n ai-platform rollout status deploy/ai-gateway --timeout=300s >/dev/null' \
        && ok "Razer gateway restarted" || warn "Razer gateway not ready: ssh $RAZER sudo kubectl -n ai-platform get pods"
      if [ "$KEY" = GOOGLE_AI_API_KEY ]; then
        printf '%s' "$pod_check" | ssh "$RAZER" 'sudo kubectl -n ai-platform exec -i deploy/ai-gateway -- node -' && ok "Razer gateway can use the key" || warn "Razer gateway check failed"
      fi
    else
      warn "Razer gateway has no running pod (ssh $RAZER sudo kubectl -n ai-platform get pods): the Secret is set and is read when it is back"
    fi
  else
    warn "Razer ($RAZER) not reachable: run again later with --only local"
  fi
  echo "  Restart a running local gateway or dev server so it reads the new value."
fi

# ── aws ──
if want aws; then
  echo; echo "== aws"
  if aws sts get-caller-identity >/dev/null 2>&1; then
    yes_flag=""; $YES && yes_flag=--yes
    bash infra/scripts/set-secret.sh "$KEY" --file "$TMP/val" --also ai-gateway --no-restart $yes_flag
  else
    warn "AWS isn't signed in: run 'aws login', then infra/scripts/set-gateway-key.sh $KEY --only aws"
  fi
fi
echo; echo "Done."
