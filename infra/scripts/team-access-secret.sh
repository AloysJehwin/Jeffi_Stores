#!/usr/bin/env bash
# Sets controller-only settings (TEAM_* team-access connectors, COSTS_* bill sources) where the controller reads them:
#   prod   jeffi/production in Secrets Manager and jeffi-production in Key Vault (jeffi-prod-kv)
#   local  .env.local.overrides and .env.local in the main checkout (the founder's machine only)
# Never jeffi/local: the jeffi-developers group can read it. Never jeffi/store: store-secret-exclude.txt keeps TEAM_*/COSTS_* out.
# Values are never printed: plain settings as KEY=VALUE arguments, a secret by hidden prompt (KEY) or from a file
# (KEY --file <path>, e.g. the GitHub App's .pem; stored single-line with \n escapes everywhere).
#
#   infra/scripts/team-access-secret.sh TEAM_AWS_ROLE_ARN=arn:aws:iam::...:role/jeffi-team-access TEAM_AWS_CONSOLE_URL=https://...
#   infra/scripts/team-access-secret.sh TEAM_TAILSCALE_API_KEY
#   infra/scripts/team-access-secret.sh TEAM_GITHUB_PRIVATE_KEY --file ~/Downloads/jeffi-team-access.private-key.pem
#   infra/scripts/team-access-secret.sh COSTS_ANTHROPIC_ADMIN_KEY        (hidden prompt)
#   flags: --only prod|local   --dry-run (names and targets only)
# The controller pod reads its secret at startup: restart it after a prod change (printed at the end).
set -euo pipefail
umask 077
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
SM_ID=jeffi/production KV=${AZ_KEY_VAULT:-jeffi-prod-kv} KV_NAME=jeffi-production
ROOT=$(cd "$(dirname "$(git -C "$(dirname "$0")" rev-parse --path-format=absolute --git-common-dir)")" && pwd)
ONLY='' DRY=false FILE='' ARGS=()
while [ $# -gt 0 ]; do case $1 in
  --only) ONLY=$2; shift ;;
  --dry-run) DRY=true ;;
  --file) FILE=$2; shift ;;
  -h|--help) sed -n '2,14p' "$0"; exit 0 ;;
  -*) echo "unknown flag $1" >&2; exit 2 ;;
  *) ARGS+=("$1") ;;
esac; shift; done
[ ${#ARGS[@]} -gt 0 ] || { echo "nothing to set (see --help)" >&2; exit 2; }
PROD=true LOCAL=true
case $ONLY in '') ;; prod) LOCAL=false ;; local) PROD=false ;; *) echo "--only prod|local" >&2; exit 2 ;; esac

# Every pair goes into $TMP/new.json; values never reach argv of another process or the terminal.
python3 -I -c 'import json,sys; json.dump({}, open(sys.argv[1], "w"))' "$TMP/new.json"
add() { # <key> <file holding the value>
  [[ $1 =~ ^(TEAM|COSTS)_[A-Z0-9_]+$ ]] || { echo "$1: only TEAM_* or COSTS_* keys" >&2; exit 2; }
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

if $PROD; then
  # Through the two sanctioned writers (set-secret.sh, kv-sync.sh --patch), one key at a time, each value single-line
  # (\n escaped; the connectors unescape) because --patch reads one line.
  REPO=$(cd "$(dirname "$0")/../.." && pwd)
  python3 -I -c 'import json,os,sys
for k, v in json.load(open(sys.argv[1])).items(): open(os.path.join(sys.argv[2], k), "w").write(v.replace("\n", "\\n"))' "$TMP/new.json" "$TMP"
  for k in ${KEYS//,/ }; do
    out=$(bash "$REPO/infra/scripts/set-secret.sh" "$k" --file "$TMP/$k" --only production --yes --no-restart 2>&1) || { printf '%s\n' "$out" | tail -3 >&2; exit 1; }
    printf '%s\n' "$out" | grep -E "written|already set|Rollback" || true
    out=$({ cat "$TMP/$k"; echo; } | AZ_KEY_VAULT=$KV bash "$REPO/infra/deploy/azure/kv-sync.sh" --patch "$KV_NAME" "$k" --apply 2>&1) || { printf '%s\n' "$out" | tail -3 >&2; exit 1; }
    printf '%s\n' "$out" | grep -E "written" || true
    rm -f "$TMP/$k"
  done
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
