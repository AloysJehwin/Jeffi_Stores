#!/bin/bash
# When the running core throws old releases' images away. Without --apply it only shows the limits, the disk and the
# images. With it, the core gets the limits a new one starts with (cloud-init/core.sh, 10-images.conf): from 70% of the
# disk down to 55%, and after 4 days unused. That restarts k3s: the Kubernetes API is away for about half a minute, the
# pods keep running.
# Usage: bash infra/deploy/azure/node-images.sh [--apply]
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
RG=${AZ_RG:-jeffi-prod-cin} VM=${AZ_CORE_VM:-jeffi-prod-core}
export KUBECONFIG=${KUBECONFIG:-$HOME/.kube/jeffi-azure.yaml}
DIR=/var/lib/rancher/k3s/agent/etc/kubelet.conf.d

show() {
  kubectl get --raw /api/v1/nodes/core/proxy/configz | python3 -I -c '
import json, sys
c = json.load(sys.stdin)["kubeletconfig"]
print("limits: from %s%% down to %s%%, unused for %s" % (c["imageGCHighThresholdPercent"], c["imageGCLowThresholdPercent"], c["imageMaximumGCAge"]))'
  kubectl get --raw /api/v1/nodes/core/proxy/stats/summary | python3 -I -c '
import json, sys
n = json.load(sys.stdin)["node"]; fs, im = n["fs"], n["runtime"]["imageFs"]
print("disk:   %.0f of %.0f GB used (%.0f%%), images %.0f GB" % (fs["usedBytes"] / 1e9, fs["capacityBytes"] / 1e9, 100 * fs["usedBytes"] / fs["capacityBytes"], im["usedBytes"] / 1e9))'
}

show
[ "${1:-}" = --apply ] || { echo "(nothing changed; --apply writes the new limits and restarts k3s)"; exit 0; }
conf=$(sed -n '/^apiVersion: kubelet.config/,/^imageMaximumGCAge/p' "$HERE/cloud-init/core.sh")
[ "$(grep -c . <<<"$conf")" = 5 ] || { echo "10-images.conf not found in cloud-init/core.sh" >&2; exit 1; }
echo "$conf"
read -r -p "Write this to $DIR/10-images.conf on $VM and restart k3s? Type yes: " a
[ "$a" = yes ] || { echo "Stopped."; exit 1; }
az vm run-command invoke -g "$RG" -n "$VM" --command-id RunShellScript --query 'value[0].message' -o tsv --scripts "set -e
mkdir -p $DIR
echo $(base64 <<<"$conf" | tr -d '\n') | base64 -d > $DIR/10-images.conf
systemctl restart k3s; sleep 15; systemctl is-active k3s"
for _ in $(seq 1 30); do kubectl get --raw /readyz >/dev/null 2>&1 && break; sleep 5; done
kubectl wait --for=condition=Ready node/core --timeout=120s
show
