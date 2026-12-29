# Hotfixes

A hotfix takes one fix live in about 15 minutes, without the main-merge release. The release runs every suite, builds 11 images and rolls every service. A hotfix builds one image and rolls one app's Deployments, after the same `production` approval.

| Piece | What it is |
|---|---|
| `production` branch | What is live. Hotfixes branch from it and merge into it; it moves to each release that goes out. |
| `hotfix/<app>/<slug>` | One fix for one app, PR'd into `production`, squash-merged. |
| `HOTFIX.yml` | At the repo root of a hotfix branch: the app and where it runs. Never reaches main. |
| [`.github/workflows/hotfix.yml`](../../.github/workflows/hotfix.yml) | PR: Gate + Sanity. Merge: Plan → Image → Deploy (approval) → Back-merge. Dispatch: deploy or rollback by hand. |
| [`.github/workflows/production-branch.yml`](../../.github/workflows/production-branch.yml) | After a release succeeds, moves `production` to it. |
| [`infra/deploy/k8s/hotfix/`](../deploy/k8s/hotfix) | The scripts. Each one's header says what it does. |
| [hotfix PR template](../../.github/PULL_REQUEST_TEMPLATE/hotfix.md) | What broke, the fix, target, local checks, rollback. |

Normal work still goes to `feat/feature-release`, then to main. Use a hotfix only when something live is broken and the release can't wait.

## Branches

`hotfix/<app>/<slug>`:

- `<app>` is one of the apps below.
- `<slug>` is 3–49 characters of `a-z 0-9 -`, e.g. `hotfix/controller/ecom-apps-grid`.

The app sits between the slashes, so a script reads it without guessing. A slug never contains `/`.

GitHub's Revert button on a merged hotfix PR makes `revert-<n>-hotfix/<app>/<slug>`. The pipeline accepts it: the revert rolls the same target back to the code before the hotfix.

The PR title is a Conventional Commit, `type(scope): subject`. It becomes the commit on `production` and, through the back-merge, the commit on main.

Two branches belong to the bots:

- `backmerge/<12-char sha>` is a hotfix carried to main.
- `production` itself takes no direct pushes after setup, except the sync bot's.

## The apps

There are 13 deployable things. Eleven are Kubernetes images, and this pipeline targets one of those at a time. The other two ship differently.

| App | Folder | Platform Deployment (namespace `jeffi`) | Per store (namespace `tenant-<slug>`) | Smoke check |
|---|---|---|---|---|
| controller | `controller-service` | `jeffi-stores-controller-service` | — | `ecom.jeffistores.in` |
| storefront | `storefront-service` | `jeffi-stores-storefront-service` | `<slug>-storefront-service` | `/api/health` commit, each store's host |
| admin | `admin-service` | `jeffi-stores-admin-service` | `<slug>-admin-service` | pod health |
| business | `business-service` | `jeffi-stores-business-service` | `<slug>-business-service` | `business.jeffistores.in` |
| messaging | `messaging-service` | `jeffi-stores-messaging-service` | `<slug>-messaging-service` | pod health |
| documents | `document-service` | `jeffi-stores-document-service` | `<slug>-document-service` | pod health |
| public-api | `public-api-service` | `jeffi-stores-public-api-service` | shared | `public.jeffistores.in` |
| mobile | `mobile-service` | `jeffi-stores-mobile-service` | shared | `mobile.jeffistores.in` |
| showcase | `showcase-service` | `jeffi-stores-showcase-service` | serves every `site-<slug>` | `/api/health` commit |
| voice | `voice-service` | `jeffi-stores-voice-service` | — | rollout only |
| ai-gateway | `ai-platform` | `jeffi-stores-ai-gateway-service` (container `gateway`) | — | pod health |
| Android app | `mobile-service/client` | — | — | not here: an EAS update by hand, or the release's Mobile · Android job |
| Razer host services | PaddleOCR, the overlay | — | — | not here: `razer-release.sh` |

Container `app` everywhere except ai-gateway. Images are `708835965056.dkr.ecr.us-east-1.amazonaws.com/<platform Deployment>:local-<sha>`.

## Declaring the target

`HOTFIX.yml`, written by `start.sh` and reviewed in the PR diff:

```yaml
app: controller   # must match the branch's app
cluster: azure    # azure; aws is refused while FLAGSHIP_CLOUD=azure
flagship: true    # the platform's jeffi-stores-<app>-service
stores: none      # none, all, or slugs (a,b); store apps only
db: none          # none | flagship | tenants | both
reason: ecom home page crashes on an app group with no tile
```

