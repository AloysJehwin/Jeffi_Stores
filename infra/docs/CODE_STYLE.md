# Code style and house rules

These apply to every service, for people and coding agents alike. Each section ends with what enforces it.
`[name]` is a finding of the conventions check:

```bash
npm run check:conventions          # your branch and working tree
npm run hooks:install              # optional git hooks that run it; nothing installs them for you
```

CI runs it on every pull request. An **error** fails the run; a **warning** is for the author and reviewer to act on.

## Formatting

- There is no formatter. The code is deliberately unformatted: a formatter rewrites hundreds of lines and buries the change.
- Don't run Prettier, Biome or format-on-save, and don't reformat lines you aren't changing. Match the file you are in.

Enforced by `[formatter]` (error: new formatter config, dependency or script) and `[reformat]` (warning).

## Comments and naming

- Comments are short and say why, not what. Prefer a clear name to a comment.
- React components are `PascalCase.tsx`, client components `*Client.tsx`, modules under `lib/` `kebab-case.ts`.
- No emoji in code, UI copy, emails or commit messages. Keep files under 500 lines.

Enforced by `[comments]`, `[emoji]`, `[file-size]` (warnings) and review.

## Where code goes

- A service's code stays in its folder. Code that several Next apps share is in `infra/shared/store-core`; other shared code is its own package under `infra/shared/`.
- `@/` is store-core and `@<app>/` is that app's `src`. An app never imports another app.
- AI calls go through the AI gateway clients, never a provider SDK or host.

Enforced by ESLint and `app-import-boundaries.test.ts`, and `npm run check:ai-routing` (`[ai-routing]`).

## Database

- Each table belongs to one service. Its DDL is in that service's `database/` folder: `tables/<topic>.sql`, `constraints.sql`, `foreign-keys.sql`, `indexes.sql`, `functions.sql`, `triggers.sql`, `seeds/`, `migrations/`.
- A table that only the platform database needs goes under `database/platform-only/` (same shape). `infra/docs/DATABASE.md` has the rule.
- New tables, columns and indexes edit the schema files. Don't write a migration for them.
- A new foreign key, function or trigger edits the schema files too, and goes into `infra/deploy/k8s/db/manual.sql` or a migration: the release adds only tables, columns, indexes and checks to the main database by itself. A changed function needs a migration with `CREATE OR REPLACE`.
- Migrations are only for destructive or data changes: `YYYY-MM-DD_what.sql`, a name no other service uses, safe to run twice.
- There is no root `database/` folder. A folder whose SQL needs an extension (`uuid_generate_v4`, `gin_trgm_ops`, `vector`) has an `extensions.sql` of its own; the manifest loads every one before any table.
- Apply schema only to a local database. Production changes go through the release scripts.

- A parameter used twice in one statement gets its type where it is compared: `SET status = $2, … CASE WHEN $2::varchar = 'done'`. Without it Postgres refuses the statement, and a mocked test doesn't notice.

Enforced by `[db-root]`, `[db-layout]`, `[db-migration]`, `[db-release]`, the `db-files` tests and `npm run check:sql` (every statement in the code, parsed against the schema; needs `jeffi_test`, runs in CI "API tests (real DB)").

## Admin routes and tenant data

- Every admin route and server action checks the caller. A handler that changes data needs a `:write` scope.
- A new Owner or Manager area gets a scope with a `minRole` (`ADMIN_SCOPES`), not a role check (`isPlatformOwner`): `hasScope` applies the role ceiling everywhere.
- If the check is inside a helper the route delegates to, say so in the route: `// gate: <where>`.
- Tenant data is resolved from the request context, never from client input, with no fallback to another tenant's data or credentials.

Enforced by `[admin-scope]` (a new route without a visible check, or a check removed), `admin-write-scope-audit.test.ts` (write scopes) and review.

## Tests

- Every component and every route handler has a test, or an entry on a shrink-only allowlist. Don't add entries to get a run green.
- Every route of a Fastify service is referenced by one of its tests.
- A change in behaviour comes with the test that shows it.

