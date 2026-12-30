# Local development

From nothing to a signed-in admin on your machine. macOS or Linux (Windows: use WSL2).

## The short path

You need git and Node 22 (20.19 is the minimum). `brew install fnm && fnm install 22` if you have neither
version. Setup offers to install Postgres and Redis with Homebrew when they are missing.

1. Clone without the history's file contents and without `graphify-out/`:

```bash
git clone --filter=blob:none --no-checkout https://github.com/AloysJehwin/Jeffi_Stores.git
```

```bash
cd Jeffi_Stores
```

```bash
git sparse-checkout set --no-cone '/*' '!/graphify-out/' && git checkout main
```

2. Set up (pick `admin` if you are unsure):

```bash
npm run setup
```

3. Start the apps you chose:

```bash
npm run dev:profile admin
```

4. Open http://admin.localhost:3000/login, enter `dev-admin@jeffi.test` and the code `000000`. The first
   sign-in asks you to add a passkey or an authenticator app (once).

| Step | Expected time, first run |
|---|---|
| Clone | 1 to 3 minutes (about 57 MiB; a full clone of `main` is about 230 MiB) |
| Homebrew Postgres and Redis, if missing | 2 to 5 minutes |
| `npm ci` (about 3.3 GB of `node_modules`) | 3 to 8 minutes |
| Database | 1 to 2 minutes |
| First start and first page of each app | 1 to 3 minutes (Turbopack compiles on demand) |

Only the clone sizes are measured; the times are estimates for a good connection. Running setup again takes
seconds, because finished steps are skipped.

## What `npm run setup` does

| Step | What happens |
|---|---|
| Tools | Checks Node, npm and git |
| Postgres | Finds a local server (14 or newer, 16 or 17 preferred) with pgvector; offers to install or start it |
| Redis | Optional. Offers to install or start it |
| Packages | `npm ci`. The Expo app, Playwright browsers and Python are not installed |
| Local settings | Adds missing keys to `.env.local.overrides`: local database URLs, mail, SMS, WhatsApp, ads and cron off |
| Credentials | Team sign-in, AWS dev secrets, or throwaway offline keys |
| Database | Creates `jeffi_production_ready`, loads every service's `database/` folder, adds the plans, the platform store row and a local store owner (`super_admin`) |

It never connects to a database that is not on your machine, and it does not overwrite an `.env.local` it did
not write itself.

Options go after `--` (`npm run setup -- --help` lists them):

| Option | Use |
|---|---|
| `--profile admin` | Choose the profile without being asked |
| `--creds team\|aws\|offline\|skip` | Choose the credentials |
| `--db-url postgresql://...` | Another local Postgres user, port or database |
| `--admin-email you@jeffi.test` | Another local admin (also the way out of a lost authenticator) |
| `--tenant demo` | A local store with its own database: http://admin-demo.localhost:3000/login |
| `--test-db` | Create `jeffi_test` for `npm run test:db` |
| `--with mobile,ai,browsers,voice` | Install the extras you need |
| `--reload-schema` | After a pull that changed the schema |
| `--check` | Report what is missing and change nothing |

`--reload-schema` creates new tables and runs the table files' `ADD COLUMN IF NOT EXISTS` lines. A column added
only inside a `CREATE TABLE` is not added to a table you already have: add it by hand, or start a fresh database: change the database name in the `*_DATABASE_URL` lines of
`.env.local.overrides` and run setup again.

## Credentials

| Mode | How | What works |
|---|---|---|
| `team` | `node infra/scripts/team-env.mjs login` once; `dev:profile` then runs everything through `node infra/scripts/team-env.mjs run -- ...`, adding `--set` for each service you start. Nothing is written to disk | What your role's dev credentials allow |
| `aws` | `aws login`; `dev:profile` then runs through `node infra/scripts/team-env.mjs run --from aws -- ...`. Nothing is written to disk | What the dev secrets allow |
| `offline` | Setup writes random local keys to `.env.local` | Browsing, sign-in and data. No uploads, payments, mail or AI |

Team sign-in is used automatically once `infra/scripts/team-env.mjs` is in your checkout; until then setup says so
and carries on. Force a mode with `--creds` or the `JEFFI_CREDS` variable. Details of team sign-in:
`infra/docs/TEAM_DEV_CREDENTIALS.md`.

`.env.local.overrides` is applied on top of every mode, so your database stays local (a variable exported in your
shell still wins). Add your own lines there
(a provider sandbox key, for example). Never commit it or `.env.local`.

### What needs a maintainer

- Access to the repository.
- Approval of your team sign-in in the controller, or developer access to the AWS dev secrets.
- Sandbox keys for the providers you work on (payments, shipping, messaging).

Offline mode needs only the repository.

## Run profiles

```bash
npm run dev:profile admin
```

```bash
npm run dev:profile -- --only admin,documents
```

| Profile | Apps | Use it for |
|---|---|---|
| `storefront` | storefront | The shop |
| `admin` | storefront, admin | Store administration |
| `business` | storefront, business | Business pages |
| `controller` | storefront, controller | Control plane, ecom console |
| `showcase` | showcase | Marketing sites |
| `all` | storefront, admin, business, controller | The same four as `npm run dev` |

The router on port 3000 always runs. Admin, business and controller send `/api` and static files to the
storefront, so it is added for them (`--no-deps` turns that off).

