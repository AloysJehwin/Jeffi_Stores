# Controller panel, one orders list, flagship as a tenant, multi-cloud stores, team access

Status: plan, 2026-11-29. Phase 1 (tracks A and B) was coded the same day; it is local on feat/feature-release and not released.

## Phase 1 status (2026-11-29)

- **Track A:**
  - `orders.external_order_id text` and `orders.is_test`, plus the backfill migration `2026-11-29_orders_external_order_id_backfill.sql`.
  - Marketplace imports get `ORD-` numbers from `newOrderNumber()` (`lib/orders/order-number.ts`).
  - The External ID shows in the list, search, sort, export and the `external_id` filter.
  - The `mp_stage` chips (New / To pack / Ready to dispatch / Shipped / Cancelled-returned) and the marketplace bulk actions (`marketplace-bulk.tsx`) are in All orders. The Marketplace tab is gone, and `?tab=marketplace` redirects there.
  - The order guard refuses storefront-only actions with 409.
  - A marketplace revenue series was added, and test orders are left out.
  - Not done: the storefront create routes still have their own `ORD-` generator.
- **Track B:**
  - Pages: controller-service `(controller)/controller/**`, rewritten from `/` on `controller.<root>`, with the shell in `controller-service/src/components/controller/`. Access is checked in `lib/auth/controller-access.ts` (`CONTROLLER_OWNER_EMAILS`).
  - URL map: `/ecom/customers/**` → `/tenants/**`; `/ecom/{instances,billing,store-status,domains,google-ads,outreach}` → same path; `/ecom/configuration` and the server/AI pricing pages → `/pricing` (`?tab=ai|messaging|message-pricing`); overrides and providers → `/providers`; `/ecom` → `/`.
  - New pages: `/approvals` and `/numbers`, plus placeholders for `/support`, `/team`, `/infrastructure` and `/audit`.
  - Old admin-host URLs answer 308.
  - Not done:
    - The Providers, flagship-numbers and platform setup-guide APIs still live in admin-service. They are reached through `/api/admin` on the controller host.
    - Email links still use the old URLs, which the 308 covers.
    - In dev, `admin_sid` is host-scoped, so sign in on `controller.localhost` needs its own login.
- **Release needs:** `CONTROLLER_OWNER_EMAILS` on the controller and admin pods (defaults to admin@jeffistores.in), and a Route 53 record `controller.jeffistores.in` → 52.172.147.62.

The founder's asks (2026-11-29):
1. All orders in one place: marketplace orders appear in Orders → All orders, distinguished only by Source. Each one gets **our own order number plus the marketplace's external order id**. Products sync with the marketplaces, and every other operation keeps working.
2. A new proprietary admin panel at **controller.jeffistores.in** holds everything that controls the platform and its tenants: the Ecom Store pages, AI pricing, number allocation, plans and pricing, the ecom owners' support tool, and team building. It uses the same authentication as the admin panel, and at first only admin@jeffistores.in can use it. The store admin (admin-service, mirrored as open source) keeps only store features and loses its flagship special cases.
3. **Jeffi Stores (the flagship) becomes a registered tenant.** It runs on Azure and every other store runs on AWS. Stores can be provisioned on either cloud.
4. **Team management:** someone joining the development team is given AWS, Azure (and GitHub, Tailscale) access from the controller, and has it taken away there.

## Where things stand (mapped 2026-11-29)

- **Orders:**
  - Marketplace orders are already rows in `orders` (`source = amazon|flipkart|myntra|ajio`, `payment_mode = 'marketplace'`), written by `upsertMarketplaceOrder` (`infra/shared/store-core/src/lib/marketplace/upsert.ts`). All orders already lists them with a Source badge.
  - Gaps:
    - Our order number *is* the marketplace id (`AMZ-<id>`, `orderNumberFor`, upsert.ts:37), and `orders` has no external id column.
    - The Orders → Marketplace tab is a second queue (`MarketplaceOrdersPanel` → `OrdersQueue`).
    - Storefront-only actions are unguarded for marketplace orders: Refund, Generate invoice (Amazon, Flipkart and Myntra invoice themselves; AJIO is the exception), payment-status, e-invoice, e-way bill, adjustments, variant change, address change, customer mail.
    - The revenue-by-source chart and the online/offline split leave marketplace out, so the total ≠ the sum.
    - The `prime`/`fulfillment` filters read the legacy `amazon_orders` table.
    - Upsert doesn't split GST into CGST/SGST/IGST.
    - There is no price sync and no Amazon rows in `marketplace_listings`.
