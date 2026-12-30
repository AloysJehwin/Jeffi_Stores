#!/bin/bash
# Resizes the core VM (the whole platform runs on it): one restart, 5 to 10 minutes without the platform; the stores'
# own nodes keep running. Checks first, read only: Azure offers the size as a resize (no deallocate), the quota,
# accelerated networking, the data disks; the load since SINCE (default 7 days ago): the average CPU at most half the
# new vCPUs, the 95th percentile of the 5-minute peaks within them, the memory in use at its peak at most 85%; the
# requests of the pods on it (kubectl: AZ_KUBECONFIG, K8S_NODE) at most 80%, as a pod waits where they don't fit.
# A misfit stops it (FORCE=1 goes on). Way back: this script with the old size. Dry run by default; --apply asks for
# the size, typed. Usage: [SINCE=2027-01-10] bash infra/deploy/azure/core-resize.sh <size> [--apply]
set -euo pipefail
SUBSCRIPTION=${AZ_SUBSCRIPTION:-Azure subscription 1}
RG=${AZ_RG:-jeffi-prod-cin}
VM=${AZ_CORE_VM:-${AZ_PREFIX:-jeffi-prod}-core}
APPLY=false SIZE=
die() { echo "$*" >&2; exit 1; }
say() { printf '\n== %s\n' "$*"; }
for a in "$@"; do
  case $a in
    --apply) APPLY=true ;;
    Standard_*) [ -z "$SIZE" ] || die "one size"; SIZE=$a ;;
    *) die "unknown argument $a (a size is Standard_...)" ;;
  esac
done
[ -n "$SIZE" ] || die "usage: bash infra/deploy/azure/core-resize.sh <size> [--apply]   e.g. Standard_E2ps_v6"
[[ $SIZE =~ ^Standard_[A-Za-z0-9_]+$ ]] || die "not a size name: $SIZE"
SINCE=${SINCE:-$(python3 -I -c 'import datetime as d; print((d.datetime.now(d.timezone.utc) - d.timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%SZ"))')}
[[ $SINCE =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}(T[0-9:]{8}Z)?$ ]] || die "SINCE is a date (2027-01-10) or a UTC time (2027-01-10T18:30:00Z)"
[[ $SINCE == *T* ]] || SINCE=${SINCE}T00:00:00Z
NOW=$(date -u +%Y-%m-%dT%H:%M:%SZ)
tmp=$(mktemp -d); chmod 700 "$tmp"; trap 'rm -rf "$tmp"' EXIT

az account set --subscription "$SUBSCRIPTION"
say "$VM (read only)"
# [[...]]: one tab-separated row; a flat list comes one value per line.
IFS=$'\t' read -r ID OLD LOC POWER NIC ZONE <<< "$(az vm show -d -g "$RG" -n "$VM" --query '[[id, hardwareProfile.vmSize, location, powerState, networkProfile.networkInterfaces[0].id, zones[0]]]' -o tsv)"
[ "${ZONE:-None}" != None ] || ZONE=
[ -n "${ID:-}" ] || die "VM $VM not found in $RG"
disks=$(az vm show -g "$RG" -n "$VM" --query 'length(storageProfile.dataDisks)' -o tsv)
echo "  $OLD, $POWER, $LOC${ZONE:+ zone $ZONE}, $disks data disk(s)"
[ "$SIZE" != "$OLD" ] || { echo "  already $SIZE: nothing to do"; exit 0; }
if ! az vm list-vm-resize-options -g "$RG" -n "$VM" --query '[].name' -o tsv | grep -qx "$SIZE"; then
  die "$SIZE is not offered as a resize of $VM while it runs (another hardware cluster, or restricted here): no deallocate is done here"
fi
echo "  $SIZE: offered as a resize (a restart)"
an=$(az network nic show --ids "$NIC" --query enableAcceleratedNetworking -o tsv 2>/dev/null || echo false)