Some calls cross apps: controller-only APIs (`/api/ecom`, `/api/internal`, webhooks) fail in the `admin`
profile, and a few controller settings screens call admin APIs. Add the missing app with `-- --with controller`
or `-- --with admin`.

Services are off unless you add them with `--with` or `--only`:

| Service | Port | Start it when |
|---|---|---|
| `public-api` | 3100 | Working on the public API |
| `messaging` | 3101 | Working on the messaging service. The apps send in-process by default (`MESSAGING_INLINE`) |
| `documents` | 3102 | Working on the document service |
| `mobile` | 3103 | Working on the mobile backend (the Expo app: `--with mobile` at setup) |

The Python voice service and `ai-platform` are separate: see their READMEs.

### Memory

By default `next dev` lets **each** app use half of your RAM. `dev:profile` caps the JavaScript heap instead:
half of RAM divided by the number of apps, between 2048 and 4096 MB (16 GB laptop: 4096 for two apps, 2048 for
four). Change it with `-- --heap 3072` or `DEV_HEAP_MB`. Turbopack's native memory is not covered by this cap,
so on 16 GB run two apps, not four.

## Addresses

| What | URL |
|---|---|
| Storefront | http://localhost:3000 |
| Admin (`/admin` on plain localhost is refused) | http://admin.localhost:3000/login |
| Business | http://business.localhost:3000 |
| Controller | http://controller.localhost:3000 |
| Ecom console | http://ecom.localhost:3000 |
| Public API | http://public.localhost:3000 |
| A local store | http://demo.localhost:3000, http://admin-demo.localhost:3000/login |

Sign-in codes: admin and controller accept `000000` outside production (`ADMIN_DEV_OTP` replaces it).
Storefront and business users get a real code; with mail off, read it from Redis:

```bash
redis-cli get otp:you@example.test
```

A fresh database has no products or content; add what you need from the admin.

## Troubleshooting

**A port is in use.** Another checkout or an old run holds it.

```bash
lsof -nP -iTCP:3000 -sTCP:LISTEN
```

**Postgres refuses the login** (`password authentication failed`, `role does not exist`). Homebrew uses your
user name with no password. On Linux create yourself as a superuser (pgvector needs one), set a password, and
pass the URL to setup:

```bash
sudo -u postgres createuser --superuser "$USER" && sudo -u postgres psql -c "\password $USER"
```

```bash
npm run setup -- --db-url "postgresql://<user>:<password>@localhost:5432/jeffi_production_ready"
```

**pgvector is missing.** Homebrew's `pgvector` is built for `postgresql@17` and `@18`. On Debian or Ubuntu
install `postgresql-<version>-pgvector`. Docker works too (`pgvector/pgvector:pg16` bound to 127.0.0.1), with a
`psql` client installed on the host.

**Setup reports failed statements.** After `--reload-schema` they are expected for things that already exist. On a
first load the schema files should apply cleanly, so report any failure.

**No Redis.** The apps keep sessions and codes in memory, which is lost on restart, and shopper codes cannot be
read. `brew services start redis` or `sudo apt install redis-server`.

**The laptop swaps or a build stops with out of memory.** Run fewer apps, lower `--heap`, close other dev
servers, and remove old build output (it grows to several GB per app):

```bash
rm -rf admin-service/.next storefront-service/.next
```

**`npm run dev` fails with a secrets error.** Its `predev` step no longer fetches anything: it passes inside
`node infra/scripts/team-env.mjs run -- npm run dev`, or when an old `.env.local` is still there. Otherwise use
`npm run dev:profile`.

## The clone

`--filter=blob:none` downloads history without file contents; git fetches them when you need them, so
`git log -p` and `git blame` on old commits need the network.

Roles leave folders you will not touch out of the checkout (the old common graph, `graphify-out/`, is half of it
while it is still there). Every app and service folder stays, because the schema load, type check and tests read them.

```bash
node infra/scripts/fast-clone.mjs --here --role web
```

`web` also leaves out the Expo app, `ai-platform`, the voice service and the demo films; `mobile` and `ai` keep
their own parts; `full` restores everything. The code maps don't need it: `npm run graphify:fetch` brings them from
branch `code-maps` into each unit's `graphify-out/`, whatever the role.

Most of the history's weight is old versions of `graphify-out/graph.json`, then design source files that are
no longer in the tree. Removing them would mean rewriting history, which we have not done.

## Jeffi-ERP workspace

The public mirror is one repository per service. The workspace repository holds the shared root files.

```bash
git clone https://github.com/Jeffi-ERP/workspace.git jeffi-erp
```

```bash
cd jeffi-erp && node oss/assemble.mjs --shallow
```

```bash
npm run setup -- --creds offline
```

How it differs from this repository:

| | This repository | Jeffi-ERP workspace |
|---|---|---|
| Getting the code | One partial clone | Workspace clone, then `oss/assemble.mjs` (`--shallow` for speed) |
| Credentials | team, aws or offline | offline, or your own sandbox keys |
| Local store (`--tenant`), `jeffi_test` (`--test-db`) | Available | Scripts are not exported; setup skips them |
| `infra/docs/`, `fast-clone.mjs` | Present | Not exported |
| Code maps | `npm run graphify:fetch` (branch `code-maps`) | In each service repo's `graphify-out/`, written by the export |

`setup` and `dev:profile` reach the workspace with the first export after they are merged to `main`.
