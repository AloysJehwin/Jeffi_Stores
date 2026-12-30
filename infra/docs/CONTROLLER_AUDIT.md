# Controller › Audit

The platform audit trail at `controller.<root>/audit`: who did what across the platform, in one timeline. It reads
the flagship database (the control plane lives in it), never a store's own database, so a store's own staff actions
stay on that store's Settings › Audit log.

## What it shows

| Source | Table | One row per |
| --- | --- | --- |
| Admin actions | `admin_audit_log` | Controller and ecom actions (wallet credits, certificates, shipment corrections, …) and store-admin actions on the flagship. |
| Sign-in security | `admin_audit_log` where `metadata.kind = 'sign_in_security'` | Sign-ins with their factors, failed second factors, enrolments, removals, step-ups, policy changes, owner resets. |
| Provisioning | `provisioning_step_events` | Each step a provisioning job ran (done, skipped, warning, failed), with its message and duration. |
| Wallet ledger | `wallet_ledger` | Each recharge, debit and adjustment on a store wallet. |
| KYC decisions | `tenant_kyc` | The latest approve/reject per store (`tenant_kyc` keeps no history). |
| Service approvals | `tenant_service_approvals` | Messaging/Documents API access decisions per store. |

Not included: tenant status changes have no history table (`tenants.status` is overwritten); the actions that change
it log to `admin_audit_log` when they do.

**Coming: controller actions.** The controller is getting its own identity (`controller_users`) and audit table
(`controller_audit_log`, keyed by the controller member) on the Team & access branch. The adapter for it is written
and tested against that DDL but disabled until both branches are merged (see "Adding a source").

Every row carries an **actor type**: **Controller** (controller members), **Store admin** (`admins`, including today's
controller owners, who sign in as admins), **Store owner** (wallet recharges) or **System** (jobs, provisioning,
wallet debits, audit rows without an admin). KYC and service decisions count as store-admin actions until reviewers
are controller members.

The store column comes from `metadata.tenantId` (or `tenant_id`, or the record when it is a tenant) for audit-log
rows, and from `tenant_id` elsewhere. Rows with none, or the flagship's NIL id, show **Platform**.

## Using it

- **Date range:** the kit's period presets and date pickers (`?from&to`). With no dates it shows the last 7 days.
- **Filters:** source (quick filter), actor type, actor, action, record type, store (value help with counts), record id, and
  free-text search over the summary, the metadata and the record id. Saved views and share links work as on other lists.
- **List:** newest first, 50 rows at a time, more appended on scroll by a server action (the URL never gets a `?page`).
  Counts stop at 10,000. IPs are masked (`203.0.x.x`, `2001:db8:85a3:x`).
- **Expand a row** to load the event in full: the field diff, its metadata, the full IP and user agent. KYC rows show
  the decision only; tax ids, addresses and phone numbers stay on the store's KYC tab.
- **Export:** the standard Export dialog, key `platform.audit` (CSV, Excel, PDF, PowerPoint; filtered rows, the rows
  loaded on screen, or everything). The masked IP is a default column; the full IP and actor email are opt-in columns.

## How it is built

| Piece | Where |
| --- | --- |
| Fields (client-safe), source and actor-type labels | `infra/shared/store-core/src/lib/filters/fields/platform-audit.ts` |
| Source adapters (one per table: list SQL, detail SQL, id parsing) | `infra/shared/store-core/src/lib/platform-audit/sources.ts` |
| The timeline (`UNION ALL` of the enabled adapters) | `infra/shared/store-core/src/lib/filters/entities/platform-audit.ts` |
| Access check | `infra/shared/store-core/src/lib/platform-audit/access.ts` |
| Export definition | `infra/shared/store-core/src/lib/export/definitions/platform.ts` |
| Page queries (first page + count, later pages, one event) | `controller-service/src/lib/audit/queries.ts` |
| Page, loaders (server actions), components | `controller-service/src/app/(controller)/controller/audit/` |

Every adapter maps its table onto the same columns (`AUDIT_COLUMNS`: id, source, time, actor type, actor, action,
record, store, summary, searchable metadata, changed fields, IP as text). Filters on those columns are pushed into each
branch, and because `source` is a constant per branch, a source filter drops whole branches from the plan. Event ids
are `<source>:<row key>` (`service:<tenant>:<service>` for service approvals); `auditEventRef()` validates them and
picks the adapter whose `detail` SQL loads the event.

The list is registered in the filter registry (`platform.audit`) so value help and saved views use the shared
`/api/admin/filters/...` routes; its export is a report definition, not the registry's automatic one, so the access
check runs while the request is in scope.

Indexes added for it (no migration; the release schema diff creates them): `idx_admin_audit_security` (sign-in
security rows by time), `idx_wallet_ledger_occurred` and `idx_provisioning_step_events_created` (time-ordered reads
across all stores).

### Adding a source

Add an adapter to `PLATFORM_AUDIT_ADAPTERS` (`list` returning `AUDIT_COLUMNS` in order, `detail`, and `parseKey` when
the row key isn't one uuid) and its label to `PLATFORM_AUDIT_SOURCES`. A test checks every adapter returns the same
number of columns and that enabled adapters match the filter's labels.

To switch on controller actions once Team & access is merged: set `CONTROLLER_AUDIT_ADAPTER.enabled = true`, add
`controller: 'Controller actions'` to `PLATFORM_AUDIT_SOURCES`, and remove the stub banner. The api-db test already
runs its SQL (merged with another source) against the `controller_audit_log` / `controller_users` DDL.

## Access

One helper, `lib/platform-audit/access.ts`, gates the page, both loaders, the entity's runner context (value help,
counts) and the export, all through `requestAuditRefusal()`: the request must be on the controller host (the
value-help and export routes are shared with the store admin), then the caller must pass. Two functions there are
the switch points for the controller's own identity:

- `auditCaller()`: who is asking. Today the admin session behind `controller_sid`; then the controller member.
- `platformAuditRefusal()`: may they read the trail. Today `controllerRefusal` (a platform administrator whose email is
  in `CONTROLLER_OWNER_EMAILS`); then `hasControllerScope(role, PLATFORM_AUDIT_SCOPE)` with `audit:read`.

Nothing else in the feature imports `controller-access` or reads the session.

## Tests

- Unit: `infra/shared/store-core/tests/lib/filters/platform-audit.test.ts`, `.../platform-audit/{sources,access}.test.ts`,
  `.../export/platform-export.test.ts`, `controller-service/tests/lib/audit/queries.test.ts`.
- UI: `controller-service/integration-tests/ui/audit/` (timeline, period, page and loaders).
- Real Postgres: `controller-service/integration-tests/api-db/platform-audit.test.ts` (`npm run test:db`) seeds one
  store with an event per source and checks the list, filters, value help, export and detail against `jeffi_test`,
  plus the controller adapter stub against its DDL in a rolled-back transaction.
