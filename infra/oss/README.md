# Jeffi ERP: the open-source mirror

Jeffi_Stores stays the source of truth. Each service is exported to its own public repo in the
[Jeffi-ERP](https://github.com/Jeffi-ERP) org, where people contribute. A merged contribution comes back here as a
pull request on `main` only after a maintainer approves it.

```
Jeffi_Stores main ──push──▶ OSS export (this repo) ──▶ Jeffi-ERP/<repo> main     (commit with "Upstream-Commit:")
                                                         ▲
contributor fork ──PR──▶ Jeffi-ERP/<repo> ──ok-to-test──▶ PR checks + Guard ──maintainer merges──┐
                                                                                                 ▼
Jeffi_Stores ◀──PR into main (OSS-Source:)── approval (promote env) ◀── build ◀── pre-build ◀── Merge pipeline
```

## Files

| Path | What it is |
|---|---|
| `infra/oss/repos.json` | Repo map: which Jeffi_Stores paths go to which org repo, what's left out, each repo's checks, the app IDs |
| `infra/oss/export.mjs` | The export. `--init` made each repo's first commit; without it, applies what changed since the last export |
| `infra/oss/templates/repo/` | Rendered into every org repo: the three workflows, CODEOWNERS, README (`.github/`) |
| `infra/oss/templates/workspace/` | The workspace repo's `CLAUDE.md` |
| `infra/oss/templates/org/` | The org's `.github` repo: profile, CONTRIBUTING, CODE_OF_CONDUCT, SECURITY, SUPPORT, GOVERNANCE, templates, logo |
| `infra/oss/workspace/` | `assemble.mjs`, `checks.mjs`, `promote.mjs`, copied into `Jeffi-ERP/workspace/oss/` |
| `infra/oss/configure.mjs` | Applies repo settings, labels, rulesets, environments, the team and the org profile (`gh` login) |
| `infra/oss/create-apps.mjs` | Creates either GitHub App from a manifest and stores its ID and key (you run it) |
| `oss/setup-secrets.sh` | Stores the ID and key of an app made by hand (you run it) |
| `infra/oss/secret-scan-allow.txt` | Reviewed trufflehog false positives |
| `.github/workflows/oss-export.yml` | Runs the export on every push to `main` |

Written into the org repos on every export (managed, like `.github/` and `LICENSE`):

- `infra/docs/CODE_STYLE.md`, from this repo, in every repo. PR checks run `infra/scripts/check-conventions.mjs --repo <name>`.
- `graphify-out/graph.json` in each service repo: that service's code map from branch `code-maps` (built by
  `.github/workflows/code-map.yml` after every push to `main`), cut again to name only files some repo publishes. The
  export runs alongside that build, so a map can lag the code by one push; a map change alone is enough for an export
  commit. When the maps can't be read, each repo keeps the map it has.

A service folder's `CLAUDE.md` is exported with its code. An export compares what the repo got last time, by the
`repos.json` of that commit, with what it gets now: a folder may move here, and a file taken off an `include` list leaves
the org repo with the next export. `retired` names files that came off a list before that was so.

Never exported: `infra/deploy/` (except `infra/deploy/load-secrets.mjs`, which `npm run dev` needs), this repo's `.github/`,
`infra/docs/` (but `CODE_STYLE.md`), the old common `graphify-out/`, `.claude/`, the root `CLAUDE.md`, `infra/oss/` itself, the docker-compose files, root scripts other than the
build, test and local setup ones, `infra/deploy/ai-platform/` (Razer box and Tailscale addresses),
`mobile-service/client/google-services.json` (Firebase key), and three store-core tests that hold real-looking
personal data (`razorpay-route-payload`, `shipping/courier-consignee`, `showcase-complete`).

## How it stays safe

- **No CI until a maintainer looks.** PR checks run only on the `ok-to-test` label (only triage+ users can add
  labels). A new push drops the label. Fork PRs run with a read-only token and no secrets, and the repos also
  require approval before any outside contributor's workflow runs.
- **Workflows can't be changed by a PR.** "Guard" runs from `main`'s copy of `pr-gate.yml`
  (`pull_request_target`, no checkout of PR code) and fails if a PR touches `.github/`, `LICENSE`,
  `graphify-out/`, `infra/docs/CODE_STYLE.md` or (in workspace) `oss/` and `CLAUDE.md`. Both "PR checks" and "Guard" are required, and both exist only on `ok-to-test` runs, so a
  skipped job can't satisfy them.
- **Only you and the maintainers team merge.** Ruleset "Merge gate" restricts updates to `main` to those two
  (through a PR) and the export app. Ruleset "Required checks" needs a PR, the two checks and squash merges, with
  no bypass except the export app.
- **The Jeffi_Stores token appears only after approval.** It's a secret of the `promote` environment (required
  reviewers: you and maintainers; `main` only), used by the last job of the merge pipeline.
- **Promotions don't overwrite each other.** While a promotion from an org repo is open, the next one from that
  repo joins it as one more commit. Every push to an `oss/` branch is leased (`--force-with-lease`), so two
  promotions at the same moment can't drop a commit: the later of two new PRs closes itself and joins the earlier.
- **No loops.** Export commits carry `Upstream-Commit:` and the merge pipeline skips them. Promotions carry
  `OSS-Source:`, and when a promoted change comes back the export finds it already there and records a no-op.
