# Jeffi Stores with a database of its own

Plan, 29 Dec 2026. Nothing here is built.

**Founder, 29 Dec: not now.** Jeffi Stores stays on the core and in the one database (layout A). Only the managed
Postgres move goes ahead, then the core goes to 16 GB (`infra/deploy/azure/postgres/README.md`, "The 16 GB core"). The
plan is kept for later: the layout (B, C, D or E below), the four points under "To decide" and when stay open.

## Why

The founder's wish (29 Dec): Jeffi Stores runs exactly like every other store, with its store data in a database of
its own, apart from the controller's. Today one database (`jeffi_stores` in production) holds the control plane, the
platform-only tables and Jeffi Stores' store tables. Every other store already has a database of its own with the
tenant set.

## Today

- `infra/shared/tenancy/src/db.ts:7`: a query uses `platformPool()` (`DATABASE_URL`, the main database) in platform
  scope, else `tenantPool(tenant)`, built from the store's `tenant_infra` row. store-core does the same in
  `getPool()` (`infra/shared/store-core/src/lib/shared/db.ts:175-183`): no store context, the default pool.
- `infra/shared/tenancy/src/registry.ts:14`: `toCtx()` gives `kind = 'flagship'` no store context; `pools.ts`: "The
  platform store has no tenant_infra". store-core's lookups take `t.kind = 'store'` only
  (`infra/shared/store-core/src/lib/tenant-registry/host-resolution.ts:127,215`).
- The root domain and the reserved labels (`admin`, `business`, `www`, `invoice`, …) give no slug
  (`host-resolution.ts:63,74`, `infra/shared/tenancy/src/hosts.ts:20,25`), so Jeffi Stores' own hosts run in platform
  scope.

So platform scope means two things at once: the platform itself (controller, outreach, billing, overviews) and the
Jeffi Stores store. The split separates them.

Schema sets (`infra/scripts/db-files.mjs`), counted from the `CREATE TABLE` statements on 29 Dec: tenant set 374 tables,
platform-only 69, control plane 97. The main database has all three; a store's database has the tenant set.

## The switch is one row

Jeffi Stores gets a `tenant_infra` row like any store, and the code reads it:

- a row with `rds_endpoint`: Jeffi Stores runs in tenant scope on its own database;
- no row (today): platform scope, as now.

The code change ships dark, the move writes the row, going back deletes it.

## Code changes

An audit of 29 Dec read every place that names the flagship (`kind === 'flagship'`, `isFlagship`, `FLAGSHIP_TENANT`,
`flagshipTenant`, `PLATFORM_TENANT_ID`: 445 lines in 164 files) and every place that picks platform scope without
naming it (`runAsPlatform`, `ctx ? runWithTenantContext(ctx, fn) : fn()`, host and cron routing, webhooks).

**Must change: 48 files**, 7 of which only lose a dead branch.