- **Controller:**
  - controller-service already serves the Ecom Store pages (`(admin)/admin/ecom/**`, AI pricing, about 70 `api/(admin)/admin/ecom/**` routes). It does so inside the *store* sidebar (`AdminLayout`, `ADMIN_NAV` "Ecom Store" group, `platformAdminOnly`) on `admin.jeffistores.in` behind platform mTLS.
  - No `controller.` host exists, and `controller` isn't a reserved slug.
- **Platform screens still in admin-service:**
  - Settings → Providers (platform default and store picker);
  - Settings → Numbers (the flagship's numbers, NIL tenant);
  - the platform setup guide;
  - Team offering platform scopes off-tenant (`assignableScopeKeys` → `ALL_SCOPE_KEYS`).
- **Flagship:** special-cased everywhere. It is the NIL id `00000000-…` with no tenant context, it has no `tenants` row and no `tenant_infra`, its slug `platform` is reserved, and the numbers route hard-codes slug `jeffi`.
- **Provisioning:** AWS only (`lib/provisioning/aws-provider.ts`: EC2, EBS, S3, RDS). Azure exists only as infra scripts (`infra/deploy/azure/`) and as a secrets backend.
- **Team and access:**
  - No app code grants AWS or Azure access. The only grant on record is the hand-made IAM group `jeffi-developers` (2026-11-27).
  - There is no owner support tool: owners' WhatsApp to the ecom number lands in the flagship's customer support inbox (`wa_audience='ecom'`).
- **Open source:** `infra/oss/repos.json` exports `controller-service` (and store-core, which holds platform UI and libs) to the public Jeffi-ERP org.

## Track A: one orders list (Phase 1)

- **Schema** (DDL in `admin-service/database/`, no migration):
  - `orders.external_order_id varchar(100)`, with a partial unique index on `(source, external_order_id)`.
  - `orders.is_test boolean default false`, so mock marketplace orders stay out of revenue.
- **Numbering:**
  - New marketplace orders get our own number from the storefront scheme. The marketplace id goes to `external_order_id`.
  - Upsert adopts an existing order by `(source, external_order_id)`, falling back to the old `AMZ-…` number for orders imported before the change.
  - Existing orders keep their numbers (invoices, labels and settlements reference them). A data migration backfills `external_order_id` from `marketplace_orders`.
- **All orders:**
  - An External ID column (under the order number on narrow screens), searchable, exportable and sortable.
  - Channel and fulfilment filters read `marketplace_orders` (`logistics`, Prime) instead of `amazon_orders`.
  - The queue's buckets become saved views (New, To pack, Ready to dispatch, Shipped). Its bulk actions (accept, pack, labels, manifest) join the All orders bulk bar when the selection is marketplace orders.
  - "Create test order" moves to each channel's settings.
  - **The Marketplace tab is removed.** Old links redirect to All orders filtered by marketplace.
- **Order detail:**
  - The header shows the channel badge, external id, marketplace status and the settlement once matched.
  - Storefront-only actions are hidden in the UI **and refused on the server** (`order-guard.ts`) for marketplace orders: refund, invoice (except AJIO), payment-status, e-invoice, e-way bill, adjustments, variant change, address change, customer mail, and the storefront cancel/return reviews.
  - `MarketplaceFulfilmentCard` stays the action surface.
- **Totals:**
  - Marketplace becomes its own series in revenue by source. The dashboard's channel split includes it, so the parts add up to the total.
  - Test orders are excluded everywhere.
- **GST:** upsert splits tax into CGST/SGST/IGST from the ship-to state. GSTR-1 reports marketplace supplies under the e-commerce operator's GSTIN (TCS section), not as our own B2C invoices.
- **Product sync** (Phase 2 of this track):
  - a price method on the adapter interface and price push;
  - Amazon listings moved into `marketplace_listings`;
  - a "pull listings" import that lists the marketplace SKUs we don't map yet, then maps each to a product or creates one.
  - Stock push already exists for every channel.

## Track B: controller.jeffistores.in (Phase 1 is the shell and the moves)

- **Host and routing:**
  - A new host class `platform-controller` in `ROUTES` (`service-routing.ts`) for `controller.<root>` → controller-service, behind the same platform mTLS as `admin.<root>` (`gen-routes.ts`, `30-edge.yaml`). `controller` is added to `RESERVED_LABELS`.
  - Locally: `controller.localhost:<port>` through the dev router.
  - Live: a Route 53 record pointing at the Azure core (52.172.147.62). The wildcard cert covers it.
- **Auth:**
  - The same admin login (email OTP + TOTP + platform client certificate).
  - Phase 1 reuses the platform admin session (`admin_sid`, issued for `.jeffistores.in`) and refuses any session that is tenant-scoped, isn't `administrator`, or whose email isn't in `CONTROLLER_OWNER_EMAILS` (default admin@jeffistores.in).
  - A host-only controller cookie with its own sign-in page comes with Track E, so a store-admin session can never be replayed there. Platform team roles come in Track E too.
- **Shell:** a `ControllerLayout` of its own, not the store sidebar, with these groups:
  - Overview
  - Tenants (stores, workspaces, the flagship)
  - Approvals (KYC, services)
  - Billing (subscriptions, wallet, platform invoices)
  - Pricing (server, AI, messaging add-on, message prices, domains)
  - Numbers (every tenant's senders, the flagship's included)
  - Providers (the platform default)
  - Outreach
  - Support
  - Team & access
  - Infrastructure (clouds, nodes, provisioning)
  - Audit
- **Moves:**
  - The existing `(admin)/admin/ecom/**`, `settings/ai-pricing`, the Providers platform default and the flagship numbers become controller pages. Old URLs on `admin.` answer 308 to the controller for one release, then go away.
  - The "Ecom Store" group, AI Pricing, the platform Providers default, flagship numbers and the platform setup guide leave the store sidebar and the global-search registry.
  - Team in the store admin stops offering platform scopes.
- **Later** (Phase 6, OSS split): platform-only components and libs move out of store-core into controller-service, so the mirrored store-core no longer carries them.

## Track C: the flagship as a registered tenant (Phase 2)

- **The row:** a `tenants` row with **id = the NIL uuid** that every flagship code path already uses, slug `jeffi`, plan Enterprise, billing-exempt, `kind = 'flagship'` (new column; stores are `kind = 'store'`), `cloud = 'azure'`. Plus a `tenant_infra` row describing the Azure core: namespace `jeffi`, `flagship-postgres`, the Azure blob and S3 media.
- **The risk is every loop over `tenants`:** the schema fan-out, migrations, crons, billing renewals, the reconcile and provisioning workers, ad-free renewals and metrics.
  - Each one is audited and filtered to `kind = 'store'` **before** the row is inserted.
  - A test enumerates `FROM tenants` queries and fails on an unfiltered one in a fan-out path.
- **What changes:** the controller lists the flagship beside the stores, and numbers, wallet/AI usage, providers and support use the same per-tenant screens. `isFlagship` branches then shrink one area at a time (numbers first, then providers, then AI charging display).

## Track D: stores on AWS or Azure (Phase 5)

- **Model:**
  - `tenant_infra.cloud` (`aws`|`azure`) and `region`. The cloud is picked by the administrator at approval (default AWS); owners see one price.
  - Azure compute prices come from the public Azure retail prices API into `compute_prices` (with a `cloud` column).
- **Providers:** split the provisioning provider into compute (EC2 node vs Azure VM joining the same k3s over Tailscale), disk (EBS vs managed disk for on-node Postgres), media storage (S3 vs a Blob container) and dedicated database (RDS vs, while Flexible Server is unavailable to us in Central India, none: on-node only on Azure). DNS stays in Route 53.
- **Edge:** an Azure store's hosts get records pointing at the Azure ingress, so its traffic never hairpins through the AWS edge. AWS stores keep the wildcard and the AWS tenant edge.
- **Identity:** the controller uses its Azure workload identity, with a role scoped to one resource group for stores (`jeffi-stores-cin`).
- **Founder steps:** the role assignment, and one paid test store on Azure.

## Track E: team and cloud access (Phase 3)

Status 2026-11-29: coded (local, not released). The controller has its own identity, onboarding, profile, sessions and
audit (no link to store admins), role-scoped access, invites, offboarding and the grant workflow; AWS is implemented on
the IAM SDK, Azure/GitHub/Tailscale report not configured. See `infra/docs/CONTROLLER_TEAM_ACCESS.md`. Roles are
administrator, manager, developer, finance, support, viewer (the "owner/admin" pair below became administrator/manager).

- **Members:** `platform_members` (email, role `owner|admin|developer|support|finance|viewer`, status, invited_by, expires_at), with controller scopes per role. Invite by email; sign-in is the admin login plus a platform client certificate.
- **Grants:** `access_grants` (member, connector, target such as an AWS group or Azure role, state `requested → approved → active → revoking → revoked`, expires_at, approved_by, audit).
  - The owner approves each grant with a TOTP step-up.
  - Grants expire on their own (daily cron), and offboarding revokes everything in one action.
- **Connectors**, each with its own least-privilege credential and an allowlist of grantable targets (nothing admin-level is grantable from the panel):
  - **AWS:** IAM users under path `/jeffi/team/`, added to allowlisted groups (`jeffi-developers`, read-only, ops), with a required permissions boundary.
    - The controller's role may only create and delete users under that path and add or remove them from those groups.
    - The first console password is emailed straight to the member via SES with reset-on-first-login. It is never shown in the panel. No access keys are made.
  - **Azure:** a Microsoft Graph B2B invitation (Microsoft emails the member), plus role assignments limited by an ABAC condition to allowlisted roles at allowlisted scopes (Reader on `jeffi-prod-cin`, Key Vault Secrets User on a developer vault).
  - **GitHub:** team membership through a GitHub App (members:write).
  - **Tailscale:** a tailnet invite with a tag.
- **Founder steps:** create the connector identities (an AWS role, Entra admin consent for `User.Invite.All`, an ABAC-conditioned User Access Administrator, a GitHub App permission, a Tailscale API key into Key Vault).

## Track F: support tool for ecom.jeffistores.in owners (Phase 4)

- **Inbox:** owner conversations move out of the flagship's customer inbox into a controller inbox keyed by owner and tenant. Sources: the ecom WhatsApp number, email, and a Help chat in the ecom dashboard. It has assignment, status, canned replies and AI drafts through the gateway.
- **Tenant 360:** provisioning timeline and retries, pod and store health, plan and billing, wallet (credits with a reason, audited), KYC, numbers and recent messages, plus actions (resend emails, retry a step, extend a trial).
- **View as owner:** a read-only owner-portal view with an audit banner. Access to a store's admin needs the owner's consent toggle.

## Phase 6: code split

- Founder, 2026-11-29: **controller-service stays in the public Jeffi-ERP mirror.** The goal is separation, not secrecy: the store admin carries no platform screens or flagship special cases.
- Move platform-only components and libs out of store-core into controller-service, so the store apps stop shipping them.

## Founder decisions (2026-11-29)

- controller-service stays mirrored publicly (see Phase 6).
- The administrator picks a store's cloud at approval, defaulting to AWS. Owners never choose.
- AWS team access uses IAM users plus allowlisted groups under `/jeffi/team/` with a permissions boundary. The first password is emailed to the member and never shown. IAM Identity Center is not used.

## Order of work

| Phase | Work | Needs the founder |
|---|---|---|
| 1 | A (one orders list) and B (controller shell + moves), in parallel | The Route 53 record for `controller.` at release |
| 2 | C (flagship row, fan-out audit first), A's product sync | — |
| 3 | E members and roles, then connectors | Connector identities |
| 4 | F support tool | — |
| 5 | D Azure provisioning | Azure role, one test store |
| 6 | Code split (platform code out of store-core) | — |