Why a committed file and not only the branch name or a label:

- **It is reviewed.** The reviewer sees exactly which Deployments will move, next to the code. The approver sees it again in the run summary.
- **It survives the squash.** The merged commit on `production` still holds it, so the push run reads it from that commit, not from mutable PR metadata.
- **A revert reuses it.** A revert reads the reverted commit's `HOTFIX.yml`.
- **The two sources check each other.** The Gate and Plan fail when the file's app differs from the branch's.

The branch name carries only the app. That keeps one app per branch obvious. The rest (cluster, flagship versus stores, database) is too much to fit in a name.

Each hotfix branch changes `HOTFIX.yml`, and the Gate requires it. A merged commit that leaves it unchanged is not a hotfix, so Plan rolls nothing.

## Stages

1. **Start, locally.**

   ```bash
   bash infra/deploy/k8s/hotfix/start.sh <app> <slug> [--pick <sha>] [--stores a,b] [--no-flagship] [--db …] --reason "…"
   ```

   It branches from `origin/production`, cherry-picks the fix with `-x`, and commits `HOTFIX.yml`. It warns when the app's live image is not what `production` says.
2. **Every test, locally.** `bash infra/deploy/k8s/hotfix/checks.sh --pr` runs what ci.yml runs for that app, short of the Next build and the browser specs. That covers conventions, lint, type check, unit, integration, `test:db`, the route and component ratchets, and store-core's checks when the change reaches it.
   - The script needs a clean tree.
   - It pushes, then opens the PR or updates its **Local checks** section: each command ticked, plus `Tested at: <sha>`.
   - You tick "I tried the fix locally" yourself.
   - `checks.sh --list` prints the commands without running them.
3. **PR checks.**
   - **Gate:**
     - the branch name and title;
     - `HOTFIX.yml` is valid, changed, and names the branch's app;
     - no merge commits and no main commits on the branch;
     - something goes into an image;
     - database files need `db` ≠ none;
     - every listed command is ticked, with no box unticked, and `Tested at` equals the PR head.

     It warns when other apps' code or dependencies change, or the pipeline itself.
   - **Sanity:** the app's lint and type check, the smallest gate that catches a broken build before the image.
4. **Merge (squash) → Plan.** Plan reads the commit's `HOTFIX.yml` and computes the tag `local-<image sha>`, the hotfix commit itself. The run summary shows the target and the diff.
5. **Image.** That app's image only, plus the controller's when `db` reaches tenants, since the fan-out Job runs in it. This is the same `build-push-ecr.sh` the release uses.
6. **Deploy** (`environment: production`, the approval).
   1. It waits while a ci.yml release is rolling (DB, Deploy or Release jobs).
   2. It runs `release-db.sh` only if `db` asks.
   3. It runs `rollout.sh`:
      - `kubectl set image` on the flagship Deployment, then each named store's;
      - `rollout status`, then `smoke.sh` (limited to those stores with `SMOKE_SLUGS`);
      - a target that fails is undone (`rollout undo`) and the run stops.
   4. A flagship storefront hotfix also invalidates CloudFront.

   It never re-applies manifests, routes, config or CronJobs, so nothing but that app's image moves.
