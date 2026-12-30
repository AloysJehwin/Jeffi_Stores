#!/bin/bash
# The AI gateway's k8s Secret (`ai-gateway`, namespace jeffi; platform/48-ai-gateway-service.yaml), and the cutover
# switch for the apps. Prints key names, never values. The Azure core: JEFFI_CLOUD=azure (or --cloud=azure).
#   (default)       merges the keys listed below into the Secret, from jeffi/ai-gateway/production (the provider keys,
#                   Azure endpoint and deployment names, AI_CACHE_PG_URL, ANTHROPIC_ORGANIZATION_ID, ...) plus the
#                   FROM_PROD keys from jeffi/production where the gateway secret lacks them (AI_GATEWAY_TOKEN, so the
#                   apps and the gateway share one token; the Anthropic org id and provider keys set with
#                   infra/scripts/set-secret.sh). On Azure both come from Key Vault (jeffi-ai-gateway-production,
#                   jeffi-production), with no AWS calls.
#                   No key is removed: what the stores lack stays as the Secret has it, hand-set keys included. A
#                   stored value replaces a different one in the Secret only after "yes" (or --yes). To remove one:
#                   kubectl -n jeffi patch secret ai-gateway --type=json -p '[{"op":"remove","path":"/data/KEY"}]'
#                   --dry-run reads the stores and the Secret and writes nothing.
#                   Then `kubectl -n jeffi rollout restart deploy/jeffi-stores-ai-gateway-service`.
#   --switch-url    sets AI_GATEWAY_URL in jeffi/production to the in-cluster gateway (and in Key Vault with
#                   JEFFI_CLOUD=azure, where the Azure pods read it) and refreshes jeffi/store
#                   (store-secret.sh); pods read it when they start. Do this only after /v1/providers answers
#                   there (infra/deploy/k8s/README.md, "AI gateway cutover"). It writes Secrets Manager, so it needs AWS
#                   credentials on either cloud.
# jeffi/ai-gateway/production is created by hand (`aws secretsmanager create-secret ... --secret-string file://x.json`
# with a JSON object of the keys below; its Key Vault copy: infra/deploy/azure/kv-sync.sh); this script never writes it.
# Usage: bash infra/deploy/k8s/bootstrap/ai-gateway-secret.sh [--switch-url] [--dry-run] [--yes] [--cloud=aws|azure]
source "$(dirname "$0")/../db/lib.sh"
SRC=jeffi/ai-gateway/production
URL=http://ai-gateway.jeffi.svc.cluster.local:8080
KEYS="AI_CACHE_PG_URL ANTHROPIC_ORGANIZATION_ID ANTHROPIC_API_KEY OPENAI_API_KEY GOOGLE_AI_API_KEY REPLICATE_API_TOKEN
SARVAM_API_KEY AI_TEXT_PROVIDERS AI_PRICES_JSON AI_EMBED_PROVIDER
AZURE_OPENAI_ENDPOINT AZURE_OPENAI_API_KEY AZURE_OPENAI_API_VERSION AZURE_OPENAI_CHAT_DEPLOYMENT
AZURE_OPENAI_IMAGE_DEPLOYMENT AZURE_OPENAI_EMBED_DEPLOYMENT AZURE_OPENAI_TRANSCRIBE_DEPLOYMENT
AZURE_OPENAI_TTS_DEPLOYMENT AZURE_OPENAI_VIDEO_DEPLOYMENT AZURE_SPEECH_KEY AZURE_SPEECH_REGION AI_GATEWAY_TOKEN
AZURE_OPENAI_CHAT_DEPLOYMENTS AZURE_OPENAI_IMAGE_DEPLOYMENTS AZURE_OPENAI_EMBED_DEPLOYMENTS AZURE_OPENAI_TRANSCRIBE_DEPLOYMENTS
AZURE_OPENAI_TTS_DEPLOYMENTS AZURE_OPENAI_VIDEO_DEPLOYMENTS PIXABAY_API_KEY PEXELS_API_KEY"
FROM_PROD="AI_GATEWAY_TOKEN ANTHROPIC_ORGANIZATION_ID SARVAM_API_KEY GOOGLE_AI_API_KEY REPLICATE_API_TOKEN
AZURE_SPEECH_KEY AZURE_SPEECH_REGION PIXABAY_API_KEY PEXELS_API_KEY"
sm_get() { aws secretsmanager get-secret-value --region us-east-1 --secret-id "$1" --query SecretString --output text; }
# This cloud's copy of a secret; Key Vault names it with dashes (infra/deploy/azure/kv-sync.sh).
get() { if [ "$CLOUD" = azure ]; then kv_secret "$(printf %s "$1" | tr / -)"; else sm_get "$1"; fi; }
umask 077
TMP=$(mktemp -d); on_exit 'rm -rf "$TMP"'

if [[ " $* " == *" --switch-url "* ]]; then
  say "AI_GATEWAY_URL in jeffi/production -> $URL"
  sm_get jeffi/production > "$TMP/prod.json"
  rc=0
  python3 -I - "$TMP/prod.json" "$TMP/prod.new" "$URL" <<'PY' || rc=$?
