#!/bin/bash
# Void every certificate the Azure core's current CAs signed, above all the k3s admin kubeconfig that sat in GitHub
# as KUBECONFIG_AZURE_B64: Kubernetes has no CRLs, so the only way is a full CA replacement (docs.k3s.io/cli/
# certificate, rotate-ca --force, custom CA). Disruptive; worth it only if that certificate may have been copied.
#   (none)       preflight, read-only: the core's CA files, k3s version, nodes
#   --stage      generate the new CA set in /opt/k3s-rotate on the core (the live tls/ is not touched)
#   --rotate     k3s certificate rotate-ca --force on that set, restart k3s, print the manual steps. Type-to-confirm.
# Runs on the core through az vm run-command (no Tailscale or kubeconfig needed).
# Usage: bash infra/deploy/azure/k3s-rotate-ca.sh [--stage|--rotate]
set -euo pipefail
RG=${AZ_RG:-jeffi-prod-cin} VM=${AZ_CORE_VM:-jeffi-prod-core} STAGE=/opt/k3s-rotate
K3S_REF=${K3S_REF:-v1.37.2+k3s1} # the cluster's version: the generator script from the same release
MODE=preflight; for a in "$@"; do case $a in --stage) MODE=stage ;; --rotate) MODE=rotate ;; esac; done
on_core() {
  az vm run-command invoke -g "$RG" -n "$VM" --command-id RunShellScript --scripts "$1" --query 'value[0].message' -o tsv
}

echo "== Preflight on $VM"
on_core "set -e; k3s --version | head -1; ls -1 /var/lib/rancher/k3s/server/tls | grep -E 'ca\\.(crt|key)\$|root-ca|intermediate|service\\.key' ;
  ls -d $STAGE/server/tls 2>/dev/null && echo 'staged set present' || echo 'nothing staged';
  k3s kubectl get nodes -o wide --no-headers | awk '{print \$1, \$2, \$6}'"
[ "$MODE" = preflight ] && { echo "Preflight only (--stage, then --rotate)."; exit 0; }

if [ "$MODE" = stage ]; then
  url="https://raw.githubusercontent.com/k3s-io/k3s/${K3S_REF/+/%2B}/contrib/util/generate-custom-ca-certs.sh"
  echo "== Staging a new CA set in $STAGE (generator: $url)"
  on_core "set -e; umask 077; rm -rf $STAGE; mkdir -p $STAGE/server/tls
    cp /var/lib/rancher/k3s/server/tls/service.key $STAGE/server/tls/
    curl -sfL '$url' -o $STAGE/generate.sh
    DATA_DIR=$STAGE bash $STAGE/generate.sh >/dev/null
    ls -1 $STAGE/server/tls | tr '\n' ' '"
  echo "Staged. Back up $STAGE/server/tls/root-ca.* and intermediate-ca.* off the core before --rotate."
  exit 0
fi

echo "== Rotating: every node and every API client re-trusts the new CAs; the old admin kubeconfig stops working."
read -r -p "Type 'rotate the jeffi-azure CA' to continue: " a
[ "$a" = 'rotate the jeffi-azure CA' ] || { echo "Stopped."; exit 1; }
on_core "set -e; test -s $STAGE/server/tls/client-ca.key
  cp -a /var/lib/rancher/k3s/server/tls /root/k3s-tls-backup-\$(date +%Y%m%d%H%M%S)
  k3s certificate rotate-ca --force --path=$STAGE/server
  systemctl restart k3s; sleep 20; systemctl is-active k3s
  k3s kubectl get nodes --no-headers | awk '{print \$1, \$2}'"
cat <<'EOF'
Rotated. By hand, in this order:
  1. restart k3s-agent on every other node (the tenant edge, each store node); one that won't rejoin needs
     /var/lib/rancher/k3s/agent/server-ca.crt removed before the restart;
  2. restart every pod that talks to the API with an in-cluster CA bundle (kubectl -n <ns> rollout restart ...);
  3. copy the new /etc/rancher/k3s/k3s.yaml from the core to ~/.kube/jeffi-azure.yaml yourself (server
     https://<core Tailscale IP>:6443): this script never prints it.
ServiceAccount tokens (CI's jeffi-ci) keep working: the old service.key stays appended.
EOF
