# Razer runner

The laptop writes code; anything that runs (tests, type checks, lint, browsers, dev servers) runs on the Razer box, in one
repo copy per branch. `run.mjs` is the laptop's command: it ships the `box*.mjs` files to the box under their hash (so the
laptop's copy is always the one that runs), runs `box.mjs` over ssh, streams its output and returns its exit code. `RAZER_HOST` picks the box
(default `razer-gpu`, an ssh alias); the box needs Tailscale up on the laptop.

The box only sees what is on GitHub: push your branch first. Give the branch by name, or `.` for the one checked out here
(it warns when this copy has commits GitHub hasn't).

```bash
node scripts/razer/run.mjs sync claude/my-branch
node scripts/razer/run.mjs check . --tsc admin --unit admin-service/src/lib/foo.test.ts --conventions --i18n
node scripts/razer/run.mjs run . -- npx vitest run packages/gst
node scripts/razer/run.mjs shots --app storefront --paths /,/products,/cart --out ./shots
node scripts/razer/run.mjs preview . --app storefront
node scripts/razer/run.mjs shots --app storefront --paths /products --base preview:claude/my-branch --out ./after
```

## Commands

| Command | What it does |
|---|---|
| `sync <branch>` | Fetches the branch (and `main`, `feat/feature-release`) into the box's mirror and resets the branch's copy to `origin/<branch>`. `npm ci` only when `package-lock.json` changed. |
| `run <branch> [--no-sync] [--db] [--redis] [--light] -- <command…>` | Syncs, then runs the command in the copy, as ssh would (`bash -c` of the words). `--db`: a fresh `jeffi_test` in `DATABASE_URL`; `--redis`: an empty Redis in `REDIS_URL`; `--light`: no heavy slot. |
| `check <branch> <steps…> [--verbose]` | CI's own commands (`.github/workflows/ci.yml`). Prints a PASS/FAIL summary and the last 120 lines of each failure; `--verbose` streams everything. |
| `shots --app <app> --paths /a,/b --out <dir>` | Phone screenshots on the box, copied back to `<dir>` with `shots.json`. |
| `preview <branch> --app <app>` | The branch's own app (`next dev`) on the test store's data; `shots --base preview:<branch>` points at it. `--restart`, `--stop`; `preview --list`. |
| `status` | Copies, heavy slots in use, previews, the runner's databases, free memory and disk. |
| `log <path> [--tail N] [--grep re]` | A check's full log (the path a failed step prints). |
| `clean <branch>` | Removes the branch's copy, its logs and previews. |

`check` steps, any mix, run in this order:

| Step | Runs |
|---|---|
| `--tsc <apps\|all>` | `tsc` per app: controller, storefront, admin, business, showcase, store-core, messaging, documents, public-api, mobile, ai-gateway, mobile-app, cli |
| `--lint <apps\|all>` | the lint matrix: the apps above (not mobile-app, cli) plus api-manifest, api-test-mirror |
| `--unit <files>` | `vitest run` on those files or folders (comma-separated) |
| `--unit-project <names>` | vitest projects (`admin`, `gst`, …); messaging, documents, public-api, mobile, ai-gateway run their own suites |
| `--unit-all` | every root vitest project |
| `--integration [apps]` | `--rtl` and `--db` together |
| `--rtl [apps]` | `vitest.integration.config.ts` (RTL, happy-dom) |
| `--db [apps]` | `vitest.db.config.ts` (API tests on a real Postgres) |
| `--conventions`, `--i18n`, `--ratchets` | `check-conventions.mjs`, `i18n-check.mjs`, the test-ratchet job |
| `--ci` | all of the above but mobile-app and ai-gateway (long) |

`shots` options: `--widths 375,360,412,768` (default; DPR 3 at 375 and 360, 2.625 at 412, 2 at 768, all with `isMobile` and
touch), `--base <url>` (default: the deployed test store's host for the app), `--as <email>` (who signs in to admin,
controller or business, default `runner@example.com`; the storefront stays signed out unless `--as` names a shopper),
`--guest` (no sign-in), `--fresh-login`, `--no-full` (viewport only), `--wait <ms>` before each shot. `shots.json` gives each page's
status, final URL, and, when the page scrolls sideways, the elements that stick out. A page that scrolls inside an element
(the admin's `<main>`) is unclipped first, so the full-page shot holds all of it.

## Limits

- Heavy jobs (tests, tsc, lint, npm ci aside) run `nice`d, at most 3 at once across every session, and only while the box
  has 6 GB free; a job waits for a slot and says so. `NODE_OPTIONS=--max-old-space-size=6144`, `VITEST_MAX_WORKERS=4`.
- Each heavy job runs in its own cgroup capped at 8 GB (`systemd-run --user --scope`), and everything the runner starts
  has `oom_score_adj` 1000: if the box runs out of memory, the kernel stops our jobs first, never the founder's.
- The memory guard: the box has 31 GB and the founder's jobs with the test store hold about 13. A box short of memory
  thrashes swap and stops answering long before the kernel kills anything (22 Dec: 20 minutes unreachable, no kill).
  So every runner process, and the reaper while previews run, checks every 10 s: under 3 GB free (or heavy memory
  pressure under 6 GB) it stops the newest preview, else the newest heavy job, one every 30 s. The job's command says
  so; `shots` on a stopped preview says when and why. Start it again when the box has room.
- A branch's copy is synced only when no job runs in it, and the other way round.
- The real-DB tests insist on a database named `jeffi_test`, so `--db` runs take turns. Each run gets it fresh from a
  template of the branch's schema (`scripts/db-files.mjs` order, then `seed-test-db.sql`), built once per schema.
- Stopping the laptop's command (Ctrl-C, a tool timeout) stops the job on the box.
- At most 2 previews, 8 GB each and 12 GB together (one systemd slice, `jeffi-runs-previews.slice`, its cap set at
  runtime only); a new one waits until the box has 8 GB free. Stop yours when done (`--stop`). One with no screenshots for 30 minutes stops by itself, and
  a `sync` that has to run `npm ci` stops the branch's previews first.
- Everything is under `/data/jeffi-runs`: never the box's root disk, which is near kubelet's image-cleanup line.

## How shots reach the test store

Playwright runs with the box's Chrome (`channel: 'chrome'`, `playwright-core` under `/data/jeffi-runs/tools`). The
browser opens the real hosts (`https://teststore.jeffistores.in`, `admin-teststore.…`), but Chrome resolves them to a
small https edge inside the run, which forwards to the test store's own edge on the box (or to a preview) with the headers
live's edge adds, the owner's client certificate among them for the admin and controller hosts. So nothing leaves the
box, and the certificate never enters the browser. It is read with `sudo test-store certificate`; only its public part
is kept, in `/data/jeffi-runs/secret` (mode 700), never printed or copied off the box.

Sign-in is as `runner@example.com`, a made-up member of the test store (`deploy/test-store/settings.ts` `TEAM`): a store
admin, a controller owner, an approved business buyer and a shopper. Admin and controller use their own forms, business
and storefront their sign-in pages' calls; the email code comes from the box's mailbox (mailpit, 127.0.0.1:13025). A
second factor is a TOTP whose secret stays in `/data/jeffi-runs/secret`; the runner enrols one only on
`runner@example.com`, never on a real account. A passkey prompt is cancelled so the form offers its other ways. The
signed-in session is kept there too and reused until it expires. The deployed controller also wants a client
certificate registered to the member, which the runner's account has none of: shoot the controller on a preview
(`--base preview:<branch>`), where development mode skips that check.

## Preview

`preview <branch> --app <app>` runs `next dev` (Turbopack) of that branch's copy in a `node:22` container on the test
store's Docker network, on a free `127.0.0.1` port. It starts the way the store's own container does: with the env file
that container uses (read on the box by path, never printed or copied) and through `deploy/load-secrets.mjs`, which
fetches the same vault secrets with the store's identity, so it reads and writes the test store's made-up data like the
real app. `NODE_ENV` is development and in-process cron is off. It never takes the real container's network names, so
the store's own traffic keeps going to the release.

`shots --base preview:<branch>` sends that app's host to the preview; the first visit to each page compiles it (10 to 30
seconds). Running `preview` again on a branch that has one syncs the copy, and `next dev` picks the change up; `--restart`
starts it afresh. A preview that dies (most often out of memory: the storefront's home alone takes about 5 GB) is
reported by `shots`, `status` and `preview --list`, with the reason.

## Box layout

```
/data/jeffi-runs/
  mirror.git        bare mirror of github.com/AloysJehwin/Jeffi_Stores (https, public)
  w/<branch>        one worktree per branch, detached at origin/<branch>
  state/ logs/      per-branch sync state; each check step's log
  npm-cache/ tmp/   shared npm cache; TMPDIR
  pg/               jeffi-runs-pg (pgvector pg16, 127.0.0.1:15432) data; jeffi-runs-redis is 127.0.0.1:16379
  tools/            playwright-core
  shots/            a run's screenshots until the laptop takes them
  previews/         running previews and their idle clocks
  secret/           (700) the local edge's key, the certificate's public part, TOTP secrets, signed-in sessions
  locks/ bin/       flock files; <hash>/box*.mjs, one folder per version of the runner
```

`box.mjs` holds the commands' entry, `preview`, `status` and `clean`; `box-lib.mjs` paths, locks, jobs, the copies and the
previews' state; `box-check.mjs` `run` and `check`; `box-shots.mjs` the local edge, sign-in and `shots`.

The runner never touches the test store's containers, databases or settings (it reads the certificate and a preview's
env file through the box's own commands), nor live's k3s services, nor anything it did not start.
