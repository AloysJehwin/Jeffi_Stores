#!/bin/bash
# What a run of hotfix.yml rolls (infra/docs/HOTFIX.md), as job outputs and the run summary the approver reads:
#   push      the hotfix just squash-merged into production: its commit's HOTFIX.yml (a revert: the reverted
#             hotfix's target, rolled at the reverted code). A push that is not one such commit (production moved
#             to a release, a tooling change) rolls nothing.
#   dispatch  the inputs: deploy (this ref's image of the app) or rollback (the targets' previous ReplicaSets).
# Env: EVENT, BEFORE (push), GITHUB_REPOSITORY + GH_TOKEN (the PR, best effort), FLAGSHIP_CLOUD; for a dispatch
# ACTION APP FLAGSHIP STORES CLUSTER DB DRY_RUN. Outputs: mode (deploy|rollback|skip) app cluster flagship stores
# db tag images (JSON) dry_run pr.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
source infra/deploy/k8s/hotfix/lib.sh
OUT=${GITHUB_OUTPUT:-/dev/stdout}
SUMMARY=${GITHUB_STEP_SUMMARY:-/dev/stdout}
SHA=$(git rev-parse HEAD)
die() { echo "${GITHUB_ACTIONS:+::error::}$*" >&2; exit 1; }
skip() { echo "Nothing to roll: $*"; echo "mode=skip" >> "$OUT"; printf '## Hotfix\n\nNothing to roll: %s\n' "$*" >> "$SUMMARY"; exit 0; }

PR='' REVERT=''
if [ "$EVENT" = push ]; then
  [[ ${BEFORE:-0} =~ ^0+$ ]] && skip "production was just created"
  ! git merge-base --is-ancestor "$SHA" origin/main 2>/dev/null || skip "production moved to a main commit"
  subject=$(git log -1 --format=%s "$SHA")
  [[ $subject != "$HOTFIX_SYNC_SUBJECT"* ]] || skip "production synced to a release"
  n=$(git rev-list --count "$BEFORE..$SHA")
  [ "$n" = 1 ] || die "$n commits in one push: production takes one squash-merged hotfix PR at a time"
  [ "$(git rev-list --parents -n 1 "$SHA" | wc -w | tr -d ' ')" = 2 ] || die "a merge commit: squash-merge hotfix PRs into production"
  SRC=$SHA
  re='This reverts commit ([0-9a-f]{40})'
  if [[ $(git log -1 --format=%B "$SHA") =~ $re ]]; then
    SRC=${BASH_REMATCH[1]}; REVERT=$SRC
  elif [ -z "$(git diff --name-only "$SHA^" "$SHA" -- "$HOTFIX_FILE")" ]; then
    skip "$HOTFIX_FILE unchanged, so not a hotfix merge"
  fi
  git cat-file -e "$SRC:$HOTFIX_FILE" 2>/dev/null || die "$SRC has no $HOTFIX_FILE"
  hf_read < <(git show "$SRC:$HOTFIX_FILE")
  [ -n "$(git diff --name-only "$SHA^" "$SHA" -- "${HOTFIX_LIVE_PATHS[@]}")" ] || skip "the commit changes nothing that goes into an image"
  read -r PR HEAD_REF < <(gh api "repos/$GITHUB_REPOSITORY/commits/$SHA/pulls" --jq '.[0] | "\(.number) \(.head.ref)"' 2>/dev/null || echo '')
  [ "${PR:-null}" != null ] || PR='' HEAD_REF=''
  want=''; [ -z "${HEAD_REF:-}" ] || want=$(hf_branch_app "$HEAD_REF" || true)
  hf_check "$want" || exit 1
  MODE=deploy DRY=false
else
  HF_APP=$APP HF_CLUSTER=$CLUSTER HF_FLAGSHIP=$FLAGSHIP HF_STORES=$STORES HF_DB=$DB HF_REASON="by hand: $ACTION" HF_UNKNOWN=''
  hf_check || exit 1
  MODE=$ACTION DRY=$DRY_RUN
  [ "$MODE" != rollback ] || [ "$HF_DB" = none ] || die "a rollback undoes no database change: db must be none"
fi

TAG=$(bash infra/deploy/k8s/bootstrap/image-tag.sh)
IMAGES='[]'
if [ "$MODE" = deploy ]; then
  IMAGES="[\"$HF_APP\"]"
  # The tenant databases' fan-out Job runs the controller image at this tag (40-tenant-fanout.sh).
  case $HF_DB in tenants|both) [ "$HF_APP" = controller ] || IMAGES="[\"$HF_APP\",\"controller\"]" ;; esac
fi
{
  echo "mode=$MODE"; echo "app=$HF_APP"; echo "cluster=$HF_CLUSTER"; echo "flagship=$HF_FLAGSHIP"
  echo "stores=$HF_STORES"; echo "db=$HF_DB"; echo "tag=$TAG"; echo "images=$IMAGES"; echo "dry_run=$DRY"; echo "pr=${PR:-}"
} >> "$OUT"

{
  echo "## Hotfix: $MODE $HF_APP$( [ "$DRY" = true ] && echo ' (dry run)')"; echo
  echo "| | |"; echo "|---|---|"
  [ "$MODE" = rollback ] || echo "| Image | \`$(hf_deploy "$HF_APP"):$TAG\` |"
  echo "| Cluster | $HF_CLUSTER |"
  echo "| Flagship | $([ "$HF_FLAGSHIP" = true ] && echo "\`jeffi/$(hf_deploy "$HF_APP")\`" || echo no) |"
  echo "| Stores | $HF_STORES |"
  echo "| Database | $HF_DB |"
  echo "| Reason | $HF_REASON |"
  [ -z "${PR:-}" ] || echo "| PR | #$PR (\`${HEAD_REF:-}\`) |"
  [ -z "$REVERT" ] || echo "| Reverts | \`${REVERT:0:12}\` |"
  if [ "$EVENT" = push ]; then
    echo; echo "**$(git log -1 --format=%s "$SHA")**"; echo; echo '```'
    git diff --stat "$SHA^" "$SHA" -- "${HOTFIX_LIVE_PATHS[@]}" | tail -15
    echo '```'
  fi
  echo; echo "Approve the \`production\` environment to roll it; nothing else moves."
} >> "$SUMMARY"
