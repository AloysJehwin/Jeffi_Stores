#!/usr/bin/env bash
# Sets the controller's team-access connector settings (TEAM_* keys only) where the controller reads them:
#   prod   jeffi/production in Secrets Manager and jeffi-production in Key Vault (jeffi-prod-kv)
#   local  .env.local.overrides and .env.local in the main checkout (the founder's machine only)
# Never jeffi/local: the jeffi-developers group can read it. Never jeffi/store: store-secret-exclude.txt keeps TEAM_* out.
# Values are never printed: plain settings as KEY=VALUE arguments, a secret by hidden prompt (KEY) or from a file
# (KEY --file <path>, e.g. the GitHub App's .pem; stored single-line with \n escapes locally).
#
#   scripts/team-access-secret.sh TEAM_AWS_ROLE_ARN=arn:aws:iam::...:role/jeffi-team-access TEAM_AWS_CONSOLE_URL=https://...
#   scripts/team-access-secret.sh TEAM_TAILSCALE_API_KEY
#   scripts/team-access-secret.sh TEAM_GITHUB_PRIVATE_KEY --file ~/Downloads/jeffi-team-access.private-key.pem
#   flags: --only prod|local   --dry-run (names and targets only)
# The controller pod reads its secret at startup: restart it after a prod change (printed at the end).
set -euo pipefail
umask 077
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
SM_ID=jeffi/production KV=${AZ_KEY_VAULT:-jeffi-prod-kv} KV_NAME=jeffi-production REGION=${AWS_REGION:-us-east-1}
ROOT=$(cd "$(dirname "$(git -C "$(dirname "$0")" rev-parse --path-format=absolute --git-common-dir)")" && pwd)
ONLY='' DRY=false FILE='' ARGS=()
while [ $# -gt 0 ]; do case $1 in
  --only) ONLY=$2; shift ;;
  --dry-run) DRY=true ;;
  --file) FILE=$2; shift ;;
  -h|--help) sed -n '2,13p' "$0"; exit 0 ;;
  -*) echo "unknown flag $1" >&2; exit 2 ;;
  *) ARGS+=("$1") ;;
esac; shift; done
[ ${#ARGS[@]} -gt 0 ] || { echo "nothing to set (see --help)" >&2; exit 2; }
PROD=true LOCAL=true
case $ONLY in '') ;; prod) LOCAL=false ;; local) PROD=false ;; *) echo "--only prod|local" >&2; exit 2 ;; esac

# Every pair goes into $TMP/new.json; values never reach argv of another process or the terminal.
python3 -I -c 'import json,sys; json.dump({}, open(sys.argv[1], "w"))' "$TMP/new.json"
add() { # <key> <file holding the value>
  [[ $1 =~ ^TEAM_[A-Z0-9_]+$ ]] || { echo "$1: only TEAM_* keys" >&2; exit 2; }
  python3 -I -c 'import json,sys
d = json.load(open(sys.argv[1])); v = open(sys.argv[3]).read().strip()
if not v: sys.exit(sys.argv[2] + ": empty value")
d[sys.argv[2]] = v; json.dump(d, open(sys.argv[1], "w"))' "$TMP/new.json" "$1" "$2"
}
for a in "${ARGS[@]}"; do
  if [[ $a == *=* ]]; then printf '%s' "${a#*=}" > "$TMP/v"; add "${a%%=*}" "$TMP/v"
  elif [ -n "$FILE" ]; then add "$a" "$FILE"
  else read -rsp "$a: " v; echo; printf '%s' "$v" > "$TMP/v"; unset v; add "$a" "$TMP/v"; fi
done
rm -f "$TMP/v"
KEYS=$(python3 -I -c 'import json,sys; print(",".join(json.load(open(sys.argv[1]))))' "$TMP/new.json")
if $DRY; then echo "would set $KEYS in:$($PROD && echo " $SM_ID (Secrets Manager), $KV/$KV_NAME (Key Vault)")$($LOCAL && echo " $ROOT/.env.local.overrides")"; exit 0; fi

# <current JSON file> -> merged into <out>; prints the changed key names.
merge() { python3 -I -c 'import json,sys
cur = json.load(open(sys.argv[1])); new = json.load(open(sys.argv[2]))
changed = [k for k, v in new.items() if cur.get(k) != v]; cur.update(new)
json.dump(cur, open(sys.argv[3], "w")); print(",".join(changed))' "$1" "$TMP/new.json" "$2"; }

if $PROD; then
  aws secretsmanager get-secret-value --region "$REGION" --secret-id "$SM_ID" --query SecretString --output text > "$TMP/sm"
  ch=$(merge "$TMP/sm" "$TMP/sm.new")
  if [ -n "$ch" ]; then aws secretsmanager put-secret-value --region "$REGION" --secret-id "$SM_ID" --secret-string "file://$TMP/sm.new" >/dev/null; echo "$SM_ID: set $ch"; else echo "$SM_ID: unchanged"; fi
  az keyvault secret show --vault-name "$KV" --name "$KV_NAME" --query value -o json | python3 -I -c 'import json,sys; open(sys.argv[1], "w").write(json.load(sys.stdin))' "$TMP/kv"
  ch=$(merge "$TMP/kv" "$TMP/kv.new")
  if [ -n "$ch" ]; then az keyvault secret set --vault-name "$KV" --name "$KV_NAME" --file "$TMP/kv.new" --encoding utf-8 --output none; echo "$KV/$KV_NAME: set $ch"; else echo "$KV/$KV_NAME: unchanged"; fi
  rm -f "$TMP"/sm* "$TMP"/kv*
fi

if $LOCAL; then
  # One line per key (newlines escaped); replaces an existing line. .env.local too, so the dev server reloads it.
  for f in "$ROOT/.env.local.overrides" "$ROOT/.env.local"; do
    [ "$f" = "$ROOT/.env.local" ] && [ ! -f "$f" ] && continue
    touch "$f"
    python3 -I -c 'import json,sys
new = json.load(open(sys.argv[1])); path = sys.argv[2]
lines = [l for l in open(path).read().splitlines() if l.split("=", 1)[0] not in new]
lines += [k + "=" + v.replace("\n", "\\n") for k, v in new.items()]
open(path, "w").write("\n".join(lines) + "\n")' "$TMP/new.json" "$f"
  done
  echo "local: set $KEYS in .env.local.overrides and .env.local"
fi
$PROD && echo "Restart the controller to read them: kubectl --kubeconfig ~/.kube/jeffi-azure.yaml -n jeffi rollout restart deployment/jeffi-stores-controller-service"
exit 0
