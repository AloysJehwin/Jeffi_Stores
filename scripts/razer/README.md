# Razer runner

The laptop writes code; anything that runs (tests, type checks, lint, browsers, dev servers) runs on the Razer box, in one
repo copy per branch. `run.mjs` is the laptop's command: it ships `box.mjs` to the box under its hash (so the laptop's copy
is always the one that runs), runs it over ssh, streams its output and returns its exit code. `RAZER_HOST` picks the box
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
touch), `--base <url>` (default: the deployed test store's host for the app), `--as <email>` (who signs in to admin or
controller), `--fresh-login`, `--no-full` (viewport only), `--wait <ms>` before each shot. `shots.json` gives each page's
status, final URL, and, when the page scrolls sideways, the elements that stick out. A page that scrolls inside an element
(the admin's `<main>`) is unclipped first, so the full-page shot holds all of it.

## Limits

- Heavy jobs (tests, tsc, lint, npm ci aside) run `nice`d, at most 3 at once across every session, and only while the box
  has 5 GB free; a job waits for a slot and says so. `NODE_OPTIONS=--max-old-space-size=6144`, `VITEST_MAX_WORKERS=4`.
- A branch's copy is synced only when no job runs in it, and the other way round.
- The real-DB tests insist on a database named `jeffi_test`, so `--db` runs take turns. Each run gets it fresh from a
  template of the branch's schema (`scripts/db-files.mjs` order, then `seed-test-db.sql`), built once per schema.
- Stopping the laptop's command (Ctrl-C, a tool timeout) stops the job on the box.
- At most 3 previews, 5 GB each; one with no screenshots for 30 minutes stops by itself.
- Everything is under `/data/jeffi-runs`: never the box's root disk, which is near kubelet's image-cleanup line.

## How shots reach the test store

Playwright runs with the box's Chrome (`channel: 'chrome'`, `playwright-core` under `/data/jeffi-runs/tools`). The
browser opens the real hosts (`https://teststore.jeffistores.in`, `admin-teststore.…`), but Chrome resolves them to a
small https edge inside the run, which forwards to the test store's own edge on the box (or to a preview) with the headers
live's edge adds, the owner's client certificate among them for the admin and controller hosts. So nothing leaves the
box, and the certificate never enters the browser. It is read with `sudo test-store certificate`; only its public part
is kept, in `/data/jeffi-runs/secret` (mode 700), never printed or copied off the box.

Admin and controller sign in through their own forms: the email code comes from the box's mailbox (mailpit,
127.0.0.1:13025); a second factor the runner enrolled is a TOTP whose secret stays in `/data/jeffi-runs/secret`. The
runner enrols a second factor only on its own made-up accounts (`@example.com`); a passkey prompt is cancelled so the
form offers its other ways. The signed-in session is kept there too and reused until it expires.

## Preview

`preview <branch> --app <app>` runs `next dev` of that branch's copy in a `node:22` container on the test store's
Docker network, with the env file the test store's own container for that app uses (read on the box by path, never
printed or copied), on a free `127.0.0.1` port. It reads and writes the test store's made-up data like the real app,
and it never takes the real container's network names, so the store's own traffic keeps going to the release.
`shots --base preview:<branch>` sends that app's host to the preview; the first visit to each page compiles it (up to a
few minutes). A new `sync` of the branch is picked up by `next dev` on its own.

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
  locks/ bin/       flock files; box-<hash>.mjs
```

The runner never touches the test store's containers, databases or settings (it reads the certificate and a preview's
env file through the box's own commands), nor live's k3s services, nor anything it did not start.
