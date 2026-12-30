#!/bin/bash
# Start a hotfix (infra/docs/HOTFIX.md): hotfix/<app>/<slug> from the production branch (what is live), with HOTFIX.yml
# written and committed, and any fix commits already made elsewhere cherry-picked onto it. Warns when the app's live
# image was built from code other than production's (a release that stopped partway).
# Usage: bash infra/deploy/k8s/hotfix/start.sh <app> <slug> [--pick <commit>]... [--stores none|all|a,b] [--no-flagship]
#          [--cluster azure|aws] [--db none|flagship|tenants|both] [--reason "<why>"] [--worktree <dir>]
# e.g.   bash infra/deploy/k8s/hotfix/start.sh controller ecom-apps-grid --pick 57f09a030 --reason "ecom home page crashes"
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
source infra/deploy/k8s/hotfix/lib.sh
APP=${1:-}; SLUG=${2:-}
[ -n "$APP" ] && [ -n "$SLUG" ] || { sed -n '3,7p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
shift 2
PICKS=() STORES=none FLAGSHIP=true CLUSTER=${FLAGSHIP_CLOUD:-azure} DB=none REASON='' WORKTREE=''
while [ $# -gt 0 ]; do
  case $1 in
    --pick) PICKS+=("$2"); shift ;;
    --stores) STORES=$2; shift ;;
    --no-flagship) FLAGSHIP=false ;;
    --cluster) CLUSTER=$2; shift ;;
    --db) DB=$2; shift ;;
    --reason) REASON=$2; shift ;;
    --worktree) WORKTREE=$2; shift ;;
    *) echo "unknown argument $1" >&2; exit 2 ;;
  esac
  shift
done
BRANCH=hotfix/$APP/$SLUG
[ "$(hf_branch_app "$BRANCH" || true)" = "$APP" ] || { echo "$BRANCH: hotfix/<app>/<slug>, app one of: $HOTFIX_APPS; slug 3-49 of a-z 0-9 -" >&2; exit 2; }
HF_APP=$APP HF_CLUSTER=$CLUSTER HF_FLAGSHIP=$FLAGSHIP HF_STORES=$STORES HF_DB=$DB HF_REASON=${REASON:-TODO} HF_UNKNOWN=''
hf_check "$APP" || exit 2
[ -n "$REASON" ] || echo "No --reason: HOTFIX.yml says reason: TODO; say what broke before you open the PR." >&2

git fetch -q origin production main
git rev-parse -q --verify origin/production >/dev/null || {
  echo "There is no production branch yet: infra/docs/HOTFIX.md, One-time setup, creates it." >&2; exit 1; }

# Where the app's live image came from: its health check's commit (the Next apps), else the cluster's image tag.
live=''
case $APP in
  storefront) live=$(curl -fsS --max-time 10 https://jeffistores.in/api/health 2>/dev/null | sed -nE 's/.*"commit":"([0-9a-f]+)".*/\1/p' || true) ;;
esac
if [ -z "$live" ] && command -v kubectl >/dev/null; then
  kc=${KUBECONFIG:-$HOME/.kube/jeffi-azure.yaml}
  img=$(kubectl --kubeconfig "$kc" --request-timeout=10s -n jeffi get deploy "$(hf_deploy "$APP")" \
    -o "jsonpath={.spec.template.spec.containers[?(@.name==\"$(hf_container "$APP")\")].image}" 2>/dev/null || true)
  live=${img##*:local-}; [ "$live" != "$img" ] || live=''
fi
if [ -z "$live" ]; then
  echo "Could not read what $APP runs live (no health commit, no cluster access): compare it with production by hand."
elif ! git cat-file -e "$live^{commit}" 2>/dev/null; then
  echo "WARNING: $APP runs local-$live, a commit this clone lacks (a hotfix from another branch?). Check before going on." >&2
else
  changed=$(git diff --stat "$live" origin/production -- "${HOTFIX_LIVE_PATHS[@]}" | tail -1)
  if [ -n "$changed" ]; then
    echo "WARNING: $APP runs local-$live, and production differs from it in what goes into images ($changed)." >&2
    echo "         The hotfix ships those differences too. See them: git diff --stat $live origin/production" >&2
  else
    echo "$APP runs local-$live, which matches production."
  fi
fi

if [ -n "$WORKTREE" ]; then
  git worktree add -q -b "$BRANCH" "$WORKTREE" origin/production
  cd "$WORKTREE"
else
  git diff --quiet HEAD -- || { echo "The working tree has changes: commit or move them, or use --worktree <dir>." >&2; exit 1; }
  git switch -q -c "$BRANCH" origin/production
fi
for c in ${PICKS[@]+"${PICKS[@]}"}; do git cherry-pick -x "$c"; done
hf_write "$APP" "$CLUSTER" "$FLAGSHIP" "$STORES" "$DB" "${REASON:-TODO}" > "$HOTFIX_FILE"
git add "$HOTFIX_FILE"
subject="chore(hotfix): target $APP"; [ "$STORES" = none ] || subject="$subject and stores $STORES"
git commit -q -m "$subject" -m "$HOTFIX_FILE for $BRANCH (infra/docs/HOTFIX.md)."
cat <<EOF

On $BRANCH$( [ -n "$WORKTREE" ] && echo " in $WORKTREE"), from production $(git rev-parse --short origin/production).
Next:
  1. Make the fix and commit it (type(scope): subject; one app only).
  2. bash infra/deploy/k8s/hotfix/checks.sh --pr     runs the local checks, pushes, opens the PR into production
  3. Tick "I tried the fix locally" in the PR, get it reviewed, squash-merge it.
  4. Approve the production environment on the Hotfix run; the back-merge PR to main opens after the deploy.
EOF