| Area | Files (lines) | What changes |
| --- | --- | --- |
| Hosts, lookups, pools (9) | tenancy `registry.ts:14`, `db.ts:7`, `context.ts:24,35-37`, `hosts.ts:1-4,20,25`, `pools.ts:88-94`; store-core `tenant-registry/shared.ts:24-48`, `tenant-registry/host-resolution.ts:63,74,127,158-179,215,219`, `middleware.ts:360-377`, `lib/shared/db.ts:175-183` | One reserved list holds both kinds of hosts today. Split it: Jeffi Stores' hosts (the root, `www`, `admin`, `business`, `invoice`, `quotation`, `purchaseorder`; `forms` and `vault` to check) resolve to slug `platform`; the platform's (`controller`, `ecom`, `certificate`, `public`, `site-*`, `api`, `app`, `mail`, `static`, `assets`, `cdn`) stay platform scope. The lookups accept kind `flagship` once it has `tenant_infra`, `toCtx()` gives it a context, and `platformPool()` then serves the platform alone. |
| Payments (4) | store-core `payments/webhook-tenant.ts:71-73,127,133`, `payments/upi/service.ts:72`, `payments/upi/webhook.ts:52,123`, `payments/razorpay-events/settlements.ts:31` | `flagshipScope()` carries Jeffi Stores' context instead of none. The UPI marker `cp` stands for wallet top-ups (main database) and Jeffi Stores' orders alike: give the orders a marker of their own, and keep `cp` and an empty marker working for payments started before the switch. Settlements: see "To decide". |
| Messaging (6) | messaging `src/pools.ts:8`, `src/templates-v2.ts:8-12,108,138`, `src/wa-library.ts:155`, `src/wa-approval.ts:301-303`, `scripts/backfill-legacy-wa-to-v2.ts:37-38`, `scripts/wa-brand-token.ts:78-79` | The flagship id owns both the standard library and Jeffi Stores' own templates. The controller's master (the `standards` claim, `server.ts:274`) keeps the main database; Jeffi Stores' admin gets its own database as the tenant pool and the main one as the platform pool, as any store does. |
| Inbound messages and mail (7) | controller `lib/messaging/inbound-number.ts:19`, `lib/messaging/meta-webhook.ts:47-49`, `webhooks/twilio/route.ts:52-56`, `webhooks/aws-messaging/route.ts:51-53,112-130`, `webhooks/ses-inbound/route.ts:86-91`, `lib/admin-agent/whatsapp.ts:78,106`; document `src/lib/reply-context.ts:46` | Today a message to any of the flagship's numbers runs with no context. Split by number and audience: the platform's numbers (ecom, Team, outreach) stay platform scope, the shoppers' number goes to Jeffi Stores. |
| Cron (4) | `infra/deploy/k8s-cron.mjs:7`, controller `cron/fanout/route.ts:64`, `lib/cron/targets.ts:12`; admin `admin/cron/trigger/route.ts:66-71` | Every CronJob calls with `Host: jeffistores.in`, and the 31 platform-only jobs run on the root host. Once the root is Jeffi Stores they would run in its context: send them with the controller's host. The admin's buttons for platform jobs move to the controller. Store jobs already reach Jeffi Stores first through the root host and keep doing so. |
| Single places (11) | controller `lib/tenant-migrations.ts:72`, `internal/tenants/[id]/reseed-settings/route.ts:48`, `lib/outreach/agent/store/context.ts:8-12`, `internal/import/worker/route.ts:39-42,97-99`, `lib/auth/cert-mobile.ts:32-34`; admin `data-source/google/disconnect/route.ts:43`, `data-source/google/reconcile/route.ts:118`, `cron/publish-social-posts/route.ts:23-32`; document `src/shim.ts:18-29`, `src/tenant/public.tsx:40-41,62`; mobile `src/server.ts:28-32` | The schema and migration fan-out and the settings reseed select `kind = 'store'`: add Jeffi Stores. The outreach shop (`withFlagshipStore`), the import worker, the Google data source, social posts and documents run Jeffi Stores' work with no context: give it its context. The mobile server reads `gallery_images`, `site_settings` and `users` straight from `DATABASE_URL`: read them through Jeffi Stores' pool. |
| Dead branches (7) | store-core `enquiries/receive.ts:99`, `marketplace/ebay/webhook.ts:45`, `marketplace/push-handler.ts:179`, `shipping/providers/shiprocket-webhook.ts:97-101`, `shipping/providers/generic/webhook.ts:91-95`, `replies/context.ts:62-63`; controller `webhooks/twilio/status/route.ts:59-61` | Right by themselves once the hosts and lookups accept Jeffi Stores; the "no context" branch goes. |

**May stay: the other 304 lines that name the flagship.** They are account properties, not a choice of database
(`infra/docs/plans/FLAGSHIP_AS_TENANT_PLAN.md`):

- guards that keep provisioning, teardown, suspension, DNS, compute and plan changes away from it;
- billing: the unlimited wallet, billed like any store;
- the central accounts it uses: payments, couriers, messaging numbers;
- the flagship id as the platform's identity in tokens (public-api, voice);
- control-plane reports that leave it out;
- labels and lists.

Showcase, voice and public-api need no change. Of the 72 places that pick platform scope today, 23 become right by
themselves once the hosts and lookups accept Jeffi Stores; the ones that need code are in the table above.

## Tables that hold rows of both

