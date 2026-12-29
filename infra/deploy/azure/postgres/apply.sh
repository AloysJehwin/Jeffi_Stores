#!/bin/bash
# The managed flagship Postgres and its alerts (main.bicep beside this file), nothing else, in resource group $AZ_RG.
# Without --apply: read-only checks (subnet, DNS zone and link, whether the region offers the size) and what-if,
# which passes even for a size Azure then refuses; --apply stops on a size not offered (FORCE_SIZE=1 goes on), asks
# for a typed yes, deploys. No zone, no high availability. The admin password is Key Vault's pg-managed-admin-password, in a
# 0600 file, never on argv: made when missing; a re-run resets the server to it; --rotate-admin makes a new one and
# rewrites the backup's Secret. Another region than the core's: PG_LOCATION, with PG_VNET_CIDR for the VNet there
# (region-net.bicep: peered with the core's, linked to the same DNS zone); route.sh then adds its postgres subnet to
# the core's tailnet routes (README, Another region now). PG_SERVER_NAME other than <prefix>-pg only for a probe of
# a region, removed with retire.sh: the release scripts and the switch know only <prefix>-pg (k8s/db/target.sh).
# Usage: [PG_SIZE=Standard_D2ds_v5] [PG_STORAGE_GB=64] [PG_BACKUP_DAYS=14] [PG_GEO_BACKUP=true]
#   [PG_ALERT_EMAILS=a@x,b@y] [PG_LOCATION=uaenorth PG_VNET_CIDR=10.61.0.0/16] [PG_SERVER_NAME=jeffi-prod-pg]
#   bash infra/deploy/azure/postgres/apply.sh [--rotate-admin] [--apply]
#   bash infra/deploy/azure/postgres/apply.sh --tier|--connections <size>   (its tier, its max_connections; no Azure call)
#   bash infra/deploy/azure/postgres/apply.sh --subnet <range> [core ranges]   (the postgres subnet of a VNet abroad)
set -euo pipefail
DIR=$(cd "$(dirname "$0")" && pwd)
SUBSCRIPTION=${AZ_SUBSCRIPTION:-Azure subscription 1}
RG=${AZ_RG:-jeffi-prod-cin}
KV=${AZ_KEY_VAULT:-jeffi-prod-kv}
PREFIX=${AZ_PREFIX:-jeffi-prod}
SERVER=${PG_SERVER_NAME:-$PREFIX-pg}
PW_SECRET=pg-managed-admin-password
SIZE=${PG_SIZE:-Standard_D2ds_v5}
# Tiers Microsoft's region table (learn.microsoft.com/azure/postgresql/overview#azure-regions) gives a region no
# sizes in, although the capability API lists them: B2s was refused with SkuNotAvailable in Central India on 25 Dec.
NOT_OFFERED=${PG_NOT_OFFERED:-centralindia:Burstable}
APPLY=false ROTATE=false
die() { echo "$*" >&2; exit 1; }
say() { printf '\n== %s\n' "$*"; }

# The compute tier tiers.json gives a size's family (Standard_B/D/E), or nothing for an unknown one.
tier_of() {
  python3 -I -c 'import json, sys
t, s = json.load(open(sys.argv[1])), sys.argv[2]
print(t.get(s[:10], "") if s.startswith("Standard_") and len(s) > 10 else "")' "$DIR/tiers.json" "$1"
}
# The max_connections Azure gives a size, by its memory (concepts-limits): D has 4 GiB a vCore, E 8, v6 alike.
connections_of() {
  python3 -I -c 'import re, sys
s = sys.argv[1]
b = {"B1ms": 2, "B2s": 4, "B2ms": 8, "B4ms": 16, "B8ms": 32, "B12ms": 48, "B16ms": 64, "B20ms": 80}
m = re.fullmatch(r"Standard_([DE])(\d+)[a-z]*_v\d+", s)
gb = b.get(s[9:], 0) if s.startswith("Standard_B") else int(m.group(2)) * (4 if m.group(1) == "D" else 8) if m else 0
print(next((c for g, c in ((48, 5000), (32, 3437), (16, 1718), (8, 859), (4, 429), (2, 50)) if gb >= g), ""))' "$1"
}
# The VNet range for a server abroad: private IPv4, /16 to /22, clear of the core's ranges (peered networks cannot
# overlap). Prints its postgres subnet, the third /24, as region-net.bicep takes it: <cidr> <core range>...
subnet_of() {
  python3 -I -c 'import ipaddress, sys
try: n = ipaddress.ip_network(sys.argv[1])
except ValueError: sys.exit("PG_VNET_CIDR=%s is not a network address such as 10.61.0.0/16" % sys.argv[1])
if n.version != 4 or not n.is_private or not 16 <= n.prefixlen <= 22:
    sys.exit("PG_VNET_CIDR must be a private IPv4 range from /16 to /22, not %s" % n)
for c in sys.argv[2:]:
    if n.overlaps(ipaddress.ip_network(c, strict=False)): sys.exit("PG_VNET_CIDR %s overlaps the core VNet (%s)" % (n, c))
print(list(n.subnets(new_prefix=24))[2])' "$@"
}

