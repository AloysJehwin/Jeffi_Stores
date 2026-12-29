#!/bin/bash
# The subnets the core advertises to the tailnet (Tailscale subnet routes, masqueraded): the store nodes on AWS, CI and
# the operators reach the managed server only through them. A server in another region (apply.sh with PG_LOCATION)
# needs its postgres subnet here too, and the tailnet rules beside it (README, Another region now). Reads and sets the
# core's routes through az vm run-command; every other route stays as it is. Not kept by a rebuilt core (cloud-init
# advertises its own subnet only): run --add again after one. Without --apply it only reads the routes (a command on
# the core that changes nothing); --apply asks for the word routes, typed.
# Usage: bash infra/deploy/azure/postgres/route.sh [--add <cidr> | --remove <cidr>] [--apply]
set -euo pipefail
SUBSCRIPTION=${AZ_SUBSCRIPTION:-Azure subscription 1}
RG=${AZ_RG:-jeffi-prod-cin}
VM=${AZ_CORE_VM:-${AZ_PREFIX:-jeffi-prod}-core}
APPLY=false OP= CIDR=
die() { echo "$*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case $1 in
    --apply) APPLY=true ;;
    --add|--remove) [ -z "$OP" ] || die "one of --add and --remove"; OP=${1#--}; CIDR=${2:?$1 needs a range}; shift ;;
    *) die "unknown argument $1" ;;
  esac
  shift
done
if [ -n "$OP" ]; then
  CIDR=$(python3 -I -c 'import ipaddress, sys
try: n = ipaddress.ip_network(sys.argv[1])
except ValueError: sys.exit("%s is not a network address such as 10.61.2.0/24" % sys.argv[1])
if n.version != 4 or not n.is_private or n.prefixlen < 24: sys.exit("a private IPv4 subnet of /24 or smaller, not %s" % n)
print(n)' "$CIDR") || exit 1
fi

# One script on the core; its last line is routes=<comma list>, as Tailscale holds them after the change (if any).
core() { # [<new comma list>]
  local out
  out=$(az vm run-command invoke -g "$RG" -n "$VM" --command-id RunShellScript --query 'value[0].message' -o tsv \
    --scripts "set -eu
${1:+tailscale set --advertise-routes='$1'}
printf 'routes=%s\n' \"\$(tailscale debug prefs | python3 -c 'import json, sys; print(\",\".join(json.load(sys.stdin).get(\"AdvertiseRoutes\") or []))')\"") ||
    die "az vm run-command on $VM failed"
  printf '%s\n' "$out" | sed -n 's/^routes=//p' | tail -1
}

az account set --subscription "$SUBSCRIPTION"
now=$(core)
# The core always advertises its own postgres subnet: an empty answer is a failed read, never a list to replace.
[ -n "$now" ] || die "could not read the routes of $VM (tailscale debug prefs): nothing changed"
echo "$VM advertises: $now"
[ -n "$OP" ] || exit 0
new=$(python3 -I -c 'import sys
cur, op, c = [r for r in sys.argv[1].split(",") if r], sys.argv[2], sys.argv[3]
out = cur + [c] if op == "add" and c not in cur else [r for r in cur if not (op == "remove" and r == c)]
print(",".join(out))' "$now" "$OP" "$CIDR")
if [ "$new" = "$now" ]; then echo "nothing to $OP: $CIDR is $([ "$OP" = add ] && echo already there || echo not there)"; exit 0; fi
[ -n "$new" ] || die "that would leave the core advertising nothing"
echo "after --$OP $CIDR: $new"
if [ "$OP" = add ]; then
  echo "the tailnet accepts it by itself only with an autoApprovers entry (infra/deploy/tailscale/azure-acl-snippet.hujson), else in the admin console; the rules for $CIDR:5432 are in README, Another region now"
fi
if ! $APPLY; then echo "Dry run: the routes are unchanged. Re-run with --apply."; exit 0; fi
[ -t 0 ] || die "needs a terminal for the typed confirmation"
read -r -p "Set the core's tailnet routes to $new? Type routes to continue: " ok
[ "$ok" = routes ] || die "Stopped."
got=$(core "$new")
[ "$got" = "$new" ] || die "the core now advertises '$got', not '$new': look at it before going on"
echo "$VM advertises: $got"
