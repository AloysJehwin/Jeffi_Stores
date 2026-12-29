#!/bin/bash
# Removes a managed server that serves nobody any more: a probe (apply.sh with PG_SERVER_NAME), or the one abroad once
# back.sh brought the data home (README, Another region now). Its lock, its alert rules and action group go with it;
# for a server outside the core's region also its VNet, both peerings and the DNS zone's link to that VNet (the
# core's tailnet route stays: route.sh --remove). Refuses <prefix>-pg while the target (flagship-db-target) is managed.
# The service keeps a deleted server's backups for five days (createMode ReviveDropped,
# learn.microsoft.com/azure/postgresql/backup-restore/how-to-restore-deleted-server), nothing after. Dry run by
# default; --apply asks for the server's name, typed. A run whose server is gone already only removes what is left:
# give PG_LOCATION then, to find its VNet. Usage: [PG_SERVER_NAME=jeffi-prod-pg] bash infra/deploy/azure/postgres/retire.sh [--apply]
set -euo pipefail
SUBSCRIPTION=${AZ_SUBSCRIPTION:-Azure subscription 1}
RG=${AZ_RG:-jeffi-prod-cin}
KV=${AZ_KEY_VAULT:-jeffi-prod-kv}
PREFIX=${AZ_PREFIX:-jeffi-prod}
SERVER=${PG_SERVER_NAME:-$PREFIX-pg}
ZONE=$PREFIX.private.postgres.database.azure.com
APPLY=false
tmp=$(mktemp -d); chmod 700 "$tmp"; trap 'rm -rf "$tmp"' EXIT
die() { echo "$*" >&2; exit 1; }
say() { printf '\n== %s\n' "$*"; }
for a in "$@"; do case $a in --apply) APPLY=true ;; *) die "unknown argument $a" ;; esac; done
[[ $SERVER =~ ^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$ ]] || die "PG_SERVER_NAME: not a server name: '$SERVER'"
[[ -z ${PG_LOCATION:-} || $PG_LOCATION =~ ^[a-z][a-z0-9]+$ ]] || die "PG_LOCATION is a region's name as az prints it, not '$PG_LOCATION'"

az account set --subscription "$SUBSCRIPTION"
CORE_LOCATION=$(az group show -n "$RG" --query location -o tsv 2>/dev/null) || die "resource group $RG not found"
say "Server $SERVER (read only)"
ID= SUBNET= LOC=
if info=$(az postgres flexible-server show -g "$RG" -n "$SERVER" --query '[[id, state, sku.name, location, network.delegatedSubnetResourceId]]' -o tsv 2>/dev/null) && [ -n "$info" ]; then
  IFS=$'\t' read -r ID state sku LOC SUBNET <<< "$info"
  [ "$SUBNET" != None ] || SUBNET=  # a null comes as None inside a row
  LOC=$(printf '%s' "$LOC" | tr -d ' ' | tr '[:upper:]' '[:lower:]')
  echo "  $state, $sku, in $LOC"
else
  echo "  not there (deleted already, or never made)"
  LOC=${PG_LOCATION:-}
fi

# The server the services use is never removed here: back.sh first.
if [ "$SERVER" = "$PREFIX-pg" ] && [ -n "$ID" ]; then
  if ! target=$(az keyvault secret show --vault-name "$KV" --name flagship-db-target --query value -o tsv 2>"$tmp/kv"); then
    grep -q SecretNotFound "$tmp/kv" || die "could not read flagship-db-target from $KV"
    target=pod
  fi
  target=$(printf '%s' "$target" | tr -d '[:space:]')
  echo "  flagship-db-target: $target"
  [ "$target" = pod ] || die "the services use $SERVER ($target): bash infra/deploy/azure/pg-managed/back.sh first"
fi

RVNET=
if [ -n "$SUBNET" ]; then
  v=${SUBNET%/subnets/*}; RVNET=${v##*/}
elif [ -n "$LOC" ] && [ "$LOC" != "$CORE_LOCATION" ]; then
  RVNET=$PREFIX-$LOC-vnet