The platform keeps some of its own rows in tenant-set tables of the main database. Platform services that use
tenant-set tables (a scan of `src` for `FROM`/`JOIN`/`INTO`/`UPDATE`, 29 Dec): controller 53 tables, documents 53,
messaging 11, mobile 3. Documents renders store documents only, so its rows are all the store's. The tables with both
kinds of rows, and what tells them apart:

| Tables | The platform's rows | Jeffi Stores' rows | Split by |
| --- | --- | --- | --- |
| `workflows`, `workflow_*` | outreach and platform workflows (the controller reads them through `controlPlanePool()`) | the store's workflows | `workflows.scope` (`outreach`, `platform` / `store`) |
| `template_family`, `template`, `template_variant`, `template_version` | the standard library | its own templates | `template_family.flagship_only` (`messaging-service/database/tables/messaging.sql:18`) |
| `message_logs`, `email_logs`, `email_campaign_logs` | sends to owners and leads | sends to shoppers | `kind`, `entity_type` |
| `ai_usage` | outreach calls, studio, Showcase builder | the store's AI features | `feature` |
| `support_sessions`, `support_messages` | owners' support (`tenant_id` = their store) | shoppers' support | `support_sessions.tenant_id`, `wa_audience` |
| `admins`, `auth_sessions`, `admin_*` | the controller's staff, who sign in against the main database | the store's staff | copied to both, then two lists (see "To decide") |
| `users` | staff behind `admins.user_id`, outreach contacts | shoppers (`user_type` `customer`, `business`) | `user_type` and `admins.user_id` |
| `site_settings` | the switches the platform's own sends obey today (the flagship's Site Controls) | the store's settings and switches | copied to both (see "To decide") |
| `wa_meta_templates`, `sms_dlt`, `sms_dlt_template` | the platform's WhatsApp and SMS approvals | none | stay |
| `schema_migrations` | both | both | copied |

Everything else in the tenant set (catalogue, carts, orders, payments, invoices, quotations, purchase orders,
inventory, warehouses, content) is Jeffi Stores' alone and moves whole. Each rule needs a look at the feature that
writes the rows; the copy checks every rule against row counts.

## Other changes

- **Release:** `release-db.sh --tenants` fans out to the stores `controller-service/src/lib/tenant-migrations.ts:72`
  selects (above): with Jeffi Stores added, its database gets the tenant set like any store. `--flagship` stays as
  it is for the main database.
- **Backups:** the 4-hourly job dumps one database (`infra/deploy/k8s/overlays/azure/postgres.yaml:241`; after the managed
  move it dumps the managed server): add Jeffi Stores' database. On the managed server Azure's own backups cover every
  database on it.
- **Files:** Jeffi Stores' `tenant_infra.s3_bucket` names today's bucket. With no tenant the code uses the default
  bucket (`infra/shared/store-core/src/lib/shared/s3.ts:30-37`); another name would lose every file key.
- **Connections:** pool sizes stay (`DB_POOL_MAX`, 15 by default; the control-plane pool 3). Jeffi Stores' requests
  move from the platform pool to a store pool on the same server, so the count moves rather than grows. Even if each
  of the 11 pods that serve Jeffi Stores (storefront, admin, business and controller 2 each; documents, messaging and
  mobile 1 each) opened a full second pool, 165 on top of today's peak of about 315 stays well under the managed
  server's 844.
- **Database login:** with `iam_auth` false a store's pool signs in as `tenant_infra.rds_user` with the password at
  `db_secret_ref` (`infra/shared/tenancy/src/pools.ts:146`): a role of its own that owns only the new database, its
  secret `jeffi/tenant-db/platform` (Key Vault: `jeffi-tenant-db-platform`) put in Key Vault and AWS Secrets Manager
  at once.
- **Certificates:** Jeffi Stores' pool checks the managed server's certificate against the Azure roots
  (`azure-db-roots`), as the platform pool does: `TENANT_DB_SSL` and `TENANT_DB_SSL_CA` on the services that serve
  it, with a bundle that the other stores' databases pass too.
- **Closed while moving:** a store that is `migrating` gets no context (`toCtx()`), and store-core's `getPool()`
  (`infra/shared/store-core/src/lib/shared/db.ts:169`) answers such a store's requests with a 503
  (`TenantUnavailableError`), never the platform database. Jeffi Stores' hosts must take that path like any store's,
  or orders placed during the copy land in the old rows. The same for platform work done for Jeffi Stores (support
  inbox, outreach shop, documents, cron jobs): it waits or fails, never writes to the platform pool.
