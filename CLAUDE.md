## Multi-tenant SaaS status

- **`infra/docs/SAAS_MULTITENANT_STATUS.md` is the authoritative status** for the multi-tenant / provisioning work. Read it before answering anything about tenants, provisioning, or `ecom.jeffistores.in`.
- The older design docs ([`infra/docs/archive/SAAS_MULTITENANT_PLAN.md`](infra/docs/archive/SAAS_MULTITENANT_PLAN.md), [`infra/docs/archive/PROVISIONING_ENGINE_PLAN.md`](infra/docs/archive/PROVISIONING_ENGINE_PLAN.md), [`infra/docs/archive/PROXY_ASG_PLAN.md`](infra/docs/archive/PROXY_ASG_PLAN.md), and `docs/MULTI_TENANT_PHASES.md`, which is gitignored and exists only in local checkouts) still describe this work as **not started** — that is false and they carry SUPERSEDED banners. Use them for design rationale only.

## Code style

- `infra/docs/CODE_STYLE.md` has the house rules (no formatter, terse comments, file placement, admin scopes, test ratchets, generated files, Tailwind scanning, secrets, commit titles, graph upkeep) and the check behind each.
- Run `npm run check:conventions` before committing. Each service has its own `CLAUDE.md` with what is specific to it.

## graphify

Every unit has its own code map (a knowledge graph with god nodes, communities and cross-file relations): each `<name>-service`, `infra/shared/store-core`, `packages`, `ai-platform`, and `infra` for everything else (scripts, deploy, docs, tests). A map holds the unit's code, the relations written in it, and a stub for each node it reaches in another unit. Maps are never committed: CI builds them after every push to `main` and publishes them on branch `code-maps`; a checkout fetches them into `<unit>/graphify-out/` (gitignored).

Rules:
- For a question about one service, first run `npm run graphify -- query <service> "<question>"` (`controller`, `storefront`, `admin`, `business`, `showcase`, `messaging`, `document`, `public-api`, `mobile`, `voice`, `ai-platform`, `store-core`, `packages`, `infra`); the first query fetches the map. `npm run graphify -- path <service> "<A>" "<B>"` for relationships, `npm run graphify -- explain <service> "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- "Who uses X" across services: `npm run graphify -- uses "<name>"` lists every relation into it from every map, by unit and file. Other questions across services: `npm run graphify -- query all "<question>"` (every map joined).
- Read `<unit>/graphify-out/GRAPH_REPORT.md` only for broad architecture review or when query/path/explain do not surface enough context.
- Maps follow `main`: after a merge, `npm run graphify:fetch` brings the new ones; a branch's own changes are not in them. Never build maps on the laptop (a build peaks near 7 GB): on the box, `npm run graphify:update -- <service>`; in CI, the Code maps workflow.
- Never commit anything under `graphify-out/` or `.graphify-build/` (the `[graphify]` check fails on it).

## Database schema

- Each table belongs to one service, and its DDL lives in that service's `<service>/database/` folder (owners listed in `infra/docs/DATABASE_OWNERSHIP.md`). There is no root `database/` folder: a folder whose SQL needs an extension has its own `extensions.sql` (`admin-service/database/extensions.sql` has all four), loaded before any table.
- Layout of `<service>/database/`: `tables/<topic>.sql` (CREATE TABLE / SEQUENCE), `constraints.sql` (PKs, UNIQUE, CHECK, defaults), `foreign-keys.sql` (loaded last), `indexes.sql`, `functions.sql` / `triggers.sql`, `seeds/`, `migrations/`. The control-plane tables sit under `controller-service/database/control-plane/` in the same shape; `legacy/` is never loaded.
- Two schema sets: the flagship DB gets every `<service>/database/` plus each `platform-only/` (and control-plane); a store tenant's DB gets the **tenant set**, `<service>/database/` without `platform-only/`. Put a table in `<service>/database/platform-only/` (same shape) when no store service uses it through the tenant pool (only the platform, or store code via `controlPlanePool()`/the flagship pool). `infra/docs/DATABASE.md` has the rule.
- `infra/scripts/db-files.mjs` is the manifest: it discovers every `database/` folder and sets the load order (extensions → tables → functions → triggers → indexes → constraints → foreign keys) for each set (`platform` = flagship, `tenant`, `control-plane`). The release scripts, CI and the controller's tenant fan-out (`controller-service/src/lib/db-files.ts`, kept equal by a test) all read through it, so a file in the right folder is picked up without being listed anywhere.
- To add a table: put `CREATE TABLE public.<name> (...)` (+ any `CREATE SEQUENCE`) in the owning service's `tables/<topic>.sql`, its PK/CHECK in that service's `constraints.sql`, its FKs in `foreign-keys.sql` and its indexes in `indexes.sql`, mirroring an existing table. **Do NOT write a migration** for new tables, columns or indexes.
- Migrations (`<service>/database/migrations/`) are only for destructive or data changes: date-prefixed (`YYYY-MM-DD_what.sql`), safe to run twice, unique basename across all services (`schema_migrations` records the basename). Delete one once it is applied everywhere. See that folder's README.
- Apply only to the LOCAL DB (port 5432); never the live RDS.

## Microservices — services split, DB unified

**Today only the services are segregated (four Next apps — controller-service for the control plane, storefront-service, admin-service and business-service for the stores, sharing `infra/shared/store-core` — plus messaging-service, document-service, public-api-service and mobile-service; the Expo app is `mobile-service/client`, built by EAS and released from the same main-merge pipeline). They ALL connect to the same DB** — `jeffi_production_ready` locally, `jeffi_stores` in prod (the control plane merges into it at go-live). Every entity (control-plane, messaging, documents, templates library, business tables) lives in that one DB. See `infra/docs/MICROSERVICES.md`.

- Do NOT create new DBs. `jeffi_control_plane`, `jeffi_messaging`, `jeffi_documents` are legacy from an earlier design and are deprecated.
- New tables for any service go in that service's `database/` folder (see Database schema above). All of them still load into the one DB, `jeffi_production_ready` locally.
- `.env` DB URLs across every service all point at the same main DB.
- Per-service DB split and per-tenant DBs come later with multi-tenancy; resolved via `infra/shared/tenancy` using the service-auth `tenant_id` claim.
- Each service is its own k8s pod: `jeffi-stores-<service>-service` for the platform, `{slug}-{storefront,admin,business,messaging,document}-service` per store tenant (public-api and mobile are shared). Releases run in GitHub Actions (`.github/workflows/ci.yml`): after approval on the `production` environment the deploy job applies production DB changes with the `infra/deploy/k8s/db/` scripts (`release-db.sh`: schema diff + migrations; tenants via the rollout's fan-out), then `release.sh --rollout-only`. From a Mac the same scripts run by hand (`infra/deploy/k8s/README.md`, Releasing). Never apply anything to the live RDS outside those scripts.
- Urgent single-app fixes skip the release: `hotfix/<app>/<slug>` PRs into the `production` branch (what is live), approved on the same `production` environment, back-merged to main automatically (`infra/docs/HOTFIX.md`). Normal work never goes there.