while [ $# -gt 0 ]; do
  case $1 in
    --apply) APPLY=true ;;
    --rotate-admin) ROTATE=true ;;
    --tier)
      t=$(tier_of "${2:?--tier needs a size}")
      [ -n "$t" ] || die "unknown size $2: tiers.json knows $(python3 -I -c 'import json, sys; print(" ".join(json.load(open(sys.argv[1]))))' "$DIR/tiers.json")"
      echo "$t"; exit 0 ;;
    --connections)
      c=$(connections_of "${2:?--connections needs a size}")
      [ -n "$c" ] || die "unknown size $2"
      echo "$c"; exit 0 ;;
    --subnet) shift; [ $# -gt 0 ] || die "--subnet needs a range [core ranges]"; subnet_of "$@"; exit 0 ;;
    *) die "unknown argument $1" ;;
  esac
  shift
done

TIER=$(tier_of "$SIZE")
[ -n "$TIER" ] || die "PG_SIZE=$SIZE: no tier for that family in $DIR/tiers.json"
CONNECTIONS=$(connections_of "$SIZE")
[ -n "$CONNECTIONS" ] || die "PG_SIZE=$SIZE: not a size name Azure uses (Standard_B2s, Standard_D2ds_v5, Standard_E2ads_v6 ...)"
case ${PG_STORAGE_GB:-64} in 32|64|128|256|512|1024|2048|4095|4096|8192|16384|32767) ;; *) die "PG_STORAGE_GB must be a Premium SSD size: 32, 64, 128, 256, 512, 1024 ... 32767" ;; esac
days=${PG_BACKUP_DAYS:-14}; case $days in ''|*[!0-9]*) days=0 ;; esac
[ "$days" -ge 7 ] && [ "$days" -le 35 ] || die "PG_BACKUP_DAYS must be 7 to 35"
case ${PG_GEO_BACKUP:-true} in true|false) ;; *) die "PG_GEO_BACKUP must be true or false" ;; esac
[ -z "${PG_ZONE:-}" ] && [ "${PG_HA:-Disabled}" = Disabled ] || die "no zone, no high availability: PG_ZONE and PG_HA are not taken (README, Decisions)"
for a in $(printf '%s' "${PG_ALERT_EMAILS:-}" | tr ',' ' '); do
  case $a in *@*.*) ;; *) die "PG_ALERT_EMAILS: '$a' is not a mail address" ;; esac
done
[[ $SERVER =~ ^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$ ]] || die "PG_SERVER_NAME: 3 to 63 lowercase letters, digits and hyphens, not '$SERVER'"
[[ -z ${PG_LOCATION:-} || $PG_LOCATION =~ ^[a-z][a-z0-9]+$ ]] || die "PG_LOCATION is a region's name as az prints it (uaenorth, southeastasia), not '$PG_LOCATION'"
if $ROTATE && [ "$SERVER" != "$PREFIX-pg" ]; then die "--rotate-admin is for $PREFIX-pg, whose password the backup's Secret holds"; fi

az account set --subscription "$SUBSCRIPTION"
say "Subscription: $(az account show --query '{name:name,id:id,user:user.name}' -o tsv)"
CORE_LOCATION=$(az group show -n "$RG" --query location -o tsv 2>/dev/null) || die "resource group $RG not found (infra/deploy/azure/apply.sh makes it)"
LOCATION=${PG_LOCATION:-$CORE_LOCATION}
REMOTE_CIDR= PG_SUBNET= RVNET=
if [ "$LOCATION" != "$CORE_LOCATION" ]; then
  [ -n "${PG_VNET_CIDR:-}" ] || die "PG_LOCATION=$LOCATION is not the core's region ($CORE_LOCATION): PG_VNET_CIDR names the range of the VNet there (10.61.0.0/16)"
  core_space=$(az network vnet show -g "$RG" -n "$PREFIX-vnet" --query 'addressSpace.addressPrefixes[]' -o tsv 2>/dev/null) || die "VNet $PREFIX-vnet not found"
  PG_SUBNET=$(subnet_of "$PG_VNET_CIDR" $core_space) || exit 1
  REMOTE_CIDR=$PG_VNET_CIDR RVNET=$PREFIX-$LOCATION-vnet
