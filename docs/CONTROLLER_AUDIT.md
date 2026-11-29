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

The store column comes from `metadata.tenantId` (or `tenant_id`, or the record when it is a tenant) for audit-log
rows, and from `tenant_id` elsewhere. Rows with none, or the flagship's NIL id, show **Platform**.

## Using it

- **Date range:** the kit's period presets and date pickers (`?from&to`). With no dates it shows the last 7 days.
- **Filters:** source (quick filter), actor, action, record type, store (value help with counts), record id, and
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
| Fields (client-safe) and source labels | `packages/store-core/src/lib/filters/fields/platform-audit.ts` |
| The timeline (one `UNION ALL` root, one branch per source) | `packages/store-core/src/lib/filters/entities/platform-audit.ts` |
| Access check | `packages/store-core/src/lib/platform-audit/access.ts` |
| Export definition | `packages/store-core/src/lib/export/definitions/platform.ts` |
| Page queries (first page + count, later pages, one event) | `controller-service/src/lib/audit/queries.ts` |
| Page, loaders (server actions), components | `controller-service/src/app/(controller)/controller/audit/` |

Every branch maps its table onto the same columns (`id`, `source`, `at`, actor, action, record, store, summary,
searchable metadata, changed fields, IP). Filters on those columns are pushed into each branch, and because `source`
is a constant per branch, a source filter drops whole branches from the plan. Event ids are `<source>:<row id>`
(`service:<tenant>:<service>` for service approvals); the detail loader validates them before querying.

The list is registered in the filter registry (`platform.audit`) so value help and saved views use the shared
`/api/admin/filters/...` routes; its export is a report definition, not the registry's automatic one, so the access
check runs while the request is in scope.

Indexes added for it (no migration; the release schema diff creates them): `idx_admin_audit_security` (sign-in
security rows by time), `idx_wallet_ledger_occurred` and `idx_provisioning_step_events_created` (time-ordered reads
across all stores).

### Adding a source

Add a branch to `PLATFORM_AUDIT_BRANCHES` with the same columns in the same order, its label to
`PLATFORM_AUDIT_SOURCES`, and a `DETAIL_SQL` entry in `controller-service/src/lib/audit/queries.ts`.

## Access

`platformAuditRefusal()` is the single rule. Today it is the controller gate (`controllerRefusal`: a platform
administrator session whose email is in `CONTROLLER_OWNER_EMAILS`). `requestAuditRefusal()` adds that the request must
be on the controller host, because the value-help and export routes are shared with the store admin. The page, both
loaders, the entity's runner context (value help, counts) and the export all call it. `PLATFORM_AUDIT_SCOPE`
(`audit:read`) is where controller roles from Team & access plug in.

## Tests

- Unit: `packages/store-core/tests/lib/filters/platform-audit.test.ts`, `.../platform-audit/access.test.ts`,
  `.../export/platform-export.test.ts`, `controller-service/tests/lib/audit/queries.test.ts`.
- UI: `controller-service/integration-tests/ui/audit/` (timeline, period, page and loaders).
- Real Postgres: `controller-service/integration-tests/api-db/platform-audit.test.ts` (`npm run test:db`) seeds one
  store with an event per source and checks the list, filters, value help, export and detail against `jeffi_test`.
