<!-- A hotfix into production (infra/docs/HOTFIX.md). Title: type(scope): subject, e.g. fix(ecom): … -->

## What broke

<!-- What users saw, since when, and where (flagship host, which stores). -->

## The fix

<!-- What changed and why it is the smallest safe change. Name the commit it was cherry-picked from, if any. -->

## Target

<!-- HOTFIX.yml decides it; restate it so the approver reads it here: app, flagship, stores, db. -->

## Local checks (required)

<!-- Replaced by `bash infra/deploy/k8s/hotfix/checks.sh --pr`, or paste what `checks.sh` prints. The Gate fails without every
command ticked, with any box unticked, or when "Tested at:" is not this PR's head commit. -->

## Rollback

<!-- If it misbehaves once live: GitHub's Revert button on this PR (a revert PR rolls the same target back to the code
before it), or the Hotfix workflow's dispatch with action rollback (each target's previous ReplicaSet). Say anything
else to undo, such as data it wrote. -->