az vm list-skus -l "$LOC" --resource-type virtualMachines --all -o json > "$tmp/skus.json"
az vm list-usage -l "$LOC" -o json > "$tmp/usage.json"
az monitor metrics list --resource "$ID" --metrics "Percentage CPU" "Available Memory Bytes" --interval PT5M \
  --aggregation Average Maximum Minimum --start-time "$SINCE" --end-time "$NOW" -o json > "$tmp/metrics.json"
kubectl --kubeconfig "${AZ_KUBECONFIG:-$HOME/.kube/jeffi-azure.yaml}" --request-timeout=30s get pods -A \
  --field-selector "spec.nodeName=${K8S_NODE:-core}" -o json > "$tmp/pods.json" 2> "$tmp/kubectl.err" || rm -f "$tmp/pods.json"

say "Does $SIZE carry the load since $SINCE?"
verdict=0
python3 -I - "$tmp" "$OLD" "$SIZE" "$disks" "$an" "$ZONE" "${K8S_NODE:-core}" <<'PY' || verdict=$?
import json, re, sys
d, old, new, disks, an, zone, node = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), sys.argv[5].lower() == "true", sys.argv[6], sys.argv[7]
skus = {s["name"]: s for s in json.load(open(d + "/skus.json"))}
def cap(s, k):
    return next((c["value"] for c in s.get("capabilities") or [] if c["name"] == k), None)
bad = []
if new not in skus: print("  %s: not listed in this region" % new); sys.exit(2)
o, n = skus[old], skus[new]
ov, nv, om, nm = int(cap(o, "vCPUs")), int(cap(n, "vCPUs")), float(cap(o, "MemoryGB")), float(cap(n, "MemoryGB"))
print("  %s: %d vCPU, %g GB -> %s: %d vCPU, %g GB" % (old, ov, om, new, nv, nm))
# A Zone restriction bars only zonal VMs in those zones; the core has no zone (today's size carries the same one).
for r in n.get("restrictions") or []:
    zones = (r.get("restrictionInfo") or {}).get("zones") or []
    if r.get("type") != "Zone" or zone in zones:
        bad.append("restricted for this subscription (%s%s)" % (r.get("reasonCode"), ", zone " + zone if zone else ""))
if cap(n, "PremiumIO") != "True": bad.append("no Premium SSD (the OS disk is P10)")
if int(cap(n, "MaxDataDiskCount") or 0) < disks: bad.append("takes fewer data disks than %d" % disks)
if an and cap(n, "AcceleratedNetworkingEnabled") != "True": bad.append("no accelerated networking (the NIC has it on)")
usage = {u["name"]["value"]: u for u in json.load(open(d + "/usage.json"))}
fam_o, fam_n = o.get("family"), n.get("family")
for key, extra in ((fam_n, nv - (ov if fam_o == fam_n else 0)), ("cores", nv - ov)):
    u = usage.get(key)
    if u and int(u["currentValue"]) + extra > int(u["limit"]):
        bad.append("quota %s: %s used + %d > %s" % (key, u["currentValue"], extra, u["limit"]))
series = {}
for m in json.load(open(d + "/metrics.json"))["value"]:
    pts = m["timeseries"][0]["data"] if m.get("timeseries") else []
    series[m["name"]["value"]] = pts
def vals(metric, agg):
    return sorted(p[agg] for p in series.get(metric, []) if p.get(agg) is not None)
avg, peaks, free = vals("Percentage CPU", "average"), vals("Percentage CPU", "maximum"), vals("Available Memory Bytes", "minimum")
free = [v for v in free if v > 0]  # a 0 is a metric gap, not a full memory
if len(avg) < 288 or len(free) < 288:
    print("  less than a day of metrics since the start: nothing to judge by")
    bad.append("not enough metrics")
else:
    a = sum(avg) / len(avg) * ov / 100
    p95 = peaks[int(len(peaks) * .95)] * ov / 100
    used = om - free[int(len(free) * .01)] / 1024 ** 3
    print("  CPU: average %.2f vCPU (limit %.1f), 95th percentile of the 5-minute peaks %.2f vCPU (limit %d)" % (a, nv / 2, p95, nv))
    print("  memory in use at its peak: %.1f GB (limit %.1f, 85%% of %g)" % (used, nm * .85, nm))
    if a > nv / 2: bad.append("average CPU above half of %d vCPU" % nv)
    if p95 > nv: bad.append("CPU peaks above %d vCPU" % nv)
    if used > nm * .85: bad.append("memory: %.1f GB in use > 85%% of %g GB" % (used, nm))
