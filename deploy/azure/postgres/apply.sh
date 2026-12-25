#!/bin/bash
# The managed flagship Postgres and its alerts (main.bicep beside this file), nothing else, in resource group $AZ_RG.
# Without --apply: read-only checks (delegated subnet, private DNS zone and its link, the size in the region) and
# what-if; --apply asks for a typed yes, then creates or updates. The admin password is Key Vault's
# pg-managed-admin-password, in a 0600 file, never on argv: made when missing; a re-run resets the server to it;
# --rotate-admin makes a new one and also rewrites the backup's Secret. Alerts mail PG_ALERT_EMAILS (comma list).
# Usage: [PG_SIZE=Standard_D2ds_v5] [PG_STORAGE_GB=64] [PG_BACKUP_DAYS=14] [PG_GEO_BACKUP=true] [PG_ZONE=1|2|3]
#   [PG_HA=Disabled|SameZone|ZoneRedundant] [PG_ALERT_EMAILS=...] bash deploy/azure/postgres/apply.sh [--rotate-admin] [--apply]
#   bash deploy/azure/postgres/apply.sh --tier Standard_D2ds_v5   (the tier for a size; no Azure call)
set -euo pipefail
DIR=$(cd "$(dirname "$0")" && pwd)
SUBSCRIPTION=${AZ_SUBSCRIPTION:-Azure subscription 1}
RG=${AZ_RG:-jeffi-prod-cin}
KV=${AZ_KEY_VAULT:-jeffi-prod-kv}
PREFIX=${AZ_PREFIX:-jeffi-prod}
PW_SECRET=pg-managed-admin-password
SIZE=${PG_SIZE:-Standard_D2ds_v5}
APPLY=false ROTATE=false
die() { echo "$*" >&2; exit 1; }
say() { printf '\n== %s\n' "$*"; }

# The compute tier tiers.json gives a size's family (Standard_B/D/E), or nothing for an unknown one.
tier_of() {
  python3 -I -c 'import json, sys
t, s = json.load(open(sys.argv[1])), sys.argv[2]
print(t.get(s[:10], "") if s.startswith("Standard_") and len(s) > 10 else "")' "$DIR/tiers.json" "$1"
}

while [ $# -gt 0 ]; do
  case $1 in
    --apply) APPLY=true ;;
    --rotate-admin) ROTATE=true ;;
    --tier)
      t=$(tier_of "${2:?--tier needs a size}")
      [ -n "$t" ] || die "unknown size $2: tiers.json knows $(python3 -I -c 'import json, sys; print(" ".join(json.load(open(sys.argv[1]))))' "$DIR/tiers.json")"
      echo "$t"; exit 0 ;;
    *) die "unknown argument $1" ;;
  esac
  shift
done

TIER=$(tier_of "$SIZE")
[ -n "$TIER" ] || die "PG_SIZE=$SIZE: no tier for that family in $DIR/tiers.json"
case ${PG_HA:-Disabled} in Disabled|SameZone|ZoneRedundant) ;; *) die "PG_HA must be Disabled, SameZone or ZoneRedundant" ;; esac
case ${PG_GEO_BACKUP:-true} in true|false) ;; *) die "PG_GEO_BACKUP must be true or false" ;; esac
[ "$TIER" != Burstable ] || [ "${PG_HA:-Disabled}" = Disabled ] || die "high availability needs General Purpose or Memory Optimized"
for a in $(printf '%s' "${PG_ALERT_EMAILS:-}" | tr ',' ' '); do
  case $a in *@*.*) ;; *) die "PG_ALERT_EMAILS: '$a' is not a mail address" ;; esac
done

az account set --subscription "$SUBSCRIPTION"
say "Subscription: $(az account show --query '{name:name,id:id,user:user.name}' -o tsv)"
LOCATION=$(az group show -n "$RG" --query location -o tsv 2>/dev/null) || die "resource group $RG not found (deploy/azure/apply.sh makes it)"

say "Network and DNS (read only)"
deleg=$(az network vnet subnet show -g "$RG" --vnet-name "$PREFIX-vnet" -n postgres --query 'delegations[0].serviceName' -o tsv 2>/dev/null || true)
[ "$deleg" = Microsoft.DBforPostgreSQL/flexibleServers ] || die "subnet postgres of $PREFIX-vnet is missing or not delegated to flexible servers"
echo "  subnet $PREFIX-vnet/postgres: delegated"
DNS_ZONE=$PREFIX.private.postgres.database.azure.com
link=$(az network private-dns link vnet list -g "$RG" -z "$DNS_ZONE" --query "[?ends_with(virtualNetwork.id, '/$PREFIX-vnet')].name | [0]" -o tsv 2>/dev/null || true)
[ -n "$link" ] || die "private DNS zone $DNS_ZONE missing or not linked to $PREFIX-vnet"
echo "  zone $DNS_ZONE: linked ($link)"

say "Size $SIZE ($TIER) in $LOCATION"
st=$(az provider show -n Microsoft.DBforPostgreSQL --query registrationState -o tsv 2>/dev/null || echo NotRegistered)
echo "  provider Microsoft.DBforPostgreSQL: $st"
[ "$st" = Registered ] || echo "  (--apply registers it after the typed yes)"
skus=$(az postgres flexible-server list-skus --location "$LOCATION" -o json 2>/dev/null || echo '[]')
printf '%s' "$skus" | python3 -I -c '
import json, sys
size, hits = sys.argv[1], []
def walk(o):
    if isinstance(o, dict):
        if o.get("name") == size: hits.append(o)
        for v in o.values(): walk(v)
    elif isinstance(o, list):
        for v in o: walk(v)