7. **Back-merge** (once a target is live). See [Back-merge](#back-merge).

Deploys queue per app. A newer pending deploy for the same app replaces an older one, which is safe because `production` is cumulative.

## Approval and the database

- **Approval.** The approval is the existing `production` environment, the same reviewer as releases. The AWS deploy role and the Azure federated credential trust that environment, so a hotfix gets the release's own identities and nothing new.
- **No schema change by default.** A hotfix changes no schema unless `HOTFIX.yml` says `db: flagship|tenants|both`. Then the Deploy job runs `infra/deploy/k8s/db/release-db.sh` (schema, then migrations) before the rollout, exactly as the release's DB stage does. Nothing else touches a database, and never the live database by hand.
- **The Gate enforces it.** It fails a PR that changes `*/database/` files with `db: none`.

## Rollback

Fastest first:

1. **Dispatch → rollback.** Run the Hotfix workflow on `production` with `action: rollback`, the app, and the same flagship and stores. Each target goes back to its previous ReplicaSet. With `stores: all`, the `release` ConfigMap goes back to its annotated previous image. Use it right after a bad hotfix: once a release has gone out since, "previous" is that release.
2. **Revert PR.** Press GitHub's Revert button on the hotfix PR and merge the `revert-…` PR. Plan rolls the same target at the reverted code. This is the durable fix: `production` and, through the back-merge, main lose the change.
3. **By hand:**

   ```bash
   kubectl --kubeconfig ~/.kube/jeffi-azure.yaml -n <ns> rollout undo deploy/<name>
   ```

   Each Deployment's `kubernetes.io/change-cause` and `jeffi.io/hotfix` annotations name the hotfix.

## Back-merge

After a deploy, `backmerge.sh` opens one PR into main per hotfix that main does not carry yet, oldest first. It also covers hotfixes whose own deploy never ran.

- **The PR.** Branch `backmerge/<12-char sha>`. The PR is the hotfix cherry-picked onto main with `HOTFIX.yml` dropped. Its title is the hotfix's, and it is labelled `hotfix-backmerge`.
- **Trailers.** The commit carries `Hotfix-Of: <sha>` and `Hotfix-PR: #<n>`. Squash-merge it with that message (the repo's squash message keeps commit messages).
- **If the pick conflicts on main:**
  - The branch is cut from the main commit `production` last synced from. There the hotfix applies cleanly, and GitHub shows the PR as conflicting: merge main into it and resolve.
  - If it doesn't apply there either, the conflict markers are committed.
  - Either way the PR is a **draft** labelled `hotfix-conflict`, with the files named in its body. CI fails on markers, so it cannot merge unresolved.
- **A reverted hotfix.** If it is reverted on production before its back-merge lands, close that PR. The hotfix and its revert net out.
- **Code maps.** No branch carries them: CI rebuilds them after the back-merge reaches `main` (`.github/workflows/code-map.yml`).

## Drift: keeping main, production and what is live equal

- **Release guard.** In ci.yml, after the release approval, `carried.sh HEAD origin/production` fails the release when main lacks a hotfix that is live. Without it, a release would roll that hotfix back.

  A hotfix counts as carried when any one of these holds:
  - a main commit names it in a `Hotfix-Of:` trailer;
  - main's tree already has its change (its patch applies in reverse);
  - it changes nothing that goes into an image;
  - it was reverted on production before main got it.

  If main fixed it another way, land a commit with `Hotfix-Of: <full sha>` in its message.
- **Sync after a release.** `production-branch.yml` runs `sync-production.sh` after each successful release from main:
  - It fast-forwards `production` to the released commit.
  - If `production` has hotfixes of its own, it makes a sync commit instead, `chore(production): sync to release <sha>`, with main's tree and both parents. There is never a force-push.
  - It refuses when the release lacks a hotfix (one merged after the release's guard ran). The back-merge lands, the next release syncs.
- **Stale production.** `rollout.sh` refuses a target whose live image the hotfix commit does not carry. That means a release went out since `production` last synced, so rolling would undo it. Sync first; `--force` exists for a by-hand emergency.
- **Versions.** Hotfixes do not tag versions. The back-merge's `fix:` commit bumps the patch version at the next main push (`release.yml`).

## One-time setup (the founder)

1. **Environments.** In Settings → Environments, add the branch `production` to the deployment branch policy of `production` and `production-release`. Today they allow `main` and `release/k8s-local`.
2. **AWS build role.** Re-run the trust setup so the build role trusts `refs/heads/production` (`RELEASE_REFS` now lists it):

   ```bash
   bash infra/deploy/k8s/bootstrap/github-oidc.sh
   ```

   The deploy role and the Azure federated credential trust the environment, so they need nothing.
3. **Bot token.** Add the secret `HOTFIX_BOT_TOKEN`: a fine-grained PAT on this repo with Contents and Pull requests read/write. The repo forbids the workflow token from opening PRs, and PRs it opens would run no checks. Without the secret, Back-merge pushes the branch and fails with a compare link.
4. **Labels:**

   ```bash
   gh label create hotfix-backmerge -c 0E8A16
   ```

   ```bash
   gh label create hotfix-conflict -c D93F0B
   ```
5. **Create `production`** at the commit that is live. All apps run `local-646d90f9`, from release `3992ed17` (#681). Release `c2c44f66` (#682) stopped before its approval. Either run `production-branch.yml` by dispatch with `commit: 3992ed17…` and `dry_run: false`, or from a Mac:

   ```bash
   bash infra/deploy/k8s/hotfix/sync-production.sh 3992ed1709032cf56e4c6762fcac3de6a0f58fe1
   ```
6. **Ruleset on `production` (recommended).** Require a PR and squash merges only, with bypass for admins and the token's user, so the sync can push.

Workflows read their own files from the commit:

- A push or PR on `production` uses `hotfix.yml` from `production`.
- `workflow_run` and dispatch need the files on main.

Until this pipeline reaches main through a release, put its commit on `production` by hand (step 5, then an admin push). It changes nothing that goes into an image, so Plan skips it, and the release guard counts it as carried.

## Dry run: today's ecom fix, end to end

`ecom.jeffistores.in` crashes on the home page. The fix is `57f09a030` (`fix(ecom): give the home page apps grid a tile for every app group`). It changes only `controller-service/src/app/(ecom)/ecom/_sections/AppsGrid.tsx`, so the app is **controller**, flagship only. It applies cleanly on `3992ed17`.

1. **Start.**

   ```bash
   bash infra/deploy/k8s/hotfix/start.sh controller ecom-apps-grid --pick 57f09a030 --reason "ecom home page crashes on an app group with no tile"
   ```

   - It branches `hotfix/controller/ecom-apps-grid` from `origin/production` (`3992ed17`).
   - It cherry-picks the fix with `-x`.
   - It commits `HOTFIX.yml` (`app: controller`, `cluster: azure`, `flagship: true`, `stores: none`, `db: none`) as `chore(hotfix): target controller`.
   - Live check: the controller's image tag `local-646d90f9` is in `production`'s history, so there is no warning.
2. **Local checks.** `bash infra/deploy/k8s/hotfix/checks.sh --pr` runs:
   - `check:conventions --base origin/production`
   - `next lint controller-service --dir src`
   - `tsc -p controller-service/tsconfig.typecheck.json`
   - `vitest --project controller`, unit then integration
   - `test:db --project controller`
   - `check:component-tests`, `check:route-tests`

   It pushes and opens `fix(ecom): give the home page apps grid a tile for every app group` into `production` from the hotfix template, with the Local checks section filled in. Open the ecom home page locally, tick "I tried the fix locally", and fill in What broke.
3. **PR checks.**
   - Gate passes: branch app `controller` = `HOTFIX.yml` app; one live file under `controller-service/`; no database files; every command ticked; `Tested at` = head.
   - Sanity · controller runs lint and tsc (about 4 min).
   - Review, then squash-merge as `… (#N)`.
4. **Push to `production` → Plan.** The commit changes `HOTFIX.yml` and a live path, so `mode=deploy app=controller flagship=true stores=none db=none tag=local-<merge sha8> images=["controller"]`. The summary shows the target and the one-file diff.
5. **Image · controller.** `build-push-ecr.sh controller local-<sha8>` on the arm runner with the gha cache (about 6–10 min).
6. **Deploy · controller**, which waits for your approval of `production`. Then:
   1. No release is rolling.
   2. Azure setup (Tailscale, kubeconfig).
   3. No DB steps.
   4. `rollout.sh local-<sha8> controller --flagship --stores=none --cloud=azure`:
      - Refusal check: live `local-646d90f9` is an ancestor, so it passes.
      - It annotates, then `kubectl -n jeffi set image deploy/jeffi-stores-controller-service app=…:local-<sha8>`.
      - It waits on `rollout status` (600 s).
      - `smoke.sh <sha8> controller flagship` checks the pod health and `https://ecom.jeffistores.in/`.
      - It writes `live=true`. A failure would `rollout undo` and stop.

   Storefront, admin and the rest, and every store, are untouched. No CloudFront invalidation is needed, since ecom isn't behind it.
7. **Back-merge.** `carried.sh --list origin/main` names the merge commit, because main has neither `57f09a030` nor its change.
   - **Clean pick:** branch `backmerge/<sha12>` from main, PR `fix(ecom): give the home page apps grid a tile for every app group` into main, labelled `hotfix-backmerge`, with trailers `Hotfix-Of`/`Hotfix-PR`.
   - **If the large PR #683 already changed `AppsGrid.tsx`:** it opens as a draft labelled `hotfix-conflict`, cut from `3992ed17`, to resolve by merging main.
8. **Next release.**
   1. Once the back-merge is in main, the next main push's guard passes: the trailer, or the change is already in main's tree.
   2. After it rolls, `production-branch.yml` syncs `production` to it.
   3. That release redeploys the controller from main with the fix in.

The scripts' git paths were run end to end in a throwaway repo:

- start → gate (pass and fail cases) → squash → plan
- the drift guard failing, then passing after the back-merge
- sync commit → plan skips it
- a conflicting back-merge opening a draft on the synced base
- a revert netting out, and a revert of a carried hotfix flagged

`rollout.sh` was run against a fake `kubectl`: dry run, success with `stores=all` and the ConfigMap, a failed smoke undone, `--undo`, and the refusal when the live image is newer. Nothing ran against GitHub or the cluster.