# Requests, not use: a pod waits where they don't fit. Jobs' pods come and go; the 20% left is for a release's extra pod
# and the two ordinary CronJobs.
def millis(v):
    return 0 if not v else float(v[:-1]) if v.endswith("m") else float(v) * 1000
def mib(v):
    m = re.match(r"([0-9.]+)([A-Za-z]*)$", v or "0")
    return float(m.group(1)) * {"Ki": 2 ** -10, "Mi": 1, "Gi": 2 ** 10, "Ti": 2 ** 20, "k": 1e3 / 2 ** 20, "M": 1e6 / 2 ** 20, "G": 1e9 / 2 ** 20}.get(m.group(2), 2 ** -20)
try:
    pods = json.load(open(d + "/pods.json"))["items"]
except OSError:
    err = open(d + "/kubectl.err").read().strip().splitlines()
    bad.append("the pods' requests unread (kubectl: %s)" % (err[-1][:120] if err else "no answer"))
else:
    cpu = mem = 0
    if not pods: bad.append("no pods on node %s (K8S_NODE)" % node)
    for p in pods:
        if p["status"].get("phase") not in ("Running", "Pending") or any(o.get("kind") == "Job" for o in p["metadata"].get("ownerReferences") or []):
            continue
        for c in p["spec"]["containers"]:
            r = (c.get("resources") or {}).get("requests") or {}
            cpu, mem = cpu + millis(r.get("cpu")), mem + mib(r.get("memory"))
    print("  requests of the pods on it: %.0fm CPU, %.0f MiB (limit %.0fm, %.0f MiB: 80%% of %d vCPU, %g GB)" % (cpu, mem, nv * 800, nm * 1024 * .8, nv, nm))
    if cpu > nv * 800: bad.append("requests: %.0fm CPU > 80%% of %d vCPU" % (cpu, nv))
    if mem > nm * 1024 * .8: bad.append("requests: %.0f MiB > 80%% of %g GB" % (mem, nm))
for b in bad: print("  MISFIT: " + b)
sys.exit(1 if bad else 0)
PY
case $verdict in
  0) echo "  fits" ;;
  2) die "Stopped: $SIZE is not a size of $LOC" ;;
  *) if [ "${FORCE:-}" = 1 ]; then echo "  FORCE=1: going on despite the misfit"; else die "Stopped: $SIZE does not carry the load (above); FORCE=1 goes on"; fi ;;
esac
echo "  way back: bash infra/deploy/azure/core-resize.sh $OLD --apply (the same restart)"
if ! $APPLY; then echo "Dry run: nothing changed. --apply resizes: one restart, 5 to 10 minutes without the platform."; exit 0; fi
[ -t 0 ] || die "needs a terminal for the typed confirmation"
read -r -p "Restart $VM as $SIZE now (5 to 10 minutes without the platform)? Type $SIZE to continue: " ok
# A scroll in tmux types arrow keys into the line: drop escape sequences and control characters first.
ok=$(printf '%s' "$ok" | LC_ALL=C sed -e $'s#\033\\[[0-?]*[ -/]*[@-~]##g' -e $'s#\033[NO][@-~]##g' | LC_ALL=C tr -d '\001-\037\177')
[ "$ok" = "$SIZE" ] || die "Stopped."
az vm resize -g "$RG" -n "$VM" --size "$SIZE" -o none
echo "  $VM: $(az vm show -d -g "$RG" -n "$VM" --query '[[hardwareProfile.vmSize, powerState]]' -o tsv | tr '\t' ' ')"
echo "Next: the platform's pods come back by themselves; check them (kubectl --kubeconfig ~/.kube/jeffi-azure.yaml -n jeffi get pods) and watch a week before the next step"
