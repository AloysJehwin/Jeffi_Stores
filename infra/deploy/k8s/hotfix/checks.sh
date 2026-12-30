#!/bin/bash
# The local checks a hotfix PR attests (infra/docs/HOTFIX.md): what ci.yml runs for the app, short of the Next build and
# browser specs, on the committed tree; then the PR's "Local checks" section, which the Gate requires.
# Usage: bash infra/deploy/k8s/hotfix/checks.sh [<app>] [--list] [--sanity] [--pr]
#   <app> default: the branch's. --list: print the commands only. --sanity: lint and type check (CI's Sanity job).
#   --pr: once they pass, push and open the PR into production, or update its Local checks section.
# Needs the root npm ci (ai-platform's for ai-gateway, voice-service's requirements for voice) and the local
# jeffi_test database for test:db (infra/docs/LOCAL_DEVELOPMENT.md).
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
source infra/deploy/k8s/hotfix/lib.sh
APP='' LIST=false SANITY=false PR=false
for a in "$@"; do case $a in
  --list) LIST=true ;; --sanity) SANITY=true ;; --pr) PR=true ;;
  -*) echo "unknown flag $a" >&2; exit 2 ;; *) APP=$a ;;
esac; done
BRANCH=$(git rev-parse --abbrev-ref HEAD)
[ -n "$APP" ] || APP=$(hf_branch_app "$BRANCH") || { echo "Not on a hotfix/<app>/<slug> branch: name the app." >&2; exit 2; }
hf_is_app "$APP" || { echo "Unknown app $APP: $HOTFIX_APPS" >&2; exit 2; }
BASE=${HOTFIX_BASE:-origin/production}
core=''; git rev-parse -q --verify "$BASE" >/dev/null && core=$(hf_core "$BASE")

CMDS=()
while IFS= read -r c; do CMDS+=("$c"); done < <(if $SANITY; then hf_sanity "$APP"; [ -z "$core" ] || echo "npx tsc --noEmit -p infra/shared/store-core/tsconfig.typecheck.json"
  else hf_commands "$APP" "$core"; fi)
if $LIST; then printf '%s\n' "${CMDS[@]}"; exit 0; fi
$SANITY || git diff --quiet HEAD -- || { echo "Commit first: the checks attest a commit, and the tree has changes." >&2; exit 1; }

for c in "${CMDS[@]}"; do
  printf '\n== %s\n' "$c"
  bash -c "$c" || { echo "FAILED: $c" >&2; exit 1; }
done
$SANITY && exit 0

SHA=$(git rev-parse HEAD)
section() {
  echo "## Local checks (required)"
  echo
  echo "\`bash infra/deploy/k8s/hotfix/checks.sh $APP\` passed on a clean tree:"
  echo
  for c in "${CMDS[@]}"; do echo "- [x] \`$c\`"; done
  echo "- [ ] I tried the fix locally (the page or route it changes) and it works"
  echo
  echo "Tested at: $SHA"
  echo
}
printf '\nAll passed. The PR'"'"'s Local checks section:\n\n'
section
$PR || exit 0

# The Local checks section of the body on stdin replaced by this run's (appended when it has none).
replace() {
  SEC=$(section) awk '
    /^## Local checks/ { print ENVIRON["SEC"]; skip = 1; done = 1; next }
    skip && /^## / { skip = 0 }
    !skip { print }
    END { if (!done) print "\n" ENVIRON["SEC"] }'
}
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
git push -q -u origin "$BRANCH"
pr=$(gh pr list --head "$BRANCH" --base production --state open --json number --jq '.[0].number // empty')
if [ -n "$pr" ]; then
  gh pr view "$pr" --json body --jq .body | replace > "$TMP/body"
  gh pr edit "$pr" --body-file "$TMP/body" >/dev/null
  echo "Updated the Local checks of PR #$pr."
else
  title=$(git log --reverse --format=%s "$BASE..HEAD" | grep -vE '^chore\(hotfix\)' | head -1 || true)
  replace < .github/PULL_REQUEST_TEMPLATE/hotfix.md > "$TMP/body"
  gh pr create --base production --head "$BRANCH" --title "${title:-fix($APP): TODO}" --body-file "$TMP/body"
fi
echo "Now tick \"I tried the fix locally\" in the PR, and fill in what broke."
