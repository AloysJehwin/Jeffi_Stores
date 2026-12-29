#!/bin/bash
# Moves production, what is live, to a main commit that went live: production-branch.yml runs it once a release's
# run succeeds; by hand it creates production (infra/docs/HOTFIX.md, One-time setup). A fast-forward when production has
# nothing of its own; otherwise, once <commit> carries every hotfix on it (carried.sh), a sync commit with
# <commit>'s tree and both as parents, so production never needs a force-push. Refuses when <commit> lacks a hotfix
# (it went live after the release's check): its back-merge PR lands, the next release goes out, and that one syncs.
# Usage: sync-production.sh [<commit>] [--dry-run]   (default origin/main)
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
source infra/deploy/k8s/hotfix/lib.sh
DRY=false REF=origin/main
for a in "$@"; do case $a in --dry-run) DRY=true ;; -*) echo "unknown flag $a" >&2; exit 2 ;; *) REF=$a ;; esac; done
SUMMARY=${GITHUB_STEP_SUMMARY:-/dev/null}
if [ -n "${GITHUB_ACTIONS:-}" ]; then
  export GIT_AUTHOR_NAME='github-actions[bot]' GIT_AUTHOR_EMAIL='41898282+github-actions[bot]@users.noreply.github.com'
  export GIT_COMMITTER_NAME=$GIT_AUTHOR_NAME GIT_COMMITTER_EMAIL=$GIT_AUTHOR_EMAIL
fi
git fetch -q origin main
git fetch -q origin production 2>/dev/null || true
SHA=$(git rev-parse --verify "$REF^{commit}")
git merge-base --is-ancestor "$SHA" origin/main || { echo "$REF is not on main" >&2; exit 1; }
what=$(git log -1 --format='%h %s' "$SHA")
push() {
  if $DRY; then echo "(dry run) would push $(git log -1 --format='%h %s' "$1") to production"; return; fi
  git push -q origin "$1:refs/heads/production"
}
report() { echo "$*"; printf '## Production\n\n%s\n' "$*" >> "$SUMMARY"; }

if ! git rev-parse -q --verify origin/production >/dev/null; then
  push "$SHA"; report "production created at $what."; exit 0
fi
PROD=$(git rev-parse origin/production)
if git merge-base --is-ancestor "$SHA" "$PROD"; then report "production already has $what."; exit 0; fi
if git merge-base --is-ancestor "$PROD" "$SHA"; then
  push "$SHA"; report "production fast-forwarded to $what."; exit 0
fi

missing=$(bash infra/deploy/k8s/hotfix/carried.sh --list "$SHA" origin/production)
if [ -n "$missing" ]; then
  {
    echo "${GITHUB_ACTIONS:+::error::}$what lacks hotfixes production has, so production stays where it is:"
    for c in $missing; do echo "  $(git log -1 --format='%h %s' "$c")"; done
    echo "Land their back-merge PRs (label hotfix-backmerge); the release after that syncs production. Until then a hotfix"
    echo "for an app that release changed is refused (rollout.sh: the live image is not in its history)."
  } >&2
  exit 1
fi
new=$(git commit-tree "$SHA^{tree}" -p "$PROD" -p "$SHA" -m "$HOTFIX_SYNC_SUBJECT ${SHA:0:8}" \
  -m "production takes main's tree at $what, which went live and carries every hotfix production had (infra/docs/HOTFIX.md).")
push "$new"; report "production synced to $what (${new:0:12})."