fi
# Only a VNet region-net.bicep made: never the core's.
case $RVNET in "$PREFIX-vnet") RVNET= ;; "$PREFIX-"*-vnet) ;; *) RVNET= ;; esac
if [ -n "$RVNET" ] && ! az network vnet show -g "$RG" -n "$RVNET" --query name -o tsv >/dev/null 2>&1; then
  echo "  VNet $RVNET: gone already"; RVNET=
fi

LOCKS= RULES= GROUP=
if [ -n "$ID" ]; then
  LOCKS=$(az lock list -g "$RG" -o json 2>/dev/null | python3 -I -c 'import json, sys
p = sys.argv[1].lower() + "/providers/microsoft.authorization/locks/"
for l in json.load(sys.stdin) or []:
    if l["id"].lower().startswith(p): print(l["id"])' "$ID" || true)
  RULES=$(az monitor metrics alert list -g "$RG" -o json 2>/dev/null | python3 -I -c 'import json, sys
sid = sys.argv[1].lower()
for r in json.load(sys.stdin) or []:
    if any(s.lower() == sid for s in r.get("scopes") or []): print(r["name"])' "$ID" || true)
fi
GROUP=$(az monitor action-group show -g "$RG" -n "$SERVER-alerts" --query name -o tsv 2>/dev/null || true)

say "Would remove"
n=0
for l in $LOCKS; do echo "  lock ${l##*/}"; n=$((n + 1)); done
[ -z "$ID" ] || { echo "  server $SERVER and its databases (backups revivable for five days)"; n=$((n + 1)); }
for r in $RULES; do echo "  alert rule $r"; n=$((n + 1)); done
[ -z "$GROUP" ] || { echo "  action group $GROUP"; n=$((n + 1)); }
if [ -n "$RVNET" ]; then
  echo "  peering $PREFIX-vnet/to-$RVNET, the DNS link $RVNET, VNet $RVNET"; n=$((n + 1))
  space=$(az network vnet show -g "$RG" -n "$RVNET" --query "subnets[?name=='postgres'].addressPrefix | [0]" -o tsv 2>/dev/null || true)
  [ -z "$space" ] || echo "  (then: bash infra/deploy/azure/postgres/route.sh --remove $space, and the tailnet rules for it)"
fi
[ "$n" -gt 0 ] || { echo "  nothing: $SERVER and its network are gone"; exit 0; }
if ! $APPLY; then echo "Dry run: nothing removed. Re-run with --apply."; exit 0; fi
[ -t 0 ] || die "needs a terminal for the typed confirmation"
read -r -p "Remove the above for good? Type $SERVER to continue: " ok
[ "$ok" = "$SERVER" ] || die "Stopped."

for l in $LOCKS; do az lock delete --ids "$l"; echo "  lock ${l##*/}: removed"; done
for r in $RULES; do az monitor metrics alert delete -g "$RG" -n "$r"; done
[ -z "$GROUP" ] || az monitor action-group delete -g "$RG" -n "$GROUP"
if [ -n "$ID" ]; then
  az postgres flexible-server delete -g "$RG" -n "$SERVER" --yes
  echo "  $SERVER: deleted"
fi
if [ -n "$RVNET" ]; then
  # Gone already on a re-run: their errors are shown, not fatal.
  az network vnet peering delete -g "$RG" --vnet-name "$PREFIX-vnet" -n "to-$RVNET" || true
  az network private-dns link vnet delete -g "$RG" -z "$ZONE" -n "$RVNET" --yes || true
  # The delegated subnet stays in use for some minutes after the server is gone.
  i=0
  until az network vnet delete -g "$RG" -n "$RVNET" 2>"$tmp/vnet"; do
    i=$((i + 1))
    [ $i -lt 30 ] || { cat "$tmp/vnet" >&2; die "VNet $RVNET still in use after 15 minutes: re-run later (PG_LOCATION=$LOC)"; }
    sleep "${RETIRE_WAIT:-30}"
  done
  echo "  $RVNET with its peerings and DNS link: removed"
fi
echo "Done. The name $SERVER can be taken again; Microsoft advises another name for a while if a create fails on DNS."
