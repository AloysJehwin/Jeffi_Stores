#!/bin/bash
# The Gate of a hotfix PR into production (hotfix.yml; run it before opening one the same way): the branch name, the
# title, HOTFIX.yml, what the diff reaches, and the Local checks attested in the PR body (infra/docs/HOTFIX.md). A revert
# branch (GitHub's Revert button on a hotfix PR) is checked against the hotfix it reverts and needs no attestation.
# Env: HEAD_REF (the PR's branch; default the current one), PR_TITLE, PR_BODY_FILE (without one the attestation is
# not checked), BASE (default origin/production), FLAGSHIP_CLOUD. Writes app= to GITHUB_OUTPUT when it is set.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
source infra/deploy/k8s/hotfix/lib.sh
BASE=${BASE:-origin/production}
HEAD_REF=${HEAD_REF:-$(git rev-parse --abbrev-ref HEAD)}
HEAD_SHA=$(git rev-parse HEAD)
SUMMARY=${GITHUB_STEP_SUMMARY:-/dev/null}
bad=0
fail() { echo "${GITHUB_ACTIONS:+::error::}$*" >&2; bad=1; }
note() { echo "${GITHUB_ACTIONS:+::warning::}$*" >&2; }

APP=$(hf_branch_app "$HEAD_REF") || { fail "branch '$HEAD_REF': hotfix/<app>/<slug>, app one of: $HOTFIX_APPS; slug 3-49 of a-z 0-9 -"; APP=''; }
REVERT=false; [[ $HEAD_REF == revert-* ]] && REVERT=true
if [ -n "${PR_TITLE:-}" ] && ! [[ $PR_TITLE =~ $HOTFIX_TITLE_RE ]] && ! { $REVERT && [[ $PR_TITLE == 'Revert "'* ]]; }; then
  fail "title '$PR_TITLE': type(scope): subject, e.g. fix(ecom): …; it becomes the commit on production and main"
fi
git rev-parse -q --verify "$BASE" >/dev/null || { fail "no $BASE: infra/docs/HOTFIX.md, One-time setup"; exit 1; }
MB=$(git merge-base "$BASE" HEAD)
[ -z "$(git rev-list --merges "$BASE..HEAD")" ] || fail "the branch has merge commits: rebase it onto production instead"
if git rev-parse -q --verify origin/main >/dev/null; then
  for c in $(git rev-list "$BASE..HEAD"); do
    git merge-base --is-ancestor "$c" origin/main || continue
    fail "the branch carries $(git log -1 --format='%h %s' "$c") from main, which is not live: cut it from production (start.sh), and cherry-pick only the fix"
    break
  done
fi

# The target: this branch's HOTFIX.yml, or for a revert the reverted hotfix's.
SRC=HEAD
if $REVERT; then
  re='This reverts commit ([0-9a-f]{40})'
  if [[ $(git log --format=%B "$BASE..HEAD") =~ $re ]] && git merge-base --is-ancestor "${BASH_REMATCH[1]}" "$BASE"; then
    SRC=${BASH_REMATCH[1]}
  else
    fail "a revert branch must revert a hotfix on production (its commit says 'This reverts commit <sha>')"
  fi
elif [ -z "$(git diff --name-only "$MB" HEAD -- "$HOTFIX_FILE")" ]; then
  fail "$HOTFIX_FILE is not changed on this branch: each hotfix sets its own target (start.sh writes it)"
fi
if git cat-file -e "$SRC:$HOTFIX_FILE" 2>/dev/null; then
  hf_read < <(git show "$SRC:$HOTFIX_FILE")
  hf_check "$APP" || bad=1
else
  fail "no $HOTFIX_FILE at $SRC"
fi

FILES=$(git diff --name-only "$MB" HEAD)
LIVE=$(git diff --name-only "$MB" HEAD -- "${HOTFIX_LIVE_PATHS[@]}")
[ -n "$LIVE" ] || fail "nothing here goes into an image: tooling and docs go to main the usual way"
if [ -n "$APP" ] && [ -n "$LIVE" ]; then
  others=$(grep -vE "^$(hf_folder "$APP")/" <<<"$LIVE" | sed -E 's#^(infra/shared/[^/]+|[^/]+)/.*#\1#' | sort -u | tr '\n' ' ' || true)
  [ -z "$others" ] || note "this also changes ${others% }: only $APP is deployed; other apps get it with the next release"
fi
schema=$(grep -E '(^|/)database/' <<<"$FILES" | tr '\n' ' ' || true)
if [ -n "$schema" ] && [ "${HF_DB:-none}" = none ]; then
  fail "database files change (${schema% }) with db: none: set db in $HOTFIX_FILE (release-db.sh runs before the rollout), or leave the schema to a release"
fi
! grep -qE '^(infra/deploy/k8s/hotfix/|\.github/)' <<<"$FILES" || note "this changes the pipeline itself, and the Gate runs the branch's own scripts: review those files"
[ -z "$(grep -E '(^|/)package(-lock)?\.json$' <<<"$FILES" || true)" ] || note "dependencies change: the hotfix pipeline runs no npm audit; run node infra/scripts/audit-gate.mjs locally"

if ! $REVERT && [ -n "${PR_BODY_FILE:-}" ] && [ -n "$APP" ]; then
  sec=$(awk '/^## Local checks/ { on = 1; next } on && /^## / { on = 0 } on' "$PR_BODY_FILE")
  if [ -z "$sec" ]; then
    fail "the PR body has no '## Local checks' section: paste what infra/deploy/k8s/hotfix/checks.sh prints"
  else
    ! grep -qE '^[[:space:]]*[-*] \[ \]' <<<"$sec" || fail "Local checks has unticked boxes: run the checks and try the fix, then tick them"
    while IFS= read -r c; do
      grep -qiF -- "- [x] \`$c\`" <<<"$sec" || fail "Local checks lacks a ticked \`$c\`"
    done < <(hf_commands "$APP" "$(hf_core "$BASE")")
    tested=$(sed -nE 's/^Tested at:[[:space:]]*`?([0-9a-f]{7,40}).*/\1/p' <<<"$sec" | head -1)
    if [ -z "$tested" ] || [[ $HEAD_SHA != "$tested"* ]]; then
      fail "Tested at: '${tested:-missing}' is not this PR's head ${HEAD_SHA:0:12}: run checks.sh on the pushed commit (--pr updates the section)"
    fi
  fi
fi

[ -z "${GITHUB_OUTPUT:-}" ] || echo "app=$APP" >> "$GITHUB_OUTPUT"
{
  echo "## Hotfix gate: $([ $bad = 0 ] && echo passed || echo failed)"; echo
  echo "| | |"; echo "|---|---|"
  echo "| Branch | \`$HEAD_REF\`$($REVERT && echo ' (revert)') |"
  echo "| App | ${HF_APP:-?} |"
  echo "| Cluster | ${HF_CLUSTER:-?} |"
  echo "| Flagship | ${HF_FLAGSHIP:-?} ($(hf_deploy "${HF_APP:-app}")) |"
  echo "| Stores | ${HF_STORES:-?} |"
  echo "| Database | ${HF_DB:-?} |"
  echo "| Reason | ${HF_REASON:-?} |"
  echo; echo "Files: $(wc -l <<<"$FILES" | tr -d ' '), of which into an image: $(grep -c . <<<"$LIVE" || true)"
} >> "$SUMMARY"
exit $bad