Enforced by `npm run check:component-tests`, `check:route-tests`, `check:service-routes` and the API test mirror (`[component-test]`, `[route-test]`).

## Generated files

Commit these in the same change as the code that moves them:

| File | Regenerate | Finding |
| --- | --- | --- |
| `infra/scripts/component-owners.json` (which apps reach each store-core file) | `node infra/scripts/component-owners.mjs` | `[owners]` |
| Admin CLI manifest (`infra/shared/cli/manifest/`) | `npm run cli:manifest` | `[cli-manifest]` |
| Component search index (`infra/shared/store-core/src/lib/admin/search/anchors.json`, `controller-service/src/lib/search/anchors.json`): titled sections and labelled fields of the kit, for the top-bar search and `#c=` links. Where no kit component reaches, mark an element `data-anchor="section"` with `data-anchor-label={t('key')}` | `npm run anchors:index` | `[anchors]` |

CI checks each in its own job.

## Tailwind

Each app scans its own `src` and `infra/shared/store-core/src/components`; every app but admin also scans `infra/shared/store-core/src/lib/site/code`. A class written only elsewhere (another store-core `lib/`, `app-shell/`, `contexts/`) gets no CSS. Put the markup in a scanned folder.

Enforced by `[tailwind]` (warning).

## Storefront theme

Storefront components read the theme, never fixed looks: colour tokens instead of white/gray/black classes, and the `ui-*` hooks on fields, buttons, cards, popovers and headings (`infra/docs/THEME_CONTRACT.md`).

Enforced by `npm run check:theme-classes` (shrink-only allowlist, CI "Test ratchets").

## Unit labels

A selling unit's label shows as typed ("Pack of 12"). Only a known area or volume code reads as a symbol (m2 → m², ft3 → ft³), through `unitSymbol()` in `@jeffi/api-contracts`: the web's `UnitLabel`/`useUnitWord`, documents and the app all use it. Never superscript a label by pattern.

Enforced by `[unit-symbol]` (error).

## Store money and dates

Store code shows money in the store's currency and times in its time zone: `getStoreFormatters()` on the server, `useStoreFormatters()` in the browser. What Jeffi Stores charges a store (wallet, plans, AI credits, messaging) stays in rupees through `formatPlatformMoney()` / `usePlatformMoney()`. No new rupee sign, `'INR'`, `'en-IN'`, `formatINR`, `Rs.`, `Asia/Kolkata` or bare `IST` in store code. `formatDate`, `formatMoney` and `createFormatters` from `@jeffi/i18n` fall back to India, so a call names its time zone or currency. A calendar day goes to `formatDate` as `'2026-12-28'` and prints as that day in every zone.

Enforced by `npm run check:store-money` and `npm run check:store-time` (`[store-money]`, `[store-time]`; shrink-only allowlists in `infra/scripts/store-locale-allowlist/`, CI "Test ratchets"). India-only code is listed in `india-only.txt` with its reason; `--prune` drops lines whose file no longer offends.

## Reading direction

Pages also read right to left. Use the classes that follow the text (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `text-start`, `text-end`, `rounded-s-`, `border-e`), or put an `rtl:` class beside one that names a side. Code that scrolls, swipes or reads arrow keys goes through `lib/shared/reading-direction.ts`; a style can multiply by `var(--forward, 1)`. Order numbers, postcodes, phone numbers and hand-built charts sit in `<Ltr>`.

Enforced by `npm run check:rtl` (`[rtl]`, a shrink-only count per file in `infra/scripts/rtl-allowlist/`; `--prune` lowers the counts of files that have fewer).

## Lists, dates and questions

Never the browser's own `<select>`, `<datalist>`, date or time field or `window.confirm`. `AdminSelect`, `TimeSelect` and `ui/DatePicker` in the admin and the controller, `ui/Select` (with `searchable` for a long list) in the shop and the owner portal, `ui/SuggestInput` for a text with suggestions, `useConfirm` and `usePrompt` for a question.

Enforced by the unit test `infra/shared/store-core/tests/lib/no-browser-controls.test.ts`.

## Names of downloaded files