import json, sys
cur = json.load(open(sys.argv[1]))
if cur.get('AI_GATEWAY_URL') == sys.argv[3]:
    print('  AI_GATEWAY_URL: already the in-cluster URL'); sys.exit(3)
print('  AI_GATEWAY_URL: %s, will be set' % ('different' if cur.get('AI_GATEWAY_URL') else 'missing'))
cur['AI_GATEWAY_URL'] = sys.argv[3]
json.dump(cur, open(sys.argv[2], 'w'))
PY
  [ $rc = 0 ] || [ $rc = 3 ] || exit 1
  # On Azure the pods read Key Vault (jeffi-production, copied to jeffi-store), so it is set there even when
  # Secrets Manager already has it.
  [ $rc = 3 ] && [ "$CLOUD" != azure ] && exit 0
  if $DRY_RUN; then
    [ "$CLOUD" = azure ] && echo "  Key Vault $AZ_KEY_VAULT: jeffi-production AI_GATEWAY_URL would be set, then jeffi-store refreshed"
    echo "Dry run: nothing written."; exit 0
  fi
  confirm "Point the apps at the in-cluster gateway (jeffi/production${CLOUD:+, $CLOUD}) and refresh the store secret?"
  [ $rc = 0 ] && aws secretsmanager put-secret-value --region us-east-1 --secret-id jeffi/production --secret-string "file://$TMP/prod.new" >/dev/null
  if [ "$CLOUD" = azure ]; then
    printf '%s\n' "$URL" | AZ_KEY_VAULT=$AZ_KEY_VAULT bash "$REPO/infra/deploy/azure/kv-sync.sh" --patch jeffi-production AI_GATEWAY_URL --apply | tail -1
  fi
  bash "$(dirname "$0")/store-secret.sh"
  echo "Done. Restart the app pods (the next release does) so they read it."
  exit 0
fi

FROM="Secrets Manager"; [ "$CLOUD" = azure ] && FROM="Key Vault $AZ_KEY_VAULT"
say "Secret ai-gateway (namespace jeffi) from $SRC in $FROM, gaps filled from jeffi/production"
get "$SRC" > "$TMP/gw.json"
get jeffi/production > "$TMP/prod.json"
k8s_tunnel
# Empty output means there is no Secret yet; any other failure stops here.
kubectl -n jeffi get secret ai-gateway --ignore-not-found -o json > "$TMP/cur.json"
rc=0
python3 -I - "$TMP/cur.json" "$TMP/gw.json" "$TMP/prod.json" "$TMP/out.json" "$FROM_PROD" $KEYS <<'PY' || rc=$?
import base64, json, sys
cur, gw, prod, out, from_prod, *keys = sys.argv[1:]
raw = open(cur).read().strip()
cur = (json.loads(raw).get('data') or {}) if raw else {}
gw, prod, from_prod = json.load(open(gw)), json.load(open(prod)), set(from_prod.split())
ok = lambda v: isinstance(v, str) and v.strip()
res, borrowed = {}, []
for k in keys:
    v = gw.get(k)
    if not ok(v) and k in from_prod and ok(prod.get(k)): v = prod[k]; borrowed.append(k)
    if ok(v): res[k] = v
json.dump(res, open(out, 'w'))
names = lambda ks: ' '.join(sorted(ks)) or 'none'
changed = [k for k in res if k in cur and base64.b64decode(cur[k]) != res[k].encode()]
print('  %d keys from the store: %s' % (len(res), names(res)))
print('  from jeffi/production: %s' % names(borrowed))
print('  new in the Secret: %s' % names(k for k in res if k not in cur))
print('  replaced by the stored value: %s' % names(changed))
print('  kept as the Secret has them: %s' % names(k for k in cur if k not in res))
print('  not set (that provider stays unconfigured): %s' % names(k for k in keys if k not in res and k not in cur))
sys.exit(3 if changed else 0)
PY
[ $rc = 0 ] || [ $rc = 3 ] || exit 1
$DRY_RUN && { echo "Dry run: Secret not written."; exit 0; }
[ $rc = 0 ] || confirm "Replace those values in the ai-gateway Secret?"
# The values reach kubectl in a private file or on stdin, never on its command line.
if [ -s "$TMP/cur.json" ]; then
  # A merge patch sets these keys only. An earlier `kubectl apply` left a copy of old values in an annotation: drop it.
  python3 -I - "$TMP/out.json" > "$TMP/patch.json" <<'PY'
import json, sys
print(json.dumps({"metadata": {"annotations": {"kubectl.kubernetes.io/last-applied-configuration": None}},
                  "stringData": json.load(open(sys.argv[1]))}))
PY
  kubectl -n jeffi patch secret ai-gateway --type=merge --patch-file "$TMP/patch.json" >/dev/null
else
  python3 -I - "$TMP/out.json" <<'PY' | kubectl create -f - >/dev/null
import json, sys
print(json.dumps({"apiVersion": "v1", "kind": "Secret", "metadata": {"name": "ai-gateway", "namespace": "jeffi"},
                  "type": "Opaque", "stringData": json.load(open(sys.argv[1]))}))
PY
fi
echo "ai-gateway written. Restart to pick it up: kubectl -n jeffi rollout restart deploy/jeffi-stores-ai-gateway-service"