try: walk(json.load(sys.stdin))
except ValueError: print("  could not read the region capabilities"); sys.exit(0)
zones = ",".join(sorted({z for h in hits for z in (h.get("supportedZones") or [])})) or "none listed"
print("  offered here, zones: " + zones if hits else "  NOT offered here: pick another PG_SIZE")
print("  (the list can say offered while the subscription is still refused: SkuNotAvailable, Microsoft request 2611260030001583)")' "$SIZE"
existing=$(az postgres flexible-server show -g "$RG" -n "$PREFIX-pg" --query '[state, sku.name, version]' -o tsv 2>/dev/null | tr '\t\n' '  ' || true)
echo "  server $PREFIX-pg: ${existing:-not there yet}"

tmp=$(mktemp -d); chmod 700 "$tmp"; trap 'rm -rf "$tmp"' EXIT
pwfile=$tmp/pw new_pw=$ROTATE
if ! $ROTATE && ! (umask 077; az keyvault secret show --vault-name "$KV" --name "$PW_SECRET" --query value -o tsv > "$pwfile" 2> "$tmp/err"); then
  grep -q SecretNotFound "$tmp/err" || { cat "$tmp/err" >&2; die "could not read $PW_SECRET from $KV"; }
  new_pw=true
fi
if $new_pw; then
  # Upper, lower and digits (the service wants three kinds); URL-safe, so pgpass and URLs need no escaping.
  (umask 077; python3 -I -c 'import secrets, string
while True:
    p = secrets.token_urlsafe(24)
    if all(any(c in s for c in p) for s in (string.ascii_uppercase, string.ascii_lowercase, string.digits)): break
print(p, end="")' > "$pwfile")
  if $ROTATE && $APPLY; then echo "  $PW_SECRET: a new one replaces the vault's before the deployment"
  elif $ROTATE; then echo "  $PW_SECRET: --rotate-admin; this what-if uses a throwaway one, --apply stores a new one"
  elif $APPLY; then echo "  $PW_SECRET: not in $KV yet, a new one is stored before the deployment"
  else echo "  $PW_SECRET: not in $KV yet; this what-if uses a throwaway one, --apply stores a new one"; fi
fi

PW_FILE=$pwfile SIZE=$SIZE python3 -I -c '
import json, os
e = os.environ.get
p = {"size": e("SIZE"), "storageGb": int(e("PG_STORAGE_GB") or 64), "backupDays": int(e("PG_BACKUP_DAYS") or 14),
     "geoBackup": (e("PG_GEO_BACKUP") or "true") == "true", "zone": e("PG_ZONE") or "",
     "highAvailability": e("PG_HA") or "Disabled", "adminPassword": open(e("PW_FILE")).read().strip(),
     "alertEmails": [a.strip() for a in (e("PG_ALERT_EMAILS") or "").split(",") if a.strip()]}
print(json.dumps({"$schema": "https://schema.management.azure.com/schemas/2019-04-01/deploymentParameters.json#",
  "contentVersion": "1.0.0.0", "parameters": {k: {"value": v} for k, v in p.items()}}))' > "$tmp/params.json"

n=$(printf '%s' "${PG_ALERT_EMAILS:-}" | tr ',' '\n' | grep -c '@' || true)
if [ "$n" -gt 0 ]; then say "Alerts: $n address(es), the rules in alerts.bicep"
else say "Alerts: none (PG_ALERT_EMAILS unset); alert rules made by an earlier run stay as they are"; fi
args=(--resource-group "$RG" --template-file "$DIR/main.bicep" --parameters "@$tmp/params.json")
say "What-if"
az deployment group what-if --name jeffi-postgres "${args[@]}"
if ! $APPLY; then echo "Dry run: nothing created or stored. Re-run with --apply to deploy."; exit 0; fi
read -r -p "Create or update $PREFIX-pg ($SIZE, $TIER) in $RG as above? Type yes to continue: " ok
[ "$ok" = yes ] || die "Stopped."
[ "$st" = Registered ] || az provider register -n Microsoft.DBforPostgreSQL --wait
if $new_pw; then
  az keyvault secret set --vault-name "$KV" --name "$PW_SECRET" --file "$pwfile" --encoding utf-8 \
    --content-type 'admin password of the managed flagship Postgres' -o none
fi
az deployment group create --name "jeffi-postgres-$(date +%Y%m%d-%H%M)" "${args[@]}" --query 'properties.outputs' -o json
if $ROTATE; then
  k=(kubectl --kubeconfig "${AZ_KUBECONFIG:-$HOME/.kube/jeffi-azure.yaml}" --request-timeout=30s -n jeffi)
  if "${k[@]}" get secret flagship-db-backup -o name >/dev/null 2>&1; then
    "${k[@]}" create secret generic flagship-db-backup --from-literal=host="$PREFIX-pg.postgres.database.azure.com" \
      --from-literal=username=jeffiadmin --from-file=password="$pwfile" --dry-run=client -o yaml |
      "${k[@]}" apply --server-side --field-manager=pg-managed --force-conflicts -f - >/dev/null
    echo "  flagship-db-backup: the new password; the release scripts read the vault on every run"
  else
    echo "  no flagship-db-backup yet (before the switch): only the release scripts and pg-managed use the admin, both from the vault"
  fi
  exit 0
fi
echo "Next: bash deploy/azure/pg-managed/rehearse.sh (deploy/azure/postgres/README.md)"