A downloaded document is named by the store's rule (Site Controls › Numbers): `storeDisposition()`/`storeFileName()` on the server, `fileNameFrom(res, …)` where the browser saves it, never a name put together by hand. The check is `admin-service/tests/api/admin/settings/document-names.test.ts`.

## Phones

Below 768 px every button, field, select, tab and pager button is 32 px, as on a computer, small marks get a 44 px tap area (`hit-44`), and pages follow one order. From 768 px up nothing changes. A control takes its height from the shared classes (`control-*`, `field-*`, `h-control`); one that sizes itself gets the phone size beside it (`h-9 max-md:h-control`). The rules, the page order and the why are in `infra/docs/MOBILE_UI.md`.

Enforced by `[control-size]` (error: a shrink-only count per file in `infra/scripts/phone-controls-allowlist.json`; `node infra/scripts/phone-controls.mjs` lists and fixes, `--prune` lowers the counts). Pictures are checked with `node infra/scripts/mobile-audit.mjs`.

## Adjustable cards

Every KPI card and chart of the store admin, the staff console and the owner portal stands in a `<WidgetArea>` (`components/admin/widgets/`), so its owner can change, hide or add to it. An area's name (`orders.overview.kpis`) and its cards' React keys name saved layouts: never rename or reuse them. A page's own card reads its settings with `useOwnCard()` (`kit/own-card`); the kit's cards already do. A list gets its cards through `ListFilters cards="orders.list.kpis"`.

Enforced by `npm run check:adjustable-cards` (`[cards]`, CI "Test ratchets"; `infra/scripts/adjustable-cards-allowlist.txt` names the exceptions with their reason and only shrinks).

## Secrets

- No keys, tokens or passwords in code, files, tests, logs, commit messages or screenshots. Env files are never committed; `*.example` files hold names, not values.
- A key that reached a commit is compromised: rotate it.
- A deliberately fake value that looks real is marked `not-a-secret` on its line.

Enforced by `[secret-file]`, `[secret-text]` (errors) and review.

## Commits and pull requests

- `type(scope): subject`, with type one of `feat fix perf refactor revert docs test ci build chore`. `feat` releases a minor version.
- The pull request title follows the same form; it becomes the commit on `main`.
- Keep a change to one thing. Never bypass commit signing or hooks.

Enforced by `[commit-title]`, `[pr-title]` and the PR title workflow.

## Code maps

Each unit has a [graphify](https://github.com/safishamsi/graphify) map (`pipx install graphifyy==0.8.41`): every `<name>-service`, `infra/shared/store-core`, `packages`, `ai-platform`, and `infra` for the rest (scripts, deploy, docs, tests). A map holds the unit's code, the relations written in it and a stub for each node it reaches in another unit. CI builds every map after each push to `main` (`.github/workflows/code-map.yml`) and publishes them on branch `code-maps`, one commit replaced each time; no other branch carries a map.

```bash
npm run graphify -- query <service> "how are invoices numbered"   # that service, plus what it reaches out to
npm run graphify -- path <service> "OrderRoute" "sendInvoice"
npm run graphify -- uses "sendInvoice"                             # who uses it, from every unit
npm run graphify -- query all "who calls the wallet debit"         # every map joined
npm run graphify:fetch                                             # the maps of main, as CI last built them
```

- Ask the map before grepping: the service's first; `uses` or `query all` for anything that crosses services.
- Maps follow `main`. After a merge, `graphify:fetch`; a branch's own changes are not in them until it is merged.
- Never build maps on a laptop (a build peaks near 7 GB). On the box, `npm run graphify:update -- <service>` (or `all`) builds from one whole-repo extraction in `.graphify-build/`; `graphify -- pack` and `unpack` carry the result (infra/scripts/razer/README.md). It covers every source file git tracks or would add, never a gitignored one, with repo-relative ids; a bare `graphify update .` doesn't.
- In a single-service Jeffi-ERP repository, `graphify-out/graph.json` is written by the export from that service's map. Read it with `graphify query`; don't edit it.

Enforced by `[graphify]`: adding or changing a file under any `graphify-out/` or under `.graphify-build/` is an error; deleting one (the old common graph) is allowed.