- **No lost contributions.** Exports apply 3-way on top of the org repo. If upstream changes the same lines as a
  merged-but-unpromoted contribution, that repo's export stops and opens a `sync-conflict` issue.
- **Secret scan on every export.** trufflehog scans every file that changes; any finding not in
  `secret-scan-allow.txt` stops that repo's export.

## Steps only you can do

1. **Give the gh CLI org admin rights**: `gh auth refresh -h github.com -s admin:org`. Then run
   `node infra/oss/configure.mjs team` (creates `maintainers`, Maintain on every repo) and `node infra/oss/configure.mjs org`
   (org name, description and site; members can't create repos, teams or pages). Done on 2026-11-19.
2. **Org avatar**: upload `assets/jeffi-erp-logo.png` from the `Jeffi-ERP/.github` repo at
   https://github.com/organizations/Jeffi-ERP/settings/profile.
3. **Create the two GitHub Apps**, in your own terminal (each opens GitHub's "Create GitHub App" page filled in;
   click **Create GitHub App**, then **Install** on the page it moves to):
   ```bash
   node infra/oss/create-apps.mjs export    # org-owned; install on Jeffi-ERP, "All repositories"
   node infra/oss/create-apps.mjs promote   # yours; install on your account, "Only select repositories" → Jeffi_Stores
   ```
   Each stores its app's ID and private key in the right environments (oss-export on Jeffi_Stores, promote on every
   org repo) and records the ID in `infra/oss/repos.json`. The key never touches disk. To create an app by hand instead,
   give it the permissions in `infra/oss/create-apps.mjs`, download its key, and run
   `bash oss/setup-secrets.sh export|promote <App ID> <key.pem>`.
4. Optional, in org Settings → Member privileges: turn off **Repository deletion and transfer** and **Repository
   visibility change** for members (the API can't set these; members only have Maintain, which can do neither).
5. After step 3, run `node infra/oss/configure.mjs protect` (adds the export app to the rulesets' bypass list).
6. **Merge the Jeffi_Stores change that adds `infra/oss/` and this workflow.** Until it's on `main`, nothing exports
   automatically. After it's merged, check the first **OSS export** run in Actions.
7. Recommended: org Settings → Authentication security → **Require two-factor authentication**, and have a lawyer
   read the contributor licence grant in `CONTRIBUTING.md` (AGPL-3.0-only plus the right to relicense).

## Day to day

- **A PR arrives**: read the diff, then add `ok-to-test`. After a new push, look again and re-add it.
- **Merge**: squash-merge once "PR checks" and "Guard" pass. The merge pipeline runs pre-build and build, then
  waits. Approve it at the run's **Review deployments** (environment `promote`).
- **Promotion**: a PR opens on Jeffi_Stores `main` (branch `infra/oss/<repo>/pr-<n>`, conventional title, `OSS-Source:`).
  Merging it releases to production after the `production` approval, like any PR into `main`. Afterwards merge
  `main` back into `feat/feature-release`.
- **A later contribution while that PR is open** joins it: one more commit with its own author, the title and
  description rewritten to list every contribution (the title takes the strongest type, so the release bump stays
  right), approvals dismissed, the review asked again, and the checks run on the new commit. A contribution from
  another org repo gets its own PR; one change that spans two repos arrives as two PRs, so merge them together.
- **Promotion conflicts**: a contribution that doesn't apply on the open PR's branch (say a maintainer changed the
  same lines there) stays out of it. The org repo gets a `promotion-failed` issue with the files, the open PR a
  comment. Apply it by hand on that branch, or merge or close the PR and re-run the job's promote step: it then
  opens a new PR. If the open PR is merged or closed while a promotion runs, the promotion opens a new one.
- **Export conflicts**: a `sync-conflict` issue in the org repo lists the files. Promote or resolve the pending
  change, then Actions → **OSS export** → Run workflow.
- **A blocked export**: the run's summary names the detector and file. Remove the secret in Jeffi_Stores (and
  rotate it), or add a reviewed line to `infra/oss/secret-scan-allow.txt`.
- **Changing the mirror**: edit `infra/oss/repos.json` (paths, exclusions, checks) or `infra/oss/templates/`; the next export
  applies it. Run `node infra/oss/export.mjs --dry-run --upstream origin/main` (with `GH_TOKEN` set) to preview.
- **What follows this repo by itself**: on every export, each repo's managed files (the workflows, CODEOWNERS and
  README in `.github/`, `LICENSE`, `infra/docs/CODE_STYLE.md`, the code map, and the workspace's `oss/` and `CLAUDE.md`)
  and the org's `.github` repo (CONTRIBUTING, the pull request and issue templates). Change them here, never there.
  What doesn't: repo settings, labels, rulesets, environments and the team (`node infra/oss/configure.mjs repos|protect|team`
  after you change `repos.json` or `configure.mjs`), and the list of repos.
- **A new service**: add it to `repos.json` (path, checks, topics) and to the table in `templates/org/profile/README.md`
  on a branch. From there, once the service is on `main`, run `node infra/oss/configure.mjs create|repos|team --only <name>`,
  `node infra/oss/export.mjs --init --upstream origin/main --only <name>` and last `… protect --only <name>` (from then on
  only the export app can push). Then merge the branch: an entry on `main` before its repo is filled fails every export.
  The promote app's key goes into the new repo's `promote` environment before its first contribution is merged.
- **Adding a maintainer**: add them to the `maintainers` team (Maintain on every repo, merge rights through the
  ruleset, approver of promotions).
