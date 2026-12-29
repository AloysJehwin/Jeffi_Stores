#!/bin/bash
# CI's kubeconfig for the Azure core: ServiceAccount jeffi-ci's token (ci-access.yaml) in place of the k3s admin
# certificate, written to the KUBECONFIG_AZURE_B64 repo secret. Run with the admin kubeconfig (the break-glass, and
# the way back). The new login must first pass a server-side dry run of the platform manifests and auth can-i checks.
#   (none)     dry run: applies nothing; checks the current token when it exists
#   --apply    apply ci-access.yaml, check, then set the repo secret
#   --rotate   as --apply with a new token: deleting the old Secret voids the old token at once
# Usage: JEFFI_CLOUD=azure FLAGSHIP_CLOUD=azure bash infra/deploy/azure/ci-kubeconfig.sh [--apply|--rotate]
export JEFFI_CLOUD=azure FLAGSHIP_CLOUD=${FLAGSHIP_CLOUD:-azure}
MODE=dry; for a in "$@"; do case $a in --apply) MODE=apply ;; --rotate) MODE=rotate ;; esac; done
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/../k8s/db/lib.sh"
NS=jeffi-ci SECRET=jeffi-ci-token GH_REPO=${GH_REPO:-AloysJehwin/Jeffi_Stores}

if [ "$MODE" = rotate ]; then
  say "Revoking the current token"
  kubectl -n "$NS" delete secret "$SECRET" --ignore-not-found --wait=true
fi
if [ "$MODE" != dry ]; then
  say "ServiceAccount, token Secret and ClusterRole"
  kubectl apply -f "$HERE/ci-access.yaml"
  for _ in $(seq 1 30); do
    [ -n "$(kubectl -n "$NS" get secret "$SECRET" -o jsonpath='{.data.token}' 2>/dev/null)" ] && break
    sleep 2
  done
fi
if [ -z "$(kubectl -n "$NS" get secret "$SECRET" -o jsonpath='{.data.token}' 2>/dev/null)" ]; then
  echo "No token in $NS/$SECRET yet (dry run before the first --apply, or the token controller hasn't filled it)."
  exit 0
fi

umask 077
d=$(mktemp -d); on_exit "rm -rf '$d'"
cfg=$d/config
server=$(kubectl config view --minify -o jsonpath='{.clusters[0].cluster.server}')
cadata=$(kubectl config view --minify --raw -o jsonpath='{.clusters[0].cluster.certificate-authority-data}')
token=$(kubectl -n "$NS" get secret "$SECRET" -o jsonpath='{.data.token}' | base64 -d)
# A heredoc, so the token is in no process's argv.
cat > "$cfg" <<EOF
apiVersion: v1
kind: Config
clusters: [{ name: jeffi-azure, cluster: { server: '$server', certificate-authority-data: '$cadata' } }]
users: [{ name: jeffi-ci, user: { token: '$token' } }]
contexts: [{ name: jeffi-ci, context: { cluster: jeffi-azure, user: jeffi-ci, namespace: jeffi } }]
current-context: jeffi-ci
EOF
unset token

say "As jeffi-ci ($server)"
KUBECONFIG=$cfg kubectl auth whoami -o jsonpath='{.status.userInfo.username}{"\n"}'
fail=0
while read -r verb res ns; do
  if KUBECONFIG=$cfg kubectl auth can-i "$verb" "$res" -n "$ns" >/dev/null 2>&1; then echo "can $verb $res in $ns"
  else echo "CANNOT $verb $res in $ns" >&2; fail=1; fi
done <<'CHECKS'
create pods/portforward jeffi
create pods/exec jeffi
get pods/log jeffi
create jobs jeffi
delete jobs jeffi
get cronjobs jeffi
patch deployments jeffi
get secrets jeffi
create secrets tenant-x
create namespaces default
CHECKS
say "The platform manifests, as a server-side dry run"
if ! platform_manifests "$(image_tag)" | KUBECONFIG=$cfg kubectl apply --dry-run=server -f - >"$d/apply.log" 2>&1; then
  grep -iE 'forbidden|error' "$d/apply.log" | head -20 >&2; fail=1
else
  echo "$(wc -l < "$d/apply.log" | tr -d ' ') objects accepted"
fi
KUBECONFIG=$cfg kubectl auth can-i delete nodes >/dev/null 2>&1 && echo "note: it can delete nodes (the provisioner's role has it, so CI must too)"
KUBECONFIG=$cfg kubectl auth can-i escalate clusterroles >/dev/null 2>&1 && { echo "It can escalate roles: ci-access.yaml must not grant that" >&2; fail=1; }
[ "$fail" = 0 ] || { echo "Not switching CI: jeffi-ci lacks a right the release uses (above). Add it to ci-access.yaml." >&2; exit 1; }
if [ "$MODE" = dry ]; then echo "Dry run: the repo secret is unchanged (--apply)."; exit 0; fi

say "KUBECONFIG_AZURE_B64 in $GH_REPO"
base64 < "$cfg" | tr -d '\n' | gh secret set KUBECONFIG_AZURE_B64 --repo "$GH_REPO"
echo "Set. CI's next release logs in as system:serviceaccount:$NS:jeffi-ci; the admin kubeconfig is no longer in GitHub."
