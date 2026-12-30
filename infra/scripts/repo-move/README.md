# The move to one folder per service

A one-off: every service gets its own `<name>-service` folder at the root, and everything else goes under `infra/`.
`layout.mjs` is the list; this folder describes the old layout on purpose, so the move never rewrites or checks it.

| Before | After |
|---|---|
| `ai-platform/` (gateway, sdk) | `ai-gateway-service/` |
| `ai-platform/paddleocr/` | `ocr-service/` |
| `ai-platform/translate/` | `translate-service/` |
| `ai-platform/deploy/overlays/razer/host/{sd_server.py,razer-sd.service}` | `picture-service/` |
| `ai-platform/deploy/` | `infra/deploy/ai-platform/` |
| `packages/` | `infra/shared/` |
| `scripts/`, `deploy/`, `tests/`, `docs/`, `architecture/`, `vendor/`, `oss/`, `CHANGELOG.md` | `infra/` + same name |
| `database/extensions.sql` | `admin-service/database/extensions.sql` (its SQL uses all four extensions) |
| `database/README.md` | `infra/docs/DATABASE.md` |
| `docker-compose.*.yml` | `infra/compose/` |
| `tsconfig*.json`, `vitest*.config.ts`, `playwright*.config.ts`, `.eslintrc.services.cjs` | `infra/` |
| `graphify-out/` (the old common map) | removed: CI builds one map per unit |

Stays at the root, each for a reason given in `layout.mjs` (`KEPT`): `.github/`, the GitHub files (README, LICENSE,
CONTRIBUTING, CODE_OF_CONDUCT, SECURITY), `.gitignore` and friends, `package.json` with its lock, `CLAUDE.md` and
`.claude/`, `.dockerignore`, `.env.example`, `certs/` (pods mount it at `/app/certs`), and a `tsconfig.json` that
only extends `infra/tsconfig.json`: tsx takes its settings from the folder a script is started in, so a script
started at the root that imports `@/` or `@controller/` needs it. Added after the move, so a rerun leaves it alone.

## The root database/ folder

It goes to the folders that own it, so there is no `infra/database/` (`database.mjs`). A `database/` named alone
means a service's own folder and is never rewritten. Each other folder whose SQL needs an extension gets an
`extensions.sql` of its own, cut from admin-service's: business, controller, messaging and showcase (platform-only)
`uuid-ossp`; document and storefront `pg_trgm` and `uuid-ossp`. The manifest (`infra/scripts/db-files.mjs` and the
controller's copy) loads every folder's `extensions.sql` before any table. Every set still creates the same four
extensions, so no database changes; `CREATE EXTENSION IF NOT EXISTS` makes the repeats harmless, and the tenant
fan-out strips `COMMENT ON EXTENSION` from every file as before. The apps now find the repo root by `infra/shared`
(in an image too), the conventions check refuses any root `database/` file, and the upgrade check loads the live
commit's extensions with that commit's own manifest, so it reads either layout.

## Running it

The main session, as the very last step, right after a release (so no hotfix is open against the old layout), in its
main checkout with nothing uncommitted:

```bash
node scripts/repo-move/run.mjs plan
```

```bash
node scripts/repo-move/run.mjs move
```

```bash
git commit -m "refactor(repo): every service in its own folder, the rest under infra/"
```

```bash
node infra/scripts/repo-move/run.mjs rewrite
```

```bash
node infra/scripts/repo-move/run.mjs check
```

```bash
git commit -m "refactor(repo): paths follow the new layout"
```

Then add that last commit to `.git-blame-ignore-revs` (`git rev-parse HEAD`, under a
`# refactor(repo): paths follow the new layout` line) and commit it, so blame skips the rewritten lines. The first
commit holds only renames, so `git log --follow` and blame keep each file's history. `rewrite` stages what it changes
and keeps a record (`--log`, default the temp folder): every path it rewrote, and what it left alone and why
(`skipped`, `not-a-path`, `ambiguous`, `own-unit`, `unverified`), and writes each folder's `extensions.sql`. `check`
lists what still names the old layout; it exits 1 when code or config does, a required patch (`patches.mjs`,
`database.mjs`) found its text changed, or a folder lacks its `extensions.sql`. Prose lines are listed for a person to
judge. Then `npm install` (workspace links now point into `infra/shared/`) and the usual checks.

A path is read from its own file first, then from the root. When the file's folder, or the service or package it sits
in, has a folder of the same first name, the reading under which more of the path exists wins (`tests/lib/x.test.ts`
in a store-core test is store-core's own; `scripts/set-secret.sh` in the voice README is the root's); a tie is left
alone and logged `ambiguous`, a service's own path `own-unit`. A `../` path that names nothing from its file but a
moved root folder from one or two levels down is read from a service's folder, which keeps its place:
`next lint controller-service --dir ../packages/store-core/src`, the Turbopack alias in `next.base.js`, the PDF font
folders. A glob over files that all moved to one folder follows them (`../../vitest*.config.ts`), and each choice of a
brace glob is read on its own (`{packages/store-core,controller-service}/src`). A `\n` inside a string starts a line
like any other. A relative import that names nothing here is a test's fixture (a file inside a string) and stays
(`unverified`). A path above the root is never rewritten (a rule could not tell it from one it already wrote); the
one there is, the sweep config's fallback into a worktree's main checkout, has a patch. `ai-platform` as a whole, in a
git pathspec list or a line of an ignore file or CODEOWNERS, becomes all its parts (the four services and
`infra/deploy/ai-platform`); the two regexes that name it (the AI routing check's exemption, the affected-tests map)
have patches that do the same.

`git mv` moves a whole folder, so files git ignores (local scripts in `scripts/`, `.env` files under `deploy/`) move
with it in this checkout. Other checkouts keep theirs in the old folders after a pull: move them by hand. The root
`database/` moves file by file, so an ignored file there (`schema-live.sql`) stays where it is.

## Branches made before the move

```bash
git -c merge.directoryRenames=true merge main
```

```bash
node infra/scripts/repo-move/run.mjs rewrite && node infra/scripts/repo-move/run.mjs check
```

A file a branch added in a moved folder follows the folder; the rerun rewrites the paths the branch's own lines name.
In a conflict, take the branch's lines and let the rerun fix their paths. A generated list whose every path moved
(`component-owners.json`) shows as deleted here and changed there: drop the old file and run its generator
(`node infra/scripts/component-owners.mjs`), then the others with `--check` or by hand (`component-anchors.mjs`,
`npm run cli:manifest`, `infra/deploy/k8s/gen-routes.ts`, `infra/deploy/k8s/gen-cronjobs.ts`).
Both steps can run again at any time: only what is still old changes. If `npm run check:conventions` then asks for
`npm run cli:manifest`, run it and commit the result: a longer path in a route's comment moves where its summary is cut.
Neither step sees an old folder that no `/` follows: in a regex group (`(\.github/scripts|deploy)/`) or as a helper's
own argument (`at('scripts', 'x.mjs')`, `exists('scripts', …)`). Look for those in what the branch adds.

## Releases

The first release after the move rebuilds every image; the entry scripts sit at `infra/deploy/` inside them and the
CronJobs' commands follow. A release applies each command with its image tag, so the two never mix. Roll back by
releasing an older commit, never by changing an image tag alone, and run the scripts that exec into the controller
(cutover, `pg-managed`, rehearsal) from a checkout on the same side of the move as the live release.

## Tests

```bash
node --test scripts/repo-move/repo-move.test.mjs
```