elif [ -n "${PG_VNET_CIDR:-}" ]; then
  die "PG_VNET_CIDR is for a server in another region than the core's ($CORE_LOCATION): set PG_LOCATION too"
fi

say "Network and DNS (read only)"
deleg=$(az network vnet subnet show -g "$RG" --vnet-name "$PREFIX-vnet" -n postgres --query 'delegations[0].serviceName' -o tsv 2>/dev/null || true)
[ "$deleg" = Microsoft.DBforPostgreSQL/flexibleServers ] || die "subnet postgres of $PREFIX-vnet is missing or not delegated to flexible servers"
echo "  subnet $PREFIX-vnet/postgres: delegated"
DNS_ZONE=$PREFIX.private.postgres.database.azure.com
link=$(az network private-dns link vnet list -g "$RG" -z "$DNS_ZONE" --query "[?ends_with(virtualNetwork.id, '/$PREFIX-vnet')].name | [0]" -o tsv 2>/dev/null || true)
[ -n "$link" ] || die "private DNS zone $DNS_ZONE missing or not linked to $PREFIX-vnet"
echo "  zone $DNS_ZONE: linked ($link)"
if [ -n "$RVNET" ]; then
  # Made by this deployment, or there from an earlier run with the same range: never changed under a live server.
  have=$(az network vnet show -g "$RG" -n "$RVNET" --query 'addressSpace.addressPrefixes[]' -o tsv 2>/dev/null | tr '\n' ' ' || true)
  [ -z "$have" ] || [ "$have" = "$REMOTE_CIDR " ] || die "$RVNET exists with ${have% }, not $REMOTE_CIDR: retire.sh removes it, or take its range"
  echo "  VNet $RVNET ($LOCATION): ${have:+there, }$REMOTE_CIDR, postgres subnet $PG_SUBNET, peered with $PREFIX-vnet, linked to the zone"
  echo "  (the core's tailnet routes need $PG_SUBNET: route.sh --add after the deployment; README, Another region now)"
fi

say "Size $SIZE ($TIER) in $LOCATION"
st=$(az provider show -n Microsoft.DBforPostgreSQL --query registrationState -o tsv 2>/dev/null || echo NotRegistered)
echo "  provider Microsoft.DBforPostgreSQL: $st"
[ "$st" = Registered ] || echo "  (--apply registers it after the typed yes)"
skus=$(az postgres flexible-server list-skus --location "$LOCATION" -o json 2>/dev/null || true)
verdict=0
printf '%s' "$skus" | python3 -I -c '
import json, sys
size, tier, loc = sys.argv[1], sys.argv[2], sys.argv[3]
def g(o, k):  # camelCase, or the snake_case some CLI versions print
    return o.get(k, o.get("".join("_" + c.lower() if c.isupper() else c for c in k))) if isinstance(o, dict) else None
try: caps = json.loads(sys.stdin.read() or "null")
except ValueError: caps = None
caps = [c for c in (caps if isinstance(caps, list) else [caps]) if g(c, "supportedServerEditions") is not None]
if not caps: print("  could not read the region capabilities (retry in a minute)"); sys.exit(4)
feats = [f for c in caps for f in g(c, "supportedFeatures") or []]
restricted = any(g(c, "restricted") == "Enabled" for c in caps) or any(g(f, "name") in ("Restricted", "OfferRestricted") and g(f, "status") == "Enabled" for f in feats)
eds = {g(e, "name"): e for c in caps for e in g(c, "supportedServerEditions") or []}
print("  tiers the API lists: " + (", ".join(sorted(n for n, e in eds.items() if g(e, "status") != "Disabled")) or "none"))
ed = eds.get(tier)
table = loc + ":" + tier in sys.argv[4].split(",")
no_tier = ed is None or g(ed, "status") == "Disabled" or table
sku = next((x for x in g(ed, "supportedServerSkus") or [] if g(x, "name") == size), None)
st, why = (g(sku, "status") or "listed", g(sku, "reason") or g(ed, "reason") or "") if sku else ("", "")
if restricted: print("  the region is restricted for this subscription: Microsoft has to open it (region access request)")
if table: print("  the region table on Microsoft Learn gives " + loc + " no " + tier + " sizes, whatever the API lists: pick another PG_SIZE")
elif no_tier: print("  no " + tier + " sizes here: pick another PG_SIZE")
elif not sku: print("  " + size + " is not offered here: pick another PG_SIZE")
else:
    print("  " + size + ": " + st + (" (" + why + ")" if why else "") + ", zones " + (",".join(map(str, g(sku, "supportedZones") or [])) or "none listed"))
    if st == "Visible" and not why: print("  (Visible, not Available: Microsoft says no more; the create decides)")
