#!/bin/bash
# A PR into main for each live hotfix main lacks (carried.sh --list), oldest first; hotfix.yml runs it after a deploy
# (infra/docs/HOTFIX.md, Back-merge). Each is the hotfix cherry-picked onto main without HOTFIX.yml, with the trailers the
# drift check reads (Hotfix-Of, Hotfix-PR), on backmerge/<12-char sha>; a hotfix with that branch already is skipped.
# On a conflict the pick goes onto the main commit production last synced from (the PR shows as conflicting), else the
# markers are committed; either way a draft labelled hotfix-conflict. Works in a temporary worktree.
# Env: GH_TOKEN (HOTFIX_BOT_TOKEN: a PR opened with the workflow's own token runs no checks), GITHUB_REPOSITORY.
# Usage: backmerge.sh [--dry-run]
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
source infra/deploy/k8s/hotfix/lib.sh
DRY=false; [ "${1:-}" != --dry-run ] || DRY=true
SUMMARY=${GITHUB_STEP_SUMMARY:-/dev/null}
REPO_SLUG=${GITHUB_REPOSITORY:-$(gh repo view --json nameWithOwner -q .nameWithOwner)}
if [ -n "${GITHUB_ACTIONS:-}" ]; then
  export GIT_COMMITTER_NAME='github-actions[bot]' GIT_COMMITTER_EMAIL='41898282+github-actions[bot]@users.noreply.github.com'
fi
git fetch -q origin main production

todo=$(bash infra/deploy/k8s/hotfix/carried.sh --list origin/main origin/production)
[ -n "$todo" ] || { echo "main carries every hotfix on production."; echo "Back-merge: main carries every hotfix." >> "$SUMMARY"; exit 0; }

tmp=$(mktemp -d) wt=$tmp/main
git worktree add -q --detach "$wt" origin/main
trap 'git worktree remove --force "$wt" >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
g() { git -C "$wt" "$@"; }
reset_wt() { g cherry-pick --abort >/dev/null 2>&1 || true; g reset -q --hard; g clean -qfd; }
# $c picked onto <base>, staged, HOTFIX.yml dropped; prints the conflicted paths, none when clean.
pick() {
  reset_wt; g checkout -q --detach "$1"
  g cherry-pick --no-commit "$c" >/dev/null 2>&1 || true
  g rm -q -f --ignore-unmatch -- "$HOTFIX_FILE" >/dev/null 2>&1 || true
  g diff --name-only --diff-filter=U
}
title_of() { # the hotfix's subject without its (#N), a GitHub revert as revert: …
  local s; s=$(sed -E 's/ \(#[0-9]+\)$//' <<<"$1")
  if [[ $s =~ ^Revert\ \"(.*)\"$ ]]; then s="revert: $(sed -E 's/ \(#[0-9]+\)$//' <<<"${BASH_REMATCH[1]}")"; fi
  echo "$s"
}

failed=0
{ echo "## Back-merge to main"; echo; } >> "$SUMMARY"
for c in $todo; do
  short=${c:0:12} br=backmerge/${c:0:12}
  subject=$(git log -1 --format=%s "$c")
  if git ls-remote --exit-code --heads origin "$br" >/dev/null 2>&1; then
    echo "$short: $br exists already"; echo "- \`$short\` $subject: \`$br\` exists already" >> "$SUMMARY"; continue
  fi
  pr=$(sed -nE 's/.*\(#([0-9]+)\)$/\1/p' <<<"$subject")
  title=$(title_of "$subject")
  conflict='' base=origin/main
  files=$(pick origin/main)
  if [ -n "$files" ]; then
    sync=$(git merge-base origin/main "$c")
    if [ -z "$(pick "$sync")" ]; then
      conflict=main base=$sync
    else
      files=$(pick origin/main); g add -A; conflict=markers
    fi
  fi
  flist=$(paste -sd, - <<<"$files" | sed 's/,/, /g')
  if g diff --cached --quiet; then
    echo "$short: picks to nothing on $base"; echo "- \`$short\` $subject: nothing to carry on main" >> "$SUMMARY"; continue
  fi
  {
    echo "$title"; echo
    git log -1 --format=%b "$c" | sed -e '/^Hotfix-Of:/d' -e '/^Hotfix-PR:/d'
    echo "(cherry picked from commit $c)"
    [ "$conflict" != markers ] || { echo; echo "Conflict markers left in: $flist"; }
    echo; echo "Hotfix-Of: $c"
    [ -z "$pr" ] || echo "Hotfix-PR: #$pr"
  } > "$tmp/msg"
  g commit -q --no-verify --author="$(git log -1 --format='%an <%ae>' "$c")" -F "$tmp/msg"

  case $conflict in
    '') note="It applies cleanly on main." ;;
    main) note="**It conflicts with main** in: $flist. The branch is the hotfix on \`${base:0:12}\`, the main commit production last synced from: merge main into it and resolve, keeping the hotfix's intent." ;;
    markers) note="**It conflicts with main** in: $flist, and does not apply on the last synced main commit either. The conflict markers are committed: resolve them on this branch." ;;
  esac
  cat > "$tmp/body" <<EOF
Carries hotfix ${pr:+#$pr }(\`$short\`), live from \`production\`, to main, so the next release keeps it (infra/docs/HOTFIX.md, Back-merge).

$note

Squash-merge it with the commit message as it is: the release's drift check (infra/deploy/k8s/hotfix/carried.sh) reads its \`Hotfix-Of: $c\` trailer. If main fixed this another way, close this PR and land a commit with that trailer instead.
EOF
  if $DRY; then
    echo "--- would push $br and open: $title${conflict:+ (draft, conflict: $conflict)}"; cat "$tmp/body"; g show --stat --format='%an%n%B' HEAD | head -40
    echo "- \`$short\` $title: would open${conflict:+ a draft (conflict: $conflict)}" >> "$SUMMARY"
    continue
  fi
  g push -q origin "HEAD:refs/heads/$br"
  url=$(gh pr create --repo "$REPO_SLUG" --base main --head "$br" --title "$title" --body-file "$tmp/body" ${conflict:+--draft} 2>&1) || {
    echo "::error::could not open the PR for $br: $url" >&2
    echo "- \`$short\` $title: **PR not opened** (${url//$'\n'/ }); open it: https://github.com/$REPO_SLUG/compare/main...$br?expand=1" >> "$SUMMARY"
    failed=1; continue
  }
  gh pr edit "$url" --repo "$REPO_SLUG" --add-label hotfix-backmerge ${conflict:+--add-label hotfix-conflict} >/dev/null 2>&1 ||
    echo "::warning::could not label $url (create the labels hotfix-backmerge and hotfix-conflict)" >&2
  echo "$short: $url${conflict:+ (conflict: $conflict)}"
  echo "- \`$short\` $title: $url${conflict:+ — **conflict**, draft}" >> "$SUMMARY"
done
exit $failed
