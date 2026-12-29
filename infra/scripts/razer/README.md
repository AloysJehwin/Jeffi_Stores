# Razer runner

The laptop writes code; anything that runs (tests, type checks, lint, browsers, dev servers) runs on the Razer box, in one
repo copy per branch. `run.mjs` is the laptop's command: it ships the `box*.mjs` files to the box under their hash (so the
laptop's copy is always the one that runs), runs `box.mjs` over ssh, streams its output and returns its exit code. `RAZER_HOST` picks the box
(default `razer-gpu`, an ssh alias); the box needs Tailscale up on the laptop.

The box only sees what is on GitHub: push your branch first. Give the branch by name, or `.` for the one checked out here
(it warns when this copy has commits GitHub hasn't).

```bash
node infra/scripts/razer/run.mjs sync claude/my-branch
node infra/scripts/razer/run.mjs check . --tsc admin --unit admin-service/src/lib/foo.test.ts --conventions --i18n
node infra/scripts/razer/run.mjs run . -- npx vitest run infra/shared/gst
node infra/scripts/razer/run.mjs shots --app storefront --paths /,/products,/cart --out ./shots
node infra/scripts/razer/run.mjs preview . --app storefront
node infra/scripts/razer/run.mjs shots --app storefront --paths /products --base preview:claude/my-branch --out ./after
```

## Commands

| Command | What it does |
|---|---|
| `sync <branch>` | Fetches the branch (and `main`, `feat/feature-release`) into the box's mirror and resets the branch's copy to `origin/<branch>`. `npm ci` only when `package-lock.json` changed. |
| `run <branch> [--no-sync] [--db] [--redis] [--light] -- <command…>` | Syncs, then runs the command in the copy, as ssh would (`bash -c` of the words). `--db`: a fresh `jeffi_test` in `DATABASE_URL`; `--redis`: an empty Redis in `REDIS_URL`; `--light`: no heavy slot. |
| `run <branch> --background -- <command…>`, `run <branch> --background --stop` | A long job (a video render) in the background lane: detached from the laptop, so the command returns at once. See Limits. |
| `check <branch> <steps…> [--verbose]` | CI's own commands (`.github/workflows/ci.yml`). Prints a PASS/FAIL summary and the last 120 lines of each failure; `--verbose` streams everything. |
| `shots --app <app> --paths /a,/b --out <dir>` | Phone screenshots on the box, copied back to `<dir>` with `shots.json`. |
| `preview <branch> --app <app>` | The branch's own app (`next dev`) on the test store's data; `shots --base preview:<branch>` points at it. `--set SHOWCASE_CUSTOM_DESIGN=on` turns a switch on for this preview alone; `--restart`, `--stop`, `--webpack`; `preview --list`. |
| `status` | The runner's memory against its budget, jobs and shots running, copies, previews, the runner's databases, free memory and disk. |
| `log <path> [--tail N] [--grep text]` | A check's full log (the path a failed step prints); `--grep` keeps lines with the text: `\|` separates alternatives, `*` matches anything between (`'FAIL\|Error'`, `'route*500'`). |
| `clean <branch>` | Removes the branch's copy, its logs and previews. |

`check` steps, any mix, run in this order:

| Step | Runs |
|---|---|
| `--tsc <apps\|all>` | `tsc` per app: controller, storefront, admin, business, showcase, store-core, messaging, documents, public-api, mobile, ai-gateway, mobile-app, cli |
| `--lint <apps\|all>` | the lint matrix: the apps above (not mobile-app, cli) plus api-manifest, api-test-mirror |
| `--unit <files>` | `vitest run` on those files or folders (comma-separated), each under the config that includes it: `integration-tests/` under `infra/vitest.integration.config.ts`, `integration-tests/api-db/` under `infra/vitest.db.config.ts` (with a fresh `jeffi_test`). No test run is a failure. |
| `--unit-project <names>` | vitest projects (`admin`, `gst`, …); messaging, documents, public-api, mobile, ai-gateway run their own suites |
| `--unit-all` | every root vitest project |
| `--integration [apps]` | `--rtl` and `--db` together |
| `--rtl [apps]` | `infra/vitest.integration.config.ts` (RTL, happy-dom) |
| `--db [apps]` | `infra/vitest.db.config.ts` (API tests on a real Postgres) |
| `--conventions`, `--i18n`, `--ratchets` | `check-conventions.mjs`, `i18n-check.mjs`, the test-ratchet job |
| `--ci` | all of the above but mobile-app and ai-gateway (long) |

`shots` options: `--widths 375,360,412,768` (default; DPR 3 at 375 and 360, 2.625 at 412, 2 at 768, all with `isMobile` and
touch), `--base <url>` (default: the deployed test store's host for the app), `--as <email>` (who signs in to admin,
controller, business or portal, default `runner@example.com`; the storefront stays signed out unless `--as` names a shopper;
`portal` is the shop owners' site, `--guest` for its public pages),
`--guest` (no sign-in), `--abroad` (the German store, while `sudo test-store abroad up` has it running), `--fresh-login`,
`--no-full` (viewport only), `--wait <ms>` before each shot, `--mirrored` (each page again with `<html dir="rtl">` as
`…-rtl.png`; `mirror.off` in `shots.json` lists the outermost boxes that do not sit where the mirror image has them),
`--css <file>` (a stylesheet laid over every page: see or measure a change of style before anything is built),
`--steps <file.json>` (menus, sheets and filters: see below), `--audit` (each page measured: `audit` in `shots.json` holds its buttons, fields and tabs with height, tap area and place, the
lines they share, the edges and gaps of its blocks, and small text; about 2 s a page), `--no-pictures` (measure only). `shots.json` gives each page's status, final URL, and, when the page scrolls sideways, `wide`: the outermost elements that stick out (up to 12, each with
two ancestors and its left→right edges), found after the unclip, so what only the admin's `<main>` held in is listed too. A
scroller holds in only what is laid out inside it: an absolute element placed against a box further out (an `sr-only`
label in a scrolling table) escapes it and is listed. A page that scrolls inside an element
(the admin's `<main>`, inside its fixed shell) is unclipped first, so the full-page shot holds all of it; `height` gives
the page's full height (CSS px), and `console` the page's console errors and uncaught errors (up to 20, 4,000 characters each, with their `%s` arguments
filled in, as devtools shows them, and the script's path). A saved sign-in whose session refresh is due is replaced by a
fresh one: its signing key lives in IndexedDB, which the saved state cannot hold, so the store would refuse the refresh. Each device (phone, tablet) gets its own browser, launched with its user agent, and the
edge gives requests that outlive a page (keepalive fetches, beacons) the device's platform hints: before, the support
chat's leaving beats went out as the box's Linux Chrome and the store revoked the session. Only on-screen scroll areas are opened, so the closed phone menu stays out. The admin's
first-visit tour is told not to start in the shots browser (nothing is saved); `--tour` shows it. Its `links` lists, for each path, the app's own links
found on the page (`<a href>`, every width).

**After some taps.** `--steps <file.json>` holds walks: `[{ "path": "/orders", "name": "filters", "do": ["Filters", { "shot": "sheet" },
"Status", { "shot": "status" }] }]`. A string taps what a screen reader calls so (the top layer first), or a Playwright selector
(`css=…`, `text=…`, `role=…`). Other steps: `{ "type": "abc", "into": "Search" }`, `{ "key": "Escape" }`, `{ "back": true }`,
`{ "to": "…" }` (scroll to it), `{ "hold": "…" }` (a long press), `{ "wait": 800 }`, `{ "shot": "name" }`, `{ "tap": "…", "maybe": true }` (only if it is there) and
`{ "tap": "…", "or": ["…", "…"] }` (else these taps). The pictures show the screen, not the full page; each
result lists the open `layers` (more than one pop-up at a time is a fault) and what stands out sideways. A step that finds
nothing is photographed as it stands, with its `error`. Taps are real: only on the test store.

**Detail pages.** A list shot records up to 5 detail pages per kind in `shots.json` `details`. It takes them from the
list's own links, or from the JSON rows the list loads (`/api/admin/quotations`, the shopper's `/api/orders`). The
test store's database is never read for them. Then shoot them with `--paths-from '<that --out>#orders:2,products'`: the
recorded pages, one per kind unless `:n` says more, added to `--paths`.

- admin: `orders`, `products`, `customers`, `quotations` → `/<kind>/<id>/view`. The admin lists render their links as
  tables at 1280 on their `?tab=list` (phone cards navigate without one), so shoot the list at 1280.
- storefront and business: `products` → `/products/<slug>`, `orders` → `/account/orders/<id>` (the signed-in
  shopper's own).

```bash
node infra/scripts/razer/run.mjs shots --app admin --paths '/orders?tab=list,/quotations?tab=list' --widths 1280 --out <dir>/lists
node infra/scripts/razer/run.mjs shots --app admin --paths-from '<dir>/lists#orders:2,quotations:1' --widths 375,768 --out <dir>/details
```

Each test-store release seeds made-up data for `runner@example.com` (`infra/deploy/test-store/runner-data.ts`; only what is
missing, nothing is sent): as a shopper, ORD-TEST-RUNNER-1…4 (pending COD, shipped, delivered, cancelled); as the
business buyer, ORD-TEST-BUYER-1 (confirmed) and -2 (delivered); and quotation QT/TEST/RUNNER/1 from request
RFQ-TEST-RUNNER-1. The admin lists record their ids (`/orders?tab=list`, `/quotations?tab=list` at 1280), and so do
`/account/orders` in the storefront (`--as runner@example.com`) and in business. The business catalog says "coming soon".

## Limits

- **One memory budget, 12 GB.** The box has 31 GB, and the founder's jobs, k3s and the test store hold about 15 of it.
  Everything the runner starts sits in one systemd slice, `jeffi-runs.slice`, capped at 12 GB with no swap. That
  covers box.mjs itself (sync, `npm ci`, the shots' Chrome), heavy jobs, previews, and the runner's Postgres and Redis.
  Each command moves itself in first (`sudo systemd-run --scope`) and sets the cap, which is runtime-only. Past the cap
  the kernel stops runner processes only, never the founder's.
- **Work queues; it is never refused.** Each kind waits for a place and for room, counted up to the memory guard's
  11 GB line, and on the box that much plus 3 GB free. The room it needs is its measured peak. Heavy jobs (`RESERVE` in
  `box-lib.mjs`): a graph update 7 GB, tsc admin 5 (peak 4.4), tsc controller 3 (1.8), a whole-suite vitest run (`unit
  all`, `integration (RTL)`, `API tests (real DB)`) its 8 GB cap until measured, anything else 4 (tsc and lint for the
  other apps peaked at 2.2 or less). Previews (`previewGb`): controller 8.5 (its Support page reached 8.7), admin 7.5,
  the storefront 5, others 4. Shots 2. Running work keeps what it reserved until it ends, so a preview cannot start into
  room a job has not grown into yet, nor the other way round. While it waits, the command prints `… queued: <why>`
  every 2 minutes, with what the reservation is for. Each heavy job's output ends with `peak memory <n> GB: <step>`, the
  figure to put in `RESERVE` when a job grows.

  | Kind | At once | Cap |
  |---|---|---|
  | Heavy jobs (tests, tsc, lint) | 1 | 8 GB each (`jeffi-runs-jobs.slice`) |
  | Shots runs | 2 | none of their own |
  | Previews (started one at a time) | 2 small ones (storefront, business, showcase), or 1 admin or controller | 10 GB together (`jeffi-runs-previews.slice`); a new one also waits for 3 GB of it |
  | Background job | 1 (others queue) | 4 GB (`jeffi-runs-bg.slice`), `CPUWeight=10`, `nice 19`, idle I/O |

  Heavy jobs run `nice`d with `NODE_OPTIONS=--max-old-space-size=6144` and `VITEST_MAX_WORKERS=4`.
- **The memory guard.** A box short of memory thrashes swap and stops answering long before the kernel kills anything
  (22 Dec: 20 minutes unreachable). Every runner process, and the reaper while previews run, checks every 10 s. If the
  box has under 3 GB free (or is under heavy memory pressure with under 6 GB), or the runner holds over 11 of its
  12 GB, the guard stops the background job first (when it holds memory), then the newest preview, else the newest
  heavy job. It acts at most once every 30 s. The job's command says why, and `shots` on a stopped preview says when
  and why. Start it again and it queues.
- **The background lane** (`run <branch> --background -- …`) is for hours-long work that can restart, such as
  `run-batch.sh --all --skip-existing`. It never takes the heavy slot. A supervisor runs it as its own systemd service,
  and each run of the command in its own scope. A run ends when the scope's last process does, not its first: a stop
  kills whatever is left after 12 s (on 22 Dec Playwright's SIGTERM handler kept `render.mjs` alive after its bash died,
  and each restart added a copy),
  so it outlives the laptop's ssh, in its own copy of the branch (`w/<branch>@bg`, synced once when it first starts), so
  the branch's own checks and syncs carry on. It starts when 4 GB of the budget is free. It gives way to the memory
  guard and to any heavy job, preview or shots run waiting for room: it is stopped, its log says why, and after 5
  minutes it waits for room and runs the command again from the start. It ends on exit 0 (done) or another failure
  (not restarted). `status` lists it; its log is `logs/bg-<branch>-<id>.log` (`log <path> --tail 40`);
  `run <branch> --background --stop` cancels it. One runs at a time; later ones queue behind it.
- Everything the runner starts has `oom_score_adj` 1000.
- A branch's copy is synced only when no job runs in it, and the other way round.
- The real-DB tests insist on a database named `jeffi_test`, so `--db` runs take turns. Each run gets it fresh from a
  template of the branch's schema (`infra/scripts/db-files.mjs` order, then `seed-test-db.sql`), built once per schema.
- Stopping the laptop's command (Ctrl-C, a tool timeout) stops the job on the box, except a background job.
- **Previews.** Stop yours when done (`--stop`). One with no screenshots for 10 minutes (admin, controller) or 30 (others) stops by itself, and a `sync`
  that has to run `npm ci` stops the branch's previews first.
- Everything is under `/data/jeffi-runs`: never the box's root disk, which is near kubelet's image-cleanup line.

## How shots reach the test store

Playwright runs with the box's Chrome (`channel: 'chrome'`, `playwright-core` under `/data/jeffi-runs/tools`). The
browser opens the real hosts (`https://teststore.jeffistores.in`, `admin-teststore.…`), but Chrome resolves them to a
small https edge inside the run, which forwards to the test store's own edge on the box (or to a preview) with the headers
live's edge adds, the owner's client certificate among them for the admin and controller hosts. So nothing leaves the
box, and the certificate never enters the browser. It is read with `sudo test-store certificate`; only its public part
is kept, in `/data/jeffi-runs/secret` (mode 700), never printed or copied off the box.

Sign-in is as `runner@example.com`, a made-up member of the test store (`infra/deploy/test-store/settings.ts` `TEAM`): a store
admin, a controller owner, an approved business buyer and a shopper. Admin and controller use their own forms, business
and storefront their sign-in pages' calls; the email code comes from the box's mailbox (mailpit, 127.0.0.1:13025). A
second factor is a TOTP whose secret stays in `/data/jeffi-runs/secret`; the runner enrols one only on
`runner@example.com`, never on a real account. A passkey prompt is cancelled so the form offers its other ways. The
signed-in session is kept there too and reused until it expires. The deployed controller also wants a client
certificate registered to the member: the test store registers a made-up one for the runner's account at each release
(`infra/deploy/test-store/provision.ts`, `runnerCertificate`), and the pictures' edge presents it. So the finished build can be
shot without a preview: `--app controller`, and `--app portal` for the owners' site, which goes straight to the
deployed controller. A preview (`--base preview:<branch>`) is for a branch that is not on the test store.

## Preview

`preview <branch> --app <app>` runs `next dev` (Turbopack) of that branch's copy, from a fresh `.next` each start, in a
`node:22` container on the test
store's Docker network, on a free `127.0.0.1` port. It starts the way the store's own container does: with the env file
that container uses (read on the box by path, never printed or copied) and through `infra/deploy/load-secrets.mjs`, which
fetches the same vault secrets with the store's identity, so it reads and writes the test store's made-up data like the
real app. `NODE_ENV` is development and in-process cron is off. It never takes the real container's network names, so
the store's own traffic keeps going to the release.

Under Turbopack, the admin's API routes fail with "resolveSession is not a function" (and `requireAdminScope`), even
from a fresh `.next` (22 Dec), so its lists show "Failed to load"; its pages render, and the deployed store's build is
fine. What works for admin (22 Dec): Turbopack with the deployed API, the preview running alone (admin previews do). 13
shots across 3 runs all returned 200, 5 to 21 seconds each:

    preview <branch> --app admin
    shots --app admin --base preview:<branch> --deployed-api --paths '/products?tab=list,/setup' --widths 375,768 --out <dir>

Earlier, with a second preview beside it in the previews' share (8 GB then), the same pages timed out or answered "An unexpected
Turbopack error occurred". When the branch changes an admin API route, use webpack instead, one page per start (1 to 2
minutes a page): `preview <branch> --app admin --restart --webpack`, then `shots … --wait 30000` for one page.

- `shots --deployed-api` keeps the preview's pages and sends the app's `/api/` calls to the deployed store (same host,
  same database). Right for layout work; an API the branch changes still comes from the deployed version. A business
  preview always does this: the business app's own API is only `/api/health` and `/api/ready`.
- `preview --webpack` serves the branch's own API routes, with a 6 GB heap, but an admin page under webpack is about
  22,000 modules: one page fits in 8 GB, the second goes over it.
- The console's Support page takes up to 8.7 GB under Turbopack, more than the 8 GB a preview had until 25 Dec: a
  preview over its cap answers nothing, or 502, and the page stays on its loading state.

Shots of a preview sign in on the deployed store and then use that session on the preview: a preview's own login can
hang (Turbopack's auth routes) or run webpack out of memory. The controller signs in on its preview, since its deployed
login wants a certificate.

`shots --base preview:<branch>` sends that app's host to the preview; the first visit to each page compiles it (10 to 30
seconds). Running `preview` again on a branch that has one syncs the copy, and `next dev` picks the change up; `--restart`
starts it afresh and keeps its place and its share of memory meanwhile, so a queued preview does not take them (a
restart onto a bundler that needs more, Turbopack → webpack for the storefront, queues again). A preview that dies (most often out of memory: the storefront's home alone takes about 5 GB) is
reported by `shots`, `status` and `preview --list`, with the reason.

## Code maps

CI builds every unit's map after each push to `main` (`npm run graphify:fetch` reads them). A branch's own maps are
built here: `graphify:update` writes them into each unit's `graphify-out/` (gitignored), and the next sync of that
copy resets them, so carry them back in the same command, graphify's own output on stderr so that stdout is only the
archive:

```bash
node infra/scripts/razer/run.mjs run <branch> -- 'npm run graphify:update -- admin store-core >&2 && npm run --silent graphify -- pack admin store-core' > /tmp/maps.tar
npm run graphify -- unpack /tmp/maps.tar
```

`unpack` takes only map files out of the archive. Two services took 4 minutes and peaked near 7 GB (the first run on
the box, with no cache, 21 minutes). Maps are never committed.

## Box layout

```
/data/jeffi-runs/
  mirror.git        bare mirror of github.com/AloysJehwin/Jeffi_Stores (https, public)
  w/<branch>        one worktree per branch, detached at origin/<branch>; w/<branch>@bg is the background lane's
  state/ logs/      per-branch sync state; each check step's log
  npm-cache/ tmp/   shared npm cache; TMPDIR
  pg/               jeffi-runs-pg (pgvector pg16, 127.0.0.1:15432) data; jeffi-runs-redis is 127.0.0.1:16379
  tools/            playwright-core; graphify/ (a venv with graphifyy, made on the first graphify command)
  bg/               background jobs' state
  shots/            a run's screenshots until the laptop takes them
  previews/         running previews and their idle clocks
  secret/           (700) the local edge's key, the certificate's public part, TOTP secrets, signed-in sessions
  locks/ bin/       flock files; <hash>/box*.mjs, one folder per version of the runner
```

`box.mjs` holds the commands' entry, `preview`, `status` and `clean`; `box-lib.mjs` paths, locks, jobs, the copies and the
previews' state; `box-check.mjs` `run` and `check`; `box-shots.mjs` the local edge, sign-in and `shots`.

The runner never touches the test store's containers, databases or settings (it reads the certificate and a preview's
env file through the box's own commands), nor live's k3s services, nor anything it did not start.