sys.exit(3 if restricted or no_tier or not sku or st == "Disabled" or why else 0)' "$SIZE" "$TIER" "$LOCATION" "$NOT_OFFERED" || verdict=$?
echo "  (listed is not allowed: what-if, validate and this list all passed B2s, which Azure refused on 25 Dec; a real create decides)"
existing=$(az postgres flexible-server show -g "$RG" -n "$SERVER" --query '[state, sku.name, version, location]' -o tsv 2>/dev/null | tr '\t\n' '  ' || true)
echo "  server $SERVER: ${existing:-not there yet}"
if [ -n "$existing" ]; then
  # az prints the display name (UAE North): compared without case and spaces.
  at=$(printf '%s' "$existing" | awk '{ $1 = $2 = $3 = ""; print }' | tr -d ' ' | tr '[:upper:]' '[:lower:]')
  [ "$at" = "$LOCATION" ] || die "$SERVER runs in $at, not $LOCATION: a server cannot move; retire.sh removes it first (README, Another region now)"
fi
if [ "$SERVER" != "$PREFIX-pg" ]; then
  echo "  $SERVER is a probe: the release scripts and the switch know only $PREFIX-pg; remove it with retire.sh (PG_SERVER_NAME=$SERVER)"
fi
if [ "$verdict" != 0 ] && $APPLY; then
  if [[ " $existing " == *" $SIZE "* ]]; then
    echo "  $SERVER already runs $SIZE: an update creates nothing new"
  elif [ "${FORCE_SIZE:-}" = 1 ]; then
    echo "  FORCE_SIZE=1: trying anyway"
  elif [ "$verdict" = 4 ]; then
    die "Stopped: the region's capabilities could not be read; retry, or FORCE_SIZE=1 tries anyway"
  else
    die "Stopped: $SIZE is not offered in $LOCATION (above); FORCE_SIZE=1 tries anyway"
  fi
fi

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

PW_FILE=$pwfile SIZE=$SIZE CONNECTIONS=$CONNECTIONS LOCATION=$LOCATION SERVER=$SERVER REMOTE_CIDR=$REMOTE_CIDR python3 -I -c '
import json, os
e = os.environ.get
p = {"location": e("LOCATION"), "serverName": e("SERVER"), "remoteVnetCidr": e("REMOTE_CIDR"),
     "size": e("SIZE"), "storageGb": int(e("PG_STORAGE_GB") or 64), "backupDays": int(e("PG_BACKUP_DAYS") or 14),
     "geoBackup": (e("PG_GEO_BACKUP") or "true") == "true", "maxConnections": int(e("CONNECTIONS")),
     "adminPassword": open(e("PW_FILE")).read().strip(),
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
read -r -p "Create or update $SERVER ($SIZE, $TIER) in $LOCATION${RVNET:+ with $RVNET} as above? Type yes to continue: " ok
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
    "${k[@]}" create secret generic flagship-db-backup --from-literal=host="$SERVER.postgres.database.azure.com" \
      --from-literal=username=jeffiadmin --from-file=password="$pwfile" --dry-run=client -o yaml |
      "${k[@]}" apply --server-side --field-manager=pg-managed --force-conflicts -f - >/dev/null
    echo "  flagship-db-backup: the new password; the release scripts read the vault on every run"
  else
    echo "  no flagship-db-backup yet (before the switch): only the release scripts and pg-managed use the admin, both from the vault"
  fi
  exit 0
fi
if [ "$SERVER" != "$PREFIX-pg" ]; then echo "Next: what the probe was for, then bash infra/deploy/azure/postgres/retire.sh with PG_SERVER_NAME=$SERVER"
elif [ -n "$RVNET" ]; then echo "Next: bash infra/deploy/azure/postgres/route.sh --add $PG_SUBNET, the tailnet rules (README, Another region now), then bash infra/deploy/azure/pg-managed/rehearse.sh"
else echo "Next: bash infra/deploy/azure/pg-managed/rehearse.sh (infra/deploy/azure/postgres/README.md)"; fi