- **Tests:** the static scope audits and route ratchets (`infra/docs/CODE_STYLE.md`) need Jeffi Stores in tenant scope.

## The move

`moveDatabase()` in `controller-service/src/lib/provisioning/compute-reconcile.ts` can't run for Jeffi Stores: the
server-side guards keep compute changes away from the flagship, and its targets are AWS ones (a dedicated RDS, a
store server, a shared host). The move is a script beside `infra/deploy/azure/pg-managed/` with the same steps
(`instance_state = 'migrating'`, a 90 s drain for the 60 s store cache, copy, switch `tenant_infra`, restart). The
copy takes the tenant-set tables only and splits the shared ones.

1. **Ahead:** the code change released dark (no row: nothing changes). The new database made with the tenant set and
   its login.
2. **Rehearsal:** the newest backup copied into a scratch database, the split applied, the counts compared. Nothing
   down.
3. **Close:** Jeffi Stores alone goes `migrating`; its hosts answer 503. The controller, the platform and the other
   stores keep running. 90 s drain.
4. **Copy:** dump the tenant-set tables of the main database, restore them into the new one in one transaction, apply
   the split, compare counts.
5. **Switch:** write Jeffi Stores' `tenant_infra` row; restart storefront, admin, business, documents, messaging and
   mobile.
6. **Check, then reopen.**
7. **Guard the old rows:** in the main database, take the app roles' write rights on the tables that are Jeffi
   Stores' alone, so a missed path fails instead of writing to the old rows. Watch their read counters
   (`pg_stat_user_tables`) for 14 days: a read shows a missed path.
8. **After 14 days:** delete Jeffi Stores' rows from the main database. Until then they are the way back.

Jeffi Stores is closed for about 10 to 15 minutes; nothing else stops. For scale: the Azure move's rehearsal dumped the
whole database (165 MB) in 31 s and restored it in 322 s (`infra/deploy/azure/rehearsal/README.md`), and the store tables
are most of it.

**Way back:** before reopening, delete the row: Jeffi Stores is on the platform pool again and nothing is lost. After
reopening, copy the rows written since back first (as `infra/deploy/azure/pg-managed/back.sh` does for the managed move),
give the write rights back, then delete the row.

## Layouts and cost

Prices: Azure's retail list for Central India (25 Dec 2026) and our AWS price table (`compute_prices` in
`controller-service/database/seeds/seed-plans.sql`), at about ₹93 to the dollar.

| Layout | Extra a month | Note |
| --- | --- | --- |
| A. One database (today, and the managed Postgres move) | ₹0 | platform scope stays two things |
| B. A second database on the same managed server | ₹0: Azure bills the server, not databases | **recommended**; on the Azure credit |
| C. A second managed server | about ₹17,800 (a second `Standard_D2ds_v5` like the first; Central India offers us nothing smaller) | isolation that today's load doesn't need (the database averages about a third of a vCPU) |
| D. Its own store server, like a paying store | AWS, paid in cash: about ₹2,900 (t4g.medium) to ₹5,100 (t4g.large) with disk and address | store servers run in us-east-1, half a world from shoppers in India and from the control plane on the Azure core; also lifts the rule that nothing is provisioned for the flagship |
| E. Its own Azure server for the shop, the database as B (or C) | about ₹3,960 for the server; the core shrinks by ₹1,940, then ₹4,097 | below, "Jeffi Stores on its own Azure server" |

The code work is the same for B, C and D; D adds provisioning Jeffi Stores as a store and moving its hosts to the AWS
edge. B becomes C later by the same move with another endpoint.

## Jeffi Stores on its own Azure server (layout E)

The founder's idea (29 Dec): Jeffi Stores as a tenant on Azure with a server and a managed database of its own, so the
core keeps only the platform (the controller with the ecom portal, which are one app:
`infra/shared/store-core/src/lib/service-routing.ts:9`) and shrinks. Measured and priced on 29 Dec; nothing built.

