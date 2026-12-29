#!/bin/bash
# One app to a hotfix image and nothing else (hotfix.yml's Deploy job, or by hand): `kubectl set image` on the
# flagship's jeffi-stores-<app>-service, then each store's {slug}-<app>-service, each waited on and smoke-tested; a
# failed target is undone and the run stops (a flagship that passed stays). Manifests, routes and config stay as the
# release left them; --stores=all also points the `release` ConfigMap at the image. --undo: previous ReplicaSets and
# ConfigMap. Refuses a target whose live image the tag does not carry (a release since production synced); --force.
# Usage: rollout.sh <tag|-> <app> [--flagship] [--stores=none|all|<slug>,…] [--undo] [--force] [--dry-run] [--cloud=aws|azure]
# Prints live=true to GITHUB_OUTPUT once a target serves the image.
source "$(dirname "$0")/../db/lib.sh"
source "$(dirname "$0")/lib.sh"
refuse_if_aws_retired
TAG=${1:?tag}; APP=${2:?app}
FLAGSHIP=false STORES=none UNDO=false FORCE=false
for a in "${@:3}"; do case $a in --flagship) FLAGSHIP=true ;; --stores=*) STORES=${a#--stores=} ;; --undo) UNDO=true ;; --force) FORCE=true ;; esac; done
hf_is_app "$APP" || { echo "unknown app $APP: $HOTFIX_APPS" >&2; exit 2; }
[ "$STORES" = none ] || hf_is_store_app "$APP" || { echo "$APP runs on the platform only" >&2; exit 2; }
$UNDO || [ "$TAG" != - ] || { echo "a tag is needed to roll forward" >&2; exit 2; }
$FLAGSHIP || [ "$STORES" != none ] || { echo "neither --flagship nor --stores: nothing to roll" >&2; exit 2; }
IMAGE=$HOTFIX_REGISTRY/$(hf_deploy "$APP"):$TAG
C=$(hf_container "$APP")
SUMMARY=${GITHUB_STEP_SUMMARY:-/dev/null}
OUT=${GITHUB_OUTPUT:-/dev/null}
k8s_tunnel

STORE_TARGETS=()
if [ "$STORES" = all ]; then
  for ns in $(kubectl get ns -l jeffi.io/tier=tenant -o jsonpath='{.items[*].metadata.name}'); do
    d=$(hf_store_deploy "${ns#tenant-}" "$APP")
    if kubectl -n "$ns" get deploy "$d" >/dev/null 2>&1; then STORE_TARGETS+=("$ns/$d"); fi
  done
elif [ "$STORES" != none ]; then
  for s in ${STORES//,/ }; do
    d=$(hf_store_deploy "$s" "$APP")
    kubectl -n "tenant-$s" get deploy "$d" >/dev/null 2>&1 || { echo "tenant-$s has no $d" >&2; exit 1; }
    STORE_TARGETS+=("tenant-$s/$d")
  done
fi
FLAG_TARGET=''
if $FLAGSHIP; then
  FLAG_TARGET=jeffi/$(hf_deploy "$APP")
  kubectl -n jeffi get deploy "${FLAG_TARGET#*/}" >/dev/null || exit 1
fi
ALL=(${FLAG_TARGET:+"$FLAG_TARGET"} ${STORE_TARGETS[@]+"${STORE_TARGETS[@]}"})
[ ${#ALL[@]} -gt 0 ] || { echo "no Deployment to roll" >&2; exit 1; }

image_of() { kubectl -n "${1%%/*}" get deploy "${1#*/}" -o "jsonpath={.spec.template.spec.containers[?(@.name==\"$C\")].image}"; }
{
  echo "### $($UNDO && echo Rollback || echo Rollout) of $APP$($DRY_RUN && echo ' (dry run)')"; echo
  echo "| Deployment | Now | Then |"; echo "|---|---|---|"
  for t in "${ALL[@]}"; do echo "| \`$t\` | \`$(image_of "$t" | sed 's#.*/##')\` | $($UNDO && echo 'previous ReplicaSet' || echo "\`${IMAGE##*/}\`") |"; done
} | tee -a "$SUMMARY"

# The release ConfigMap's image for this app (store apps; --stores=all only), and what the hotfix replaced.
CM_KEY=$APP
cm_get() { kubectl -n jeffi get configmap release -o "jsonpath={.data.$CM_KEY}"; }
cm_set() { kubectl -n jeffi patch configmap release --type merge -p "{\"data\":{\"$CM_KEY\":\"$1\"}}" >/dev/null; }
CM_PREV_ANN=jeffi.io/hotfix-previous-$CM_KEY

undo_one() {
  echo "   undoing $1" >&2
  kubectl -n "${1%%/*}" rollout undo "deploy/${1#*/}" || echo "   rollout undo $1 failed: undo it by hand" >&2
}
wait_one() {
  [ "$(kubectl -n "${1%%/*}" get deploy "${1#*/}" -o jsonpath='{.spec.replicas}')" != 0 ] || { echo "   $1 is scaled to 0: not waited on"; return 0; }
  kubectl -n "${1%%/*}" rollout status "deploy/${1#*/}" --timeout=600s
}

if $UNDO; then
  say "Rolling $APP back"
  if $DRY_RUN; then
    for t in "${ALL[@]}"; do echo "   $t would go back to:"; kubectl -n "${t%%/*}" rollout history "deploy/${t#*/}" | tail -3; done
    exit 0
  fi
  bad=0
  for t in "${ALL[@]}"; do kubectl -n "${t%%/*}" rollout undo "deploy/${t#*/}" && wait_one "$t" || bad=1; done
  if [ "$STORES" = all ]; then
    prev=$(kubectl -n jeffi get configmap release -o "jsonpath={.metadata.annotations.jeffi\.io/hotfix-previous-$CM_KEY}")
    if [ -n "$prev" ]; then cm_set "$prev"; kubectl -n jeffi annotate configmap release "$CM_PREV_ANN-" >/dev/null; echo "   release ConfigMap: $CM_KEY back to ${prev##*/}"; fi
  fi
  exit $bad
fi

carried() { # each target's live image is in the tag's history
  local t live want bad=0
  want=$(git -C "$REPO" rev-parse -q --verify "${TAG#local-}^{commit}") || { echo "${TAG#local-} is not a commit here: fetch production's history" >&2; return 1; }
  for t in "${ALL[@]}"; do
    live=$(image_of "$t" | sed 's#.*:##')
    [ "$live" != "$TAG" ] || continue
    if git -C "$REPO" merge-base --is-ancestor "${live#local-}" "$want" 2>/dev/null; then continue; fi
    echo "${GITHUB_ACTIONS:+::error::}$t runs $live, which ${TAG#local-} does not carry: rolling it would undo that change. Sync production to the release first (infra/docs/HOTFIX.md, Drift)." >&2
    bad=1
  done
  return $bad
}
$FORCE || carried || exit 1

if $DRY_RUN; then
  for t in "${ALL[@]}"; do
    kubectl -n "${t%%/*}" set image "deploy/${t#*/}" "$C=$IMAGE" --dry-run=server >/dev/null && echo "   $t: the API server accepts $C=${IMAGE##*/}"
  done
  [ "$STORES" != all ] || echo "   would point the release ConfigMap's $CM_KEY at ${IMAGE##*/} (now $(cm_get | sed 's#.*/##'))"
  exit 0
fi

roll() {
  kubectl -n "${1%%/*}" annotate "deploy/${1#*/}" --overwrite "jeffi.io/hotfix=$TAG" \
    "kubernetes.io/change-cause=hotfix ${IMAGE##*/}${HOTFIX_REF:+ ($HOTFIX_REF)}" >/dev/null
  kubectl -n "${1%%/*}" set image "deploy/${1#*/}" "$C=$IMAGE"
}
smoke() { # flagship|tenants; smoke.sh has no voice check, so its rollout is its test
  [ "$APP" != voice ] || return 0
  local only=''; [ "$1" = flagship ] || [ "$STORES" = all ] || only=$STORES
  SMOKE_SLUGS=$only SMOKE_CRONS=warn bash "$REPO/infra/deploy/k8s/bootstrap/smoke.sh" "${TAG#local-}" "$APP" "$1"
}

if [ -n "$FLAG_TARGET" ]; then
  say "Flagship: $FLAG_TARGET at ${IMAGE##*/}"
  roll "$FLAG_TARGET"
  if ! wait_one "$FLAG_TARGET" || ! smoke flagship; then undo_one "$FLAG_TARGET"; wait_one "$FLAG_TARGET" || true; exit 1; fi
  echo "live=true" >> "$OUT"
fi

if [ ${#STORE_TARGETS[@]} -gt 0 ]; then
  say "Stores: ${#STORE_TARGETS[@]} at ${IMAGE##*/}"
  prev=''
  if [ "$STORES" = all ]; then
    prev=$(cm_get)
    kubectl -n jeffi annotate configmap release --overwrite "$CM_PREV_ANN=$prev" >/dev/null
    cm_set "$IMAGE"
  fi
  done_targets=()
  for t in "${STORE_TARGETS[@]}"; do
    roll "$t"; done_targets+=("$t")
    wait_one "$t" || { bad_store=$t; break; }
  done
  if [ -z "${bad_store:-}" ] && smoke tenants; then
    echo "live=true" >> "$OUT"
  else
    echo "${bad_store:+$bad_store did not roll out; }undoing this run's stores" >&2
    for t in "${done_targets[@]}"; do undo_one "$t"; done
    [ -z "$prev" ] || { cm_set "$prev"; kubectl -n jeffi annotate configmap release "$CM_PREV_ANN-" >/dev/null; }
    exit 1
  fi
fi
say "Done: $APP at ${IMAGE##*/} on ${#ALL[@]} Deployment(s)"
