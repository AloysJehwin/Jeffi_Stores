#!/bin/bash
# voice-service's k8s Secret (`voice-service`, namespace jeffi; platform/48-voice-service.yaml) and the controller's
# switch to it. Prints key names, never values. The Azure core: JEFFI_CLOUD=azure.
#   (default)        builds the Secret: SERVICE_AUTH_SECRET (so the controller and voice-service accept each other's
#                    tokens) and the provider keys below from jeffi/production, a key the Secret already holds kept
#                    when production lacks it; keeps the Secret's VOICE_WS_KEY (or makes one), its ANTHROPIC_*
#                    federation ids and its wif-issuer.pem. Restarts the Deployment when it runs.
#   --wif-key <pem>  the voice issuer's private key (voice-service/README.md, "Claude through federation", step 1)
#   --rule <fdrl_…>  the voice federation rule (step 3), stored as ANTHROPIC_FEDERATION_RULE_ID
#   --switch-url     sets VOICE_SERVICE_URL in jeffi/production (Secrets Manager, then Key Vault) to the in-cluster
#                    service. Not needed in the cluster: platform/40-controller-service.yaml sets it, and env wins.
# A provider key missing everywhere is listed; add it with infra/scripts/set-secret.sh KEY --only production.
# Usage: JEFFI_CLOUD=azure bash infra/deploy/k8s/bootstrap/voice-secret.sh [--wif-key <pem>] [--rule <id>] [--switch-url] [--dry-run] [--yes]
source "$(dirname "$0")/../db/lib.sh"
URL=http://jeffi-stores-voice-service.jeffi.svc.cluster.local:8080
FROM_PROD="SERVICE_AUTH_SECRET SARVAM_API_KEY AZURE_SPEECH_KEY AZURE_SPEECH_REGION ANTHROPIC_ORGANIZATION_ID
TWILIO_ACCOUNT_SID TWILIO_AUTH_TOKEN EXOTEL_API_KEY EXOTEL_API_TOKEN"
KEEP="VOICE_WS_KEY ANTHROPIC_FEDERATION_RULE_ID ANTHROPIC_SERVICE_ACCOUNT_ID ANTHROPIC_WORKSPACE_ID wif-issuer.pem"
DEPLOY=jeffi-stores-voice-service
WIF_KEY='' RULE='' SWITCH=false
while [ $# -gt 0 ]; do
  case $1 in
    --wif-key) WIF_KEY=${2/#\~/$HOME}; shift ;;
    --rule) RULE=$2; shift ;;
    --switch-url) SWITCH=true ;;
  esac
  shift
done
get() { aws secretsmanager get-secret-value --region us-east-1 --secret-id "$1" --query SecretString --output text; }
umask 077
TMP=$(mktemp -d); on_exit 'rm -rf "$TMP"'

if $SWITCH; then
  say "VOICE_SERVICE_URL in jeffi/production -> $URL"
  printf '%s' "$URL" > "$TMP/url"
  if $DRY_RUN; then
    bash "$REPO/infra/scripts/set-secret.sh" VOICE_SERVICE_URL --file "$TMP/url" --only production --dry-run | grep -E '^ +jeffi/production' || true
    echo "Dry run: nothing written."; exit 0
  fi
  confirm "Point the production controller at the in-cluster voice-service?"
  bash "$REPO/infra/scripts/set-secret.sh" VOICE_SERVICE_URL --file "$TMP/url" --only production --yes --no-restart | grep -E 'written|already set|Rollback' || true
  if [ "$CLOUD" = azure ]; then
    { cat "$TMP/url"; echo; } | AZ_KEY_VAULT=$AZ_KEY_VAULT bash "$REPO/infra/deploy/azure/kv-sync.sh" --patch jeffi-production VOICE_SERVICE_URL --apply | tail -1
  fi
  echo "Done. Restart the controller (the next release does) so it reads it."
  exit 0
fi

[ -z "$WIF_KEY" ] || grep -q 'PRIVATE KEY' "$WIF_KEY" 2>/dev/null || { echo "Not a PEM private key: $WIF_KEY" >&2; exit 1; }
[ -z "$RULE" ] || [[ $RULE == fdrl_* ]] || { echo "A federation rule id starts with fdrl_: $RULE" >&2; exit 1; }
say "Secret voice-service (namespace jeffi) from jeffi/production"
get jeffi/production > "$TMP/prod.json"
k8s_tunnel
kubectl -n jeffi get secret voice-service -o json > "$TMP/cur.json" 2>/dev/null || echo '{}' > "$TMP/cur.json"
python3 -I - "$TMP/prod.json" "$TMP/cur.json" "$TMP/out.json" "$WIF_KEY" "$RULE" "$FROM_PROD" "$KEEP" <<'PY' || exit 1
import base64, json, secrets, sys
prod_f, cur_f, out_f, wif, rule, from_prod, keep = sys.argv[1:8]
prod = json.load(open(prod_f))
cur = {k: base64.b64decode(v).decode() for k, v in (json.load(open(cur_f)).get('data') or {}).items()}
ok = lambda v: isinstance(v, str) and v.strip()
res, missing, held = {}, [], []
for k in from_prod.split():
    if ok(prod.get(k)): res[k] = prod[k]
    elif ok(cur.get(k)): res[k] = cur[k]; held.append(k)
    else: missing.append(k)
if 'SERVICE_AUTH_SECRET' not in res:
    sys.exit('  SERVICE_AUTH_SECRET is not in jeffi/production: the controller and voice-service could not trust each other')
kept = [k for k in keep.split() if ok(cur.get(k))]
res.update({k: cur[k] for k in kept})
made = []
if not ok(res.get('VOICE_WS_KEY')): res['VOICE_WS_KEY'] = secrets.token_urlsafe(32); made.append('VOICE_WS_KEY (new)')
if wif: res['wif-issuer.pem'] = open(wif).read(); made.append('wif-issuer.pem')
if rule: res['ANTHROPIC_FEDERATION_RULE_ID'] = rule; made.append('ANTHROPIC_FEDERATION_RULE_ID')
json.dump(res, open(out_f, 'w'))
print('  %d keys: %s' % (len(res), ' '.join(sorted(res))))
print('  kept from the current Secret: %s' % (' '.join(kept + held) or 'none'))
print('  set now: %s' % (' '.join(made) or 'none'))
print('  not set (that provider stays off): %s' % (' '.join(missing) or 'none'))
if 'wif-issuer.pem' not in res or 'ANTHROPIC_FEDERATION_RULE_ID' not in res:
    print('  Claude: no voice issuer key or rule yet, so calls cannot reach Claude (README "Claude through federation")')
PY
$DRY_RUN && { echo "Dry run: Secret not written."; exit 0; }
confirm "Write the voice-service Secret?"
# The values reach kubectl on stdin as a manifest, never on its command line.
python3 -I - "$TMP/out.json" <<'PY' | kubectl apply -f - >/dev/null
import json, sys
print(json.dumps({"apiVersion": "v1", "kind": "Secret", "metadata": {"name": "voice-service", "namespace": "jeffi"},
                  "type": "Opaque", "stringData": json.load(open(sys.argv[1]))}))
PY
echo "voice-service Secret written."
if [ "$(kubectl -n jeffi get deploy "$DEPLOY" -o jsonpath='{.spec.replicas}' 2>/dev/null || echo 0)" -gt 0 ]; then
  kubectl -n jeffi rollout restart infra/deploy/"$DEPLOY" >/dev/null && echo "Restarted $DEPLOY."
else
  echo "$DEPLOY is at 0 replicas: set replicas: 1 in platform/48-voice-service.yaml and release."
fi