**Azure provisioning today.**
- Built: the core, its network, Key Vault and backups (`infra/deploy/azure/`); the managed Postgres, ready to create
  (`infra/deploy/azure/postgres/`); one k3s cluster across both clouds, AWS nodes joining the Azure core over Tailscale
  (`infra/shared/store-core/src/lib/k8s/node-user-data.ts`); in the controller, `tenants.cloud` (only Jeffi Stores' row
  says `azure`), the Infrastructure page's nodes and Azure costs, and Azure team access.
- Not built (Track D of `infra/docs/plans/CONTROLLER_PANEL_PLAN.md`, phase 5): the provisioning engine has an AWS provider
  (EC2, EBS, S3, RDS, Route 53) and a stub only (`controller-service/src/lib/provisioning/index.ts`), `compute_prices`
  holds AWS prices only, and a node's join reads its token from AWS Secrets Manager.
- The controller never provisions Jeffi Stores (`kind = 'flagship'`), so its server is built like the core, with Bicep
  and cloud-init. Track D is not needed for it.

**What the core runs** (29 Dec, 09:00 IST, `kubectl top`; the cluster has two nodes, the core and the AWS edge, and no
store has pods of its own):

| Part | Memory in use | CPU requested |
| --- | --- | --- |
| The shop: storefront, admin, business (2 pods each) | 1.9 GiB | 0.34 vCPU |
| Messaging, documents | 0.3 GiB | 0.10 vCPU |
| The platform: controller, AI gateway, voice, Showcase, public API, mobile, Redis | 2.6 GiB | 1.00 vCPU |
| The database pod | 2.3 GiB | 0.50 vCPU |
| Monitoring, system, cert-manager | 3.7 GiB | 0.43 vCPU |
| k3s, containerd, the OS | about 3.2 GiB | |
| **The node** | **14.0 of 31.3 GiB** | **2.37 of 4 vCPU** |

**What moves: the shop.** Messaging and documents serve the platform too (the controller sends through them), so they
stay on the core until Jeffi Stores has its own database; then it gets pods of its own for them, pinned to it, as
every store's workload has.

**The core afterwards** (the database managed, the shop moved): about 9.8 GiB in use, about 10.5 GiB at the week's
peaks, 1.53 vCPU requested.
- `D4ps_v6` (4 vCPU, 16 GiB) fits at once, about 3 GiB under the 85% line.
- `E2ps_v6` (2 vCPU, 16 GiB) fits the memory and the requests (1.6 allowed; 1.23 with the AI gateway asking 0.05 a
  pod), but the peaks at :00 and :30 are the cron jobs' pods, which stay on the core: `E2ps_v6` after the cron change.

**Jeffi Stores' server:** `Standard_D2ps_v6` (2 vCPU, 8 GiB, Arm like the core, so the same images run).
- Load: the shop's 1.9 GiB, about 0.8 GiB for k3s and the OS, about 4 GiB during a release, under the 6.8 GiB line.
- Open to our subscription without a zone, as the core is (`az vm list-skus`, 29 Dec). `D2pls_v6` (4 GiB) is closed to
  us in Central India, and `B2pls_v2` (4 GiB, burstable) is too tight for a release.
- Labelled like a store's own server (`jeffi.io/role=dedicated`, `jeffi.io/tenant=platform`, the same taint).
- It joins as an agent over Tailscale, so the AWS edge reaches its pods too.
- It has its own public IP and Traefik (as the AWS edge has, `infra/deploy/k8s/edge/traefik-edge.yaml`) for Jeffi Stores'
  hosts, plus a CoreDNS and a Redis of its own. The shop then keeps selling while the core restarts or is resized.
  While the core is down it can't be rescheduled, and calls to the platform (AI, messages) wait.

