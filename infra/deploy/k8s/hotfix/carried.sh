#!/bin/bash
# Does <target> carry every hotfix on production (infra/docs/HOTFIX.md, Drift)? ci.yml runs it after a release's approval,
# so a release cannot undo a live hotfix that never reached main; backmerge.sh and sync-production.sh use --list.
# The hotfixes are production's first-parent commits back to the last one <target> contains or the last sync. One is
# carried when a <target> commit names it in a `Hotfix-Of: <sha>` trailer (a back-merge PR), when <target>'s tree
# already has its change (its patch applies in reverse), or when it changes nothing that goes into an image. A hotfix
# reverted on production before <target> got it nets out with its revert: neither is needed.
# Usage: carried.sh [--list] <target> [<production>]   (default origin/production; none: nothing to check)
# Exit 1 with the hotfixes <target> lacks; --list prints their SHAs, oldest first, and exits 0.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
source infra/deploy/k8s/hotfix/lib.sh
LIST=false
[ "${1:-}" != --list ] || { LIST=true; shift; }
TARGET=$(git rev-parse --verify "${1:?target}^{commit}")
PROD_REF=${2:-origin/production}
PROD=$(git rev-parse -q --verify "$PROD_REF^{commit}") || { $LIST || echo "No $PROD_REF: no hotfixes to carry."; exit 0; }

# Nothing a hotfix could make live differs: carried, whatever the history says.
if [ -z "$(git diff --name-only "$PROD" "$TARGET" -- "${HOTFIX_LIVE_PATHS[@]}")" ]; then
  $LIST || echo "$PROD_REF's live paths match ${1}'s: nothing to carry."
  exit 0
fi

pending=()
for c in $(git rev-list --first-parent "$PROD"); do
  git merge-base --is-ancestor "$c" "$TARGET" && break
  [[ $(git log -1 --format=%s "$c") != "$HOTFIX_SYNC_SUBJECT"* ]] || break
  pending=("$c" ${pending[@]+"${pending[@]}"})
done
[ ${#pending[@]} -gt 0 ] || { $LIST || echo "No hotfix on $PROD_REF since ${1} or the last sync."; exit 0; }

BASE=$(git merge-base "$PROD" "$TARGET" || true)
named=$(git log --format=%B ${BASE:+"$BASE.."}"$TARGET" | sed -nE 's/^Hotfix-Of:[[:space:]]*([0-9a-f]{12,40}).*/\1/p')
reverts='' # "<reverted> <revert>" lines, both on production since <target>
for r in "${pending[@]}"; do
  for c in $(git log -1 --format=%B "$r" | sed -nE 's/.*This reverts commit ([0-9a-f]{40}).*/\1/p'); do
    [[ " ${pending[*]} " == *" $c "* ]] && reverts="$reverts$c $r"$'\n'
  done
done
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
idx=$tmp/index
GIT_INDEX_FILE=$idx git read-tree "$TARGET"
on_target() { # named by a trailer, nothing live, or its change already in <target>'s tree
  local patch
  grep -q "^${1:0:12}" <<<"$named" && return 0
  patch=$(git diff --binary "$1^" "$1" -- "${HOTFIX_LIVE_PATHS[@]}")
  [ -n "$patch" ] || return 0
  GIT_INDEX_FILE=$idx git apply --cached --check -R <<<"$patch" 2>/dev/null
}

missing=() netted=''
for c in "${pending[@]}"; do
  [[ " $netted " != *" $c "* ]] || continue
  on_target "$c" && continue
  r=$(sed -nE "s/^$c ([0-9a-f]{40})$/\1/p" <<<"$reverts" | head -1)
  if [ -n "$r" ]; then netted="$netted $r"; continue; fi
  missing+=("$c")
done

if $LIST; then [ ${#missing[@]} -eq 0 ] || printf '%s\n' "${missing[@]}"; exit 0; fi
if [ ${#missing[@]} -eq 0 ]; then echo "${1} carries every hotfix on $PROD_REF (${#pending[@]} checked)."; exit 0; fi
{
  echo "${GITHUB_ACTIONS:+::error::}${1} lacks ${#missing[@]} hotfix(es) that are live from $PROD_REF; releasing it would undo them:"
  for c in "${missing[@]}"; do echo "  $(git log -1 --format='%h %s' "$c")"; done
  echo "Merge their back-merge PRs (label hotfix-backmerge) into main first, or carry each by hand with a commit whose"
  echo "message has 'Hotfix-Of: <full sha>' (infra/docs/HOTFIX.md, Drift)."
} >&2
[ -z "${GITHUB_STEP_SUMMARY:-}" ] || {
  echo "## Hotfixes not on this release"; echo
  for c in "${missing[@]}"; do echo "- \`$(git log -1 --format='%h' "$c")\` $(git log -1 --format='%s' "$c")"; done
} >> "$GITHUB_STEP_SUMMARY"
exit 1