**Prices** (Azure's retail list for Central India, 29 Dec, at ₹92.9 to the dollar):

| Item | A month |
| --- | --- |
| Jeffi Stores' server, `D2ps_v6` | ₹3,134 ($33.73) |
| Its disk, 64 GiB Standard SSD (E6) | ₹490 |
| Its public IP | ₹339 |
| **Jeffi Stores' server, all in** | **₹3,963** |
| The core: `E4ps_v6` (today), `D4ps_v6`, `E2ps_v6` | ₹8,206, ₹6,266, ₹4,110 |
| A managed Postgres server (`D2ds_v5`, 64 GB) | about ₹17,800 |

**A month in all, with the managed Postgres move:**

| Layout | Core | Jeffi Stores' server | Databases | Total |
| --- | --- | --- | --- | --- |
| One core (the current plan) | ₹8,206; ₹6,266 after 3 to 4 weeks | | ₹17,800 | ₹26,006; then ₹24,066 |
| E with B (its database on the shared managed server) | ₹6,266; ₹4,110 after the cron change | ₹3,963 | ₹17,800 | ₹28,029; then ₹25,873 |
| E with C (a managed server of its own) | the same | ₹3,963 | ₹35,600 | ₹45,829; then ₹43,673 |

E with B costs about ₹1,800 to ₹2,000 a month more than one core, and once the core is `E2ps_v6` about the same as
today's core with the managed database. C doubles the database bill for isolation the load doesn't need. A second
node also pulls the images from ECR: a little more AWS traffic, a few hundred rupees a month at most.

**What it takes:** no application code while the shop's pods stay unpinned (they serve by host, as today).
- A Bicep module for the server (from `infra/deploy/azure/modules/core-vm.bicep`) and cloud-init that joins k3s as an agent.
  The join token comes from Key Vault through the server's managed identity (the AWS join reads Secrets Manager).
- In the Azure overlay, the shop's three Deployments move to the new node, with Traefik, CoreDNS and Redis there.
  In Route 53, `admin`, `business` and `origin` (CloudFront's origin for the root and `www`) point to its IP.
- Then `core-resize.sh Standard_D4ps_v6`.
- About 3 to 4 days. Nothing goes down: the shop's pods roll over (two of each), and DNS moves on a short TTL.
- Pinning the shop to Jeffi Stores (`SERVICE_TENANT_SLUG`), and its own messaging and documents, need it to have a
  store context: that is the database work above (about 11 days for B).
- The founder: yes to the server's price and its region (Central India, as the core).

## To decide

1. **Layout:** B, C, D or E.
2. **Staff:** the controller signs in against `admins` and `auth_sessions` in the main database. After the move they
   are two lists: the controller's staff in the main database, the store's staff in its own. Proposed: copy every
   member to both at the move, then each side manages its own.
3. **Switches:** the platform's sends to owners and leads obey the flagship's Site Controls today. Proposed: the main
   database keeps its copy of `site_settings` as the platform's switches, set from the controller.
4. **Money on the platform's accounts:** the platform's Razorpay and PhonePe accounts take wallet top-ups and Jeffi
   Stores' orders alike. Settlement days (`razorpay-events/settlements.ts:31`) and bank alerts for `platform`
   (`webhooks/ses-inbound/route.ts:100-110`) need a rule. Proposed: they go to Jeffi Stores' database, where its
   orders are, and wallet top-ups stay recognised by their own marker as today.

## Effort

In working days, for B:

| Part | Days |
| --- | --- |
| Hosts, lookups and pools, with the dead branches | 1.5 |
| Payments | 1.5 |
| Messaging | 1.5 |
| Inbound messages and mail | 1.5 |
| Cron | 0.5 |
| Single places | 1.5 |
| Move script: copy, split, counts, switch, guard, way back; login, secrets, backup, certificate settings | 2 |
| Rehearsal on a backup copy, and its fixes | 1 |
| **Total** | **about 11** |

The code splits into three parts with no file in common (store-core and tenancy; messaging, documents and mobile;
controller, admin and cron), so with three sessions at once it is about a week from start to the move. C adds half a
day; D adds 3 to 5 days.

## Order

1. The managed Postgres move (`infra/deploy/azure/postgres/README.md`), one change at a time.
2. For E: Jeffi Stores' server and the shop's move once the switch has settled, then the core to `D4ps_v6`.
3. The four decisions above.
4. The code change, released dark, after the folder move of the 28 Dec round, so the same files aren't worked on
   twice.
5. The rehearsal, then the move on a quiet night. For E, the shop is then pinned to Jeffi Stores, with messaging and
   documents of its own.
6. For E: the core to `E2ps_v6` after the cron change.
