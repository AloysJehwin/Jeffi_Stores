# SaaS Multi-Tenant Foundation — Status Summary
_Last updated: 2027-01-02_

Branch: `feat/multitenant-foundation` → **PR #425** (open, do NOT merge until instructed)

> **This is the authoritative status doc for the multi-tenant effort.** It SUPERSEDES the
> earlier design docs, which were written before any code existed and still describe the work
> as unstarted:
> `archive/SAAS_MULTITENANT_PLAN.md` ("No code written yet"), `MULTI_TENANT_PHASES.md` (local
> only, not checked in; Phases 0–5 "not started"), `archive/PROVISIONING_ENGINE_PLAN.md` ("Design
> for review, no code"), `archive/PROXY_ASG_PLAN.md` (flags `/api/health` debt that is already fixed — readiness now lives at
> `/api/ready`). Read those for *design rationale only*; trust this file for current state.

---

## Service pods and go-live (2026-10-14)

- The Next app is split (2026-10-30) into `controller-service/` (the control plane only), `storefront-service/`, `admin-service/` and `business-service/`, sharing `infra/shared/store-core` ([`MICROSERVICES.md`](MICROSERVICES.md)). Every service runs as its own pod, from its own image:
  - platform (`jeffi`): `jeffi-stores-{controller,storefront,admin,business,messaging,document,public-api,mobile}-service`; the storefront, admin and business pods serve the flagship;
  - each store tenant (`tenant-{slug}`): `{slug}-{storefront,admin,business,messaging,document}-service` (business from Pro), sized from the store's compute spec (below) and pinned with `SERVICE_TENANT_SLUG`;
  - public-api and mobile are shared.
- Routing is one table, `ROUTES` in `infra/shared/store-core/src/lib/service-routing.ts`: each app's middleware gate, the local dev router and both ingress renderers (`infra/deploy/k8s/gen-routes.ts` → `platform/49-routes.yaml`, `lib/k8s/tenant-workload.ts`) follow it, and tests check the rendered routes against it.
- Crons: store jobs run on the store's own admin pod (`CRON_STORE_BASE`), the flagship's on `jeffi-stores-admin-service`; platform jobs stay on the controller.
- A pinned pod serves and runs background loops for its own tenant only; the platform's pods skip store tenants (`SERVICE_SKIP_STORE_TENANTS`, `infra/shared/tenancy/src/service-scope.ts`).
- Routes: `public.` → public-api (`/webhooks/` → messaging); `invoice.`/`quotation.`/`purchaseorder.` → the platform document-service; `invoice-`/`quotation-`/`purchaseorder-{slug}.` → the store's own document-service.
- Existing stores re-apply at the release images through `POST /api/internal/provisioning/reconcile-k8s`, one slice at a time since 2026-11-13 (`?part=shared` for the namespace, routes and config, `?part=<service>` for one service's pods; see *Tenant schema set and per-service release* below); a store still on the old all-in-one app keeps that app's image. `rollout.sh stores shared` then moves each onto its own services, one at a time, with `POST /api/internal/provisioning/switch-layout?slug=` (`lib/provisioning/layout-switch.ts`): the services start beside the old app, the routes move once they are Ready, the old app drains and goes. A store that can't start its services goes back to the old app and the release stops; the provisioning worker resumes a move left half done. Compute changes wait while a store moves.
- Production DB: the control plane merges into `jeffi_stores` at go-live (`CONTROL_PLANE_RDS_DB=jeffi_stores`); `jeffi_control_plane` stays a week as the fallback.
- Releases without CI: `release.sh --build-only`, `infra/deploy/k8s/db/release-db.sh` (flagship and every store's database), `release.sh --rollout-only` ([`infra/deploy/k8s/README.md`](../deploy/k8s/README.md), Releasing). Go-live steps: [`GO_LIVE_RUNBOOK.md`](GO_LIVE_RUNBOOK.md).
- **Live state:** not deployed yet; production runs `5c4ffbf4`.

## Setting up a store on the Azure cluster (2027-01-02)

- **Server launch:** a store server's image and security group are looked up in AWS (`nodeLaunchConfig` in `lib/k8s/tenant-compute.ts`), so they need no setting. Until now they were typed into the old cluster's ConfigMap by hand, and the Azure one has neither.
- **Preflight** asks AWS for the store's own server as a dry run before anything is billed (`provisioning/launch-check.ts`). A lasting refusal ends the job there; a passing one is tried again.
- **Check now** (controller → Infrastructure → Provisioning, `provisioning/setup-check.ts`) asks, without building anything: setup engine, our servers, a store server's launch, released images, store addresses, Razorpay, Route, the courier account.
- **Payout account:** approval sets up the Route account, the owner's details and the bank (`payments/payout-setup.ts`). A part that fails is on the store's log (`razorpay_linked_account`, `razorpay_route_stakeholder`, `razorpay_route_bank`) and alerted; "Set up again" on the store's billing page repeats it, and keeps an account that exists.
- **First warehouse:** created even when the courier can't be asked.
- **Business details of an application:** saved again. Since 2026-11-21 an Indian store application set one column twice, so its KYB answers and documents were dropped (`kyb/store.ts saveKybProfile`).
- **The whole path** is one test on real databases, an Indian store on our accounts, one with its own Razorpay and Delhivery, and a German one: application, document review, approval, every build step with the real schema, open (`controller-service/integration-tests/api-db/store-setup-e2e.test.ts`). AWS, the cluster, Razorpay, the courier's API and mails are stood in for.
- **Store addresses:** `*.jeffistores.in` points at the Azure core. Both Traefiks serve store routes, so stores on AWS servers answer there and at the tenant edge.
- No store has been set up on live since the move (`provisioning_jobs` is empty).

## Stores outside India (2026-12-25, built, sign-ups closed)

A store has a country, currency, time zone and tax regime; code asks for them and no longer assumes India. How it works, what only Indian stores get, and how to add a country: [`STORES_ABROAD.md`](STORES_ABROAD.md).

- **Sign-up:** fourteen countries besides India, each with its own papers, tax ID, address and phone formats. Staff approve; payment starts optional. Open since the release of December 2026 (`INTL_SIGNUPS_ENABLED` in the controller's manifest).
- **Provisioning** copies the region to the store's `site_settings` and leaves out Razorpay Route and Delhivery. Nothing else in the steps differs.
- **Off until switched on:** cards and PayPal through a store's own account (`STRIPE_PAYMENTS`, `PAYPAL_PAYMENTS`), and owners abroad paying us by card (`INTL_BILLING_ENABLED`).
- **Not for stores abroad yet:** Google Ads, Meta ads and Merchant Center screens; Showcase and the calling agent stay Indian.
- **Database:** new tables `tax_rates`, `order_trackers`, `withdrawal_requests`; new columns on orders, quotations, counter sales, shipping zones, payments and `tenants`, all with defaults. An existing store reads India's region until staff change it.
- **Test store:** `teststore-de` on the box (`test-store abroad up`).

## Tenant schema set and per-service release (2026-11-13, not deployed)

- **Two schema sets** (`infra/scripts/db-files.mjs`, mirrored by `controller-service/src/lib/db-files.ts`): the flagship DB gets the **platform set** (every `<service>/database/` plus each `platform-only/` folder) and the control-plane set; a store tenant's own DB gets the **tenant set** (`<service>/database/` without `platform-only/`). Provisioning (`loadSchema` → `buildTenantSchemaSql`), the schema fan-out, the tenant migration files (`migrationFiles('tenant')`; `platform-only/migrations/` never reach a tenant) and `40-tenant-fanout.sh` all use the tenant set. No plan-level split: every store gets the whole tenant set.
- **Platform-only tables** (22, beyond the 49 control-plane ones): `messages`, `message_events`, `messaging_tenant_settings`, `short_link`, `bulk_jobs`, `bulk_job_items`, `wa_pricing`, `waba_capacity`, `platform_template{,_family,_variant,_version}`, `pub_template{,_family,_variant,_version,_asset}`, `pub_short_link` (messaging-service); `platform_invoices`, `tenant_service_approvals` (controller-service); `ai_prompt_presets`, `ai_cache` (admin-service). Store code reaches each only through `controlPlanePool()` or the flagship pool (messaging/document-service's `MESSAGING_/DOCUMENTS_DATABASE_URL` point at the flagship for store pods too), or not at all; the AI gateway reads `ai_cache` from its own URL. The tenant set has 268 tables. A test (`controller-service/tests/lib/tenant-migrations-schema-files.test.ts`) fails if a tenant-set table references a flagship-only table or a tenant migration touches one. Restoring an older store's archive skips the tables the tenant schema no longer has.
- **Proved locally** (`jeffi_production_ready` + a fresh `jeffi_tenant_tsetproof`): the new DB had exactly the 268 tenant-set tables, none platform-only or control-plane; both fan-outs applied to it and to `testco` (an old full-set DB) with no failures, and a re-run skipped both. The flagship set is unchanged statement for statement.
- **Existing store databases on live still hold the platform tables** (and whatever else their full-schema provisioning gave them). Nothing reads them there; the fan-out no longer adds to them. The report and a held drop migration are built (*Converging existing store databases* below); nothing has run on live.
- **Release pipeline** (`.github/workflows/ci.yml`): after the `production` approval, one **DB** card runs **DB · AWS · flagship** (`release-db.sh --flagship`: the platform-set diff, `manual.sql`, the control-plane diff and plan seed, then migrations) beside **DB · AWS · tenants** (`release-db.sh --tenants`: the tenant fan-out and tenant migrations, in a one-off Job from the release's controller image, so the stores' databases change before any service rolls). Then **Deploy · AWS · prepare**, then one **Release · AWS · \<service>** job per service, side by side, each smoke-testing its own service (`smoke.sh <sha> <service>`): controller, public-api and mobile roll their platform deployment; storefront, admin, business, messaging and documents roll the flagship's, then every store's that runs it (`rollout.sh stores <service>` → `reconcile-k8s?part=<service>`), after Release · controller (which re-applies each store's shared objects and moves stores off the old app); ai-gateway on the Razer box. Release · messaging ends with the template catalog seed. Then CloudFront and Post. Mac path: `infra/deploy/k8s/README.md`, Releasing.

### Converging existing store databases (built and proved locally; held, nothing run on live)

Live store databases were provisioned and fanned out with the old full set, so each holds the 22 platform-only tables (and possibly control-plane ones), empty or holding rows nothing reads: store pods never used them (the send log, short links and bulk jobs always went to the flagship). Leaving them is harmless; dropping them makes the store databases match the tenant set.

- **Inventory (read-only):** `bash infra/deploy/k8s/db/40-tenant-fanout.sh live --report` (`--slug=<slug>` for one store) runs `POST /api/internal/migrations/report` (`runTenantSchemaReport`) in a one-off Job from the live controller's image: per store, every table beyond the tenant set with its exact row count and its set (`platform-only`, `control-plane` or `unknown`), and the tenant tables it lacks, in a READ ONLY transaction. It needs a controller image with the route, so it works once this branch is live.
- **The drop:** `controller-service/database/migrations/held/2026-11-13_drop_platform_tables_from_stores.sql`. `held/` is never loaded (the manifest reads `migrations/*.sql` only), so no release runs it until someone moves it to `controller-service/database/migrations/`; the tenant files fan-out (DB · AWS · tenants) then runs it on every store, and `run-migrations.sh` on the flagship, where it returns early: the flagship is recognised by its seeded control plane (`plans` has rows), never by database name. On a store it drops each of the 71 flagship-only tables (platform-only and control-plane, generated from the manifest) that is empty, `CASCADE` (no tenant-set table references them; the manifest test enforces it and that the file names only flagship-only tables); a table with rows is kept with a WARNING and stays in the report. `unknown` tables (legacy ones in no set) are never dropped. Idempotent.
- **Proved locally:** a store DB built like an old one (the full platform set plus the control plane, 340 tables, a row in a tenant table and in `messages`, and an unknown table with a row): the report listed 72 extra tables; the files fan-out (this store only, `slug`) applied the migration, a re-run skipped; 270 tables were left: the 268 tenant tables, `messages` (kept, it has a row) and the unknown table. The tenant row was untouched. On `jeffi_production_ready`, run inside a rolled-back transaction, it returned early (`flagship database: nothing dropped`) with all 341 tables in place. The report also showed `testco` carrying the 22 platform-only tables and one unknown table, `homepage_drafts`.
- **To converge live (the user decides when):** release this branch; run the report; back up (RDS snapshot for dedicated databases, the store's `node_db_backup` dump and EBS snapshot for on-node ones); look at any store with rows in a flagship-only table (copy what matters to the flagship, which should be nothing) or an `unknown` table; `git mv` the file out of `held/` in the release that should carry it; run the report again afterwards. Delete the migration once every store's `schema_migrations` records it.

## Kubernetes (2026-10-08)

Tenant compute is moving from AMI-built EC2s to k3s. The plan is in [`K8S_MIGRATION_PLAN.md`](K8S_MIGRATION_PLAN.md) and the runbook in [`infra/deploy/k8s/README.md`](../deploy/k8s/README.md).

- **Selection:** `PROVISIONING_COMPUTE=k8s` switches `ensure_compute` to `controller-service/src/lib/k8s/tenant-compute.ts`. Each tenant gets the namespace `tenant-{slug}`, sized from its compute spec (next section).
  - Pool stores run on shared `pool-basic-N` nodes; empty ones are terminated after an hour (`reclaimEmptyPoolNodes`).
  - A store with its own servers gets nodes `t-{slug}` (generation 0) or `t-{slug}.{gen}-{i}`, labelled `jeffi.io/tenant` + `jeffi.io/gen` and tagged `jeffi-tenant={slug}`.
- **DNS:** a single `*.jeffistores.in` wildcard. `configure_dns` no longer writes per-host records in k8s mode.
- **Plan changes:** go through `reconcileK8sPlan`. A node that is still joining parks the change as `k8sPendingPlan`, which the worker retries.
- **Tenant-admin CA bundle:** is a Secret (`jeffi-edge/client-ca-bundle`) patched by `mtls-fleet` instead of being pushed over SSM.
- **Live state:** live on k3s since 2026-10-09 (`5c4ffbf4`).

## Configurable compute (2026-10-30, not deployed)

Code: `controller-service/src/lib/compute/`.

- **Spec:** each store's EC2 (own type and count), database (Postgres on the store's own server — the default — or a dedicated RDS class, storage, Multi-AZ) and copies/size per service, in `tenant_compute.desired`/`applied`. Presets offered: Basic (Basic plan only, fixed), Small/Medium/Large/X-Large, floored per plan by `plans.min_preset`; Advanced on every paid plan. The Shared preset remains only for retired Starter stores.
- **Price:** see *Plans, pricing and payments* below. AWS cost from `compute_prices`, settings in `platform_infra.compute_pricing`; admin page Ecom Store → Configuration (Server pricing tab); `infra/deploy/k8s/db/refresh-compute-prices.sh` prints price updates.
- **Flag:** `COMPUTE_SPEC_ENABLED=true` shows the picker at onboarding and makes provisioning use the owner's choice. Off, every store runs its plan's old tier (`compute/legacy.ts`) and `tenant_compute` records it.
- **Provisioning (phase 2):** the database is created at the chosen class/storage/Multi-AZ with `max_connections` by class; each pod gets `DB_POOL_MAX` so all copies fit the database's connections. (Retired Starter stores used a database `t_{slug}` and IAM role `app_{slug}` on a shared host: `shared_db_hosts`, `tenant_infra.rds_user`/`shared_db_host`.)
- **Resizing a running store (phase 3):** owner page `/ecom/dashboard/compute` (Plan & servers, shown when the flag is on) or the admin `PUT /api/admin/ecom/[tenantId]/compute`; the new spec's price replaces `tenant_compute.price_inr_month`. The provisioning worker runs `reconcileCompute` (`lib/provisioning/compute-reconcile.ts`) one step per tick:
  - **Shared ↔ own database:** create the target, take the store offline (`instance_state='migrating'`), wait 90 s for requests to finish, copy, switch `tenant_infra`, restart pods, bring it back. The old database is dropped after 24 h.
  - **Servers:** more servers of the same type join the current generation; any other change starts a new generation `t-{slug}.{gen}-{i}`, pods roll over, then the old servers are removed.
  - **Own database:** storage and standby change at once; the class changes in the maintenance window (or now), with pods lowered to the smaller connection pool first.
  - A failed change retries with backoff, then alerts; admin Infrastructure → Kubernetes has Retry.
- **Servers are not billed from the wallet** any more: daily wallet debits for servers (`infra-billing.ts`, `tenant_compute_periods`) and the onboarding server prepay (`FundServers.tsx`) were removed — servers are part of the one subscription price below.
- **Service split (phase 5):** done, see `infra/docs/MICROSERVICES.md`.

## Plans, pricing and payments (2026-11-03)

- **Store plans:** Basic, Grow (slug `growth`), Pro, Enterprise (`controller-service/database/seeds/seed-plans.sql`). Starter is retired (`is_active=false`, never offered). `listPlans()` returns active store plans only; `listPlans('any')` adds the `services` workspace plan. Features per plan: [`PLAN_FEATURE_MATRIX.md`](PLAN_FEATURE_MATRIX.md).
- **Price** = flat plan fee (`plans.monthly_price_inr`: ₹0 / ₹500 / ₹1,000 / ₹2,000, GST included) + servers at AWS cost × (1 + `plans.infra_margin`: Basic 0%, others 20%) + 18% GST on the servers only — `monthlyTotal(quote, fee, gstRate).total` (`lib/compute/pricing.ts`). Floors at each plan's `min_preset`: Basic ₹2,081, Grow ₹3,188, Pro ₹5,216, Enterprise ₹9,845 per month. Yearly = 10× the month (2 months free), charged once a year.
- **Stored price:** onboarding submit always saves the store's spec and price to `tenant_compute.desired`/`price_inr_month` — the owner's choice when `COMPUTE_SPEC_ENABLED`, else the plan's `min_preset`; Basic is always the Basic preset. Approval, the owner dashboard and billing read that price.
- **Database:** Postgres on the store's own server is the default on every plan; a dedicated RDS database is an opt-up on Grow, Pro and Enterprise.
- **Payment is chosen per store at approval** (2026-11-18; the global `ECOM_PAYMENTS_ENABLED` flag is gone). The flagship administrator picks **Mandatory** (default) or **Optional** beside Approve (KYC tab); it is saved on `tenants.payment_required` and every owner page and plan change reads it through `paymentRequired()` (`lib/billing/payment-required.ts`). Mandatory: KYC approval (`api/(admin)/admin/ecom/kyc/[tenantId]/approve`) creates the Razorpay subscription for `price_inr_month` (no fallback to another plan if the store's plan is missing) and emails the checkout link; the first `subscription.charged` starts the store. Optional: approval starts the build at once (`startStore`) and emails "approved, we're building your store"; no subscription, `subscription_status` left alone, owner pages say "billing starts later", plan changes apply unbilled. Before approval owner copy assumes payment. Stores approved while payments were off are Optional (`platform-only/migrations/2026-11-18_tenants_payment_required_backfill.sql`). The old payment-bypass allow-list (`ECOM_PAYMENT_BYPASS_EMAILS`, `ecom-payment-bypass.ts`) is removed, so Mandatory always charges, the owner's own stores included.
- **Live email:** sent once per store by `notifyStoreLive(tenantId)` (`lib/provisioning/start-store.ts`, claimed by a `store_live_email` row in `provisioning_step_events`) when the store is actually serving — not when the build starts.
- **Plan changes:** Razorpay plans are cached by slug, interval and amount. An upgrade cancels the old subscription only after the new one is saved; a downgrade waits in `tenants.pending_plan_id` until the next recurring charge.

## Bought domains (2026-11-13, not deployed)

- Owners buy a domain from the ecom portal (onboarding Store step or Dashboard → Domains): Route 53 Domains from the platform's account, first year from the wallet, yearly renewal from the wallet with a 3-day cut-off, AWS auto-renew off. Price = AWS × catalog USD rate × (1 + margin, default 25%). Admin: Ecom Store → Domains.
- Every host the plan has moves onto it (`brand.in`, `www.`, `admin.` behind the store's mTLS, `invoice.`/`quotation.`/`purchaseorder.`, `forms.`, `vault.`, `business.` on Pro+), each a `tenant_custom_domains` row with `order_id` and its own cert-manager certificate. Routing is by first label (`lib/tenancy/admin-host.ts`).
- Off in production until `DOMAIN_REGISTRAR=route53`; everywhere else a fake registrar. Details, renewal policy and production setup: [`DOMAIN_PURCHASE.md`](DOMAIN_PURCHASE.md).

## Live end-to-end store test (2026-11-19)

- **Load schema failed for every new store** since `100f9080b`.
  - Cause: the column reconciliation's splitter (`splitTopLevel` in `tenant-migrations-schema.ts`) cut `site_pages.published_doc`'s JSON default at a comma inside its quotes. That left an open string, and Postgres rejected the whole tenant schema (`syntax error at or near "store"`). The tenant fan-out uses the same blob.
  - Fix: the splitter skips commas inside quotes. A regression test covers it, and the full tenant schema loads into a fresh database, twice.
- **Starter catalogue matches the AI site.** `seed_data` seeds the owner's AI Site Studio sample catalogue when the site came from the studio (`seedStudioCatalog`); otherwise it seeds the category's starter catalogue.
  - A saved AI design still to be built (2026-12-20): `seed_data` leaves the products to `build_site`, which adds the design's own with it. The starter catalogue goes in instead if the design can't be finished, or after 30 minutes of waiting.
  - What's seeded: categories with the studio's slugs, brands, and products with price, MRP and pictures. Pictures stay on the platform CDN.
  - A category without a picture takes its first product's, as the studio preview does.
  - Made-up reviews and offers stay out.
  - Proved locally: with the studio site installed through `/api/cron/site-build`, the listing, category and product pages showed the seeded products and pictures.
- **Stop & deprovision** (admin store page, while a build runs):
  - The deprovision API (`stopProvisioningJob`) waits up to a minute for a step in flight, fails the job, then tears the store down.
  - The worker never advances a job whose store is terminated.
  - Deprovision is also offered for a store that is provisioning or suspended, not only an active one.
- **The live test store** (`e2e-test-store`, Pro) rolled back by itself after 8 retries. AWS showed its server terminated and its disk and bucket gone. It was then deleted from the admin.
- **Fixed from that test's findings** (not yet re-run live):
  - Bad SQL fails a build at once: SQLSTATE class 42 (or Postgres's wording for it) is terminal in `isTerminalError`, so a broken schema rolls back instead of retrying for half an hour. Connection errors, timeouts and AWS throttling still retry.
  - Attach database disk re-checks EBS every 3 s within the worker's tick (at most 8 times) instead of costing one worker minute per disk state.
  - The admin store page reads "Not deployed yet" / "Being built" / "Not deployed (build failed)" until the store has infrastructure, and shows the planned server ("Own server · t4g.medium") from the applied, pinned or resolved compute spec. No more "Instance running" or "shared pool" for a store with nothing deployed.
  - Ecom portal: its own tab titles ("… · Jeffi Commerce"); the owner's sign-up code email greets them by name and comes from Jeffi Commerce; no native `alert`/`confirm` (app dialog and toasts) and no native date inputs (custom DatePicker); the phone is typed once; PAN and GSTIN are checked by shape in the wizard, on submit and on drafts, with an "Invalid format" badge in the admin KYC tab; the Review step masks PAN, account number and UPI ID.
  - AI Site Studio: every sample product gets a photo (4 at a time, within the budget); "Home Décor" slugs to `home-decor` everywhere; text is cut at a word with "…"; the Review page count matches the build.
  - Ready-made theme samples: every product has a photo (Fashion & Apparel 17, Home & Kitchen 20, Health & Beauty 18; the 43 missing ones made with `gemini-3.1-flash-lite-image` for about ₹135).
  - A Showcase workspace's address comes from the business name, never the site-address field (which browsers autofilled with a street address).
  - Storefront: the cart's guest user is race-safe (a new visitor's parallel cart calls made two guests, and the unique `session_id` failed one with a silent 500); reads no longer create guest rows (1,626 of 1,627 local guests were orphans). The release deletes the existing orphans on the flagship and every store: `storefront-service/database/migrations/2026-11-19_delete_orphan_guest_users.sql` removes guests over an hour old that no row references (every FK to `users` read from the catalog, plus the user-id columns without one). New indexes on `users(merged_to_user_id)` and `email_campaign_logs(user_id)` keep the per-row FK checks fast.
  - Storefront hydration: a code section's async part (e.g. `<Logo>`) sits in a keyed fragment. React 19.2 canary (Next 15.5) replays an element that suspends on a late RSC chunk without rewinding its hydration cursor, so the element claimed its own first child and hydration failed intermittently on studio-built pages.
- **Re-run after the #626 release (2026-11-19, same owner and saved application):**
  - The resubmitted application needed only a PAN in the new shape. It was approved with payment Optional at 05:45, and the store was live at 06:07, with 18 of 18 steps passing and no warnings.
  - Step timings:
    | Step | Time |
    |---|---|
    | Server joins the cluster | 152 s |
    | Database disk attach | 67 s (3 min before) |
    | Postgres start | 113 s |
    | Load schema | 66 s (the step that failed before) |
    | Seed | 55 s: the studio catalogue, 18 products / 5 categories / 6 pictures |
    | Site install | ~3 min: 28 pages, Ink & Kraft |
  - Each later step took about one worker tick.
  - Checked live:
    - storefront pages, add to cart (every cart call 200), the 8 generated legal pages, store admin's certificate gate (403 without one), business portal 200, the owner dashboard, Delhivery pickup created, and the under-review / approved / admin-certificate / store-live emails
  - Found on that run and fixed (not yet released):
    - **Code-section CSS clash, behind most layout faults on studio sites.** A section's scoped Tailwind rules (`[data-code-section] .flex`, 0,2,0) beat the app stylesheet's responsive variants on the platform parts placed inside the section. The header's menu button (`lg:hidden flex`) showed at every width, its links (`hidden lg:block`) never did, and every page had 2–6 such mismatches at 1024 px and up.
      - Each section's rules now carry that section's own id as a class (`lib/site/code/css.ts`). The interpreter puts the same class on every element and className the AI wrote in that section, so a section's rules reach only its own elements: not the platform parts inside it, not cards, not a section drawn inside another.
      - The first version used one shared mark. On the local probe store an outer section's `.flex` still beat a nested section's `md:block`, so the mark became per section.
      - CSS saved before is upgraded when the page renders (`currentCss`, format `/*cs:3*/`, cached per process, ~1 ms). Sections and cards are both upgraded, so built sites need no rebuild.
      - On the local probe store, no element's responsive classes now disagree with its computed display at any width. The live store had 2–6 per page.
    - **Header rule.** The menu button sits at an edge of the logo row, never alone or centred: a prompt rule plus the `LINT.navMenu` repair note. `NavLinks` takes `from="md|lg|xl"` for when its links show; links on a centred row of their own use `mobile="scroll"`.
    - **Squeezed cards.** A lint note catches a card list of 2+ columns inside a rail slide, a `<Carousel>` or a narrow column. The live "Pairs well with" drew 70 px cards in 330 px slides. The card prompt rule now says the same.
      - A one-product `<Products>` draws one column by default.
      - Eight ready-made theme sections had this pattern and were fixed: `<Carousel>` around `RelatedProducts`/`CartUpsell` on the brutalist, glass and minimalist product and cart pages, and the luxury home's column span placed inside `<Reveal>`.
      - A `<Carousel>` that holds only a product or category list now draws that list as its own carousel, each item a slide (`carouselList`, `interpret.tsx`). Before, the whole list was one slide, so stores already built from those themes showed a few narrow cards in one corner. `RelatedProducts` and `CartUpsell` take `layout="carousel"` and `itemClassName` like `Products`.
    - **Generated loading screens.** Each code section's skeleton is made when it compiles (`codeSkeleton`, `lib/site/code/skeleton.ts`) and stored with it, so every studio build, install and save produces one.
      - The skeleton keeps the AI's layout and classes, with text as bars at its own font size, pictures and buttons as blocks, and lists as a few repeats.
      - 28 storefront `loading.tsx` screens draw it when the published page has code sections (`studioSkeleton`); classic stores keep theirs.
      - On the probe store, the /products loading screen followed the page's own layout on desktop and phone.
    - **Product cards lost their own CSS on every page, live too.**
      - The site card's styles went out once per request, with the first card rendered. That first card was always in the 404 page's product list, which every route carries in case it 404s and the browser never shows. So every visible card went without its CSS. The heart dropped below the picture into a grey strip, buttons lost their borders, and prices and buttons sat at different heights.
      - The storefront's root layout now puts the card CSS in `<head>`, once per page, whatever the header is (AI or built-in).
      - Card buttons (`aboveLink`) no longer add `relative` to a button the AI positioned (`absolute right-1 top-1`).
      - Checked on the probe store: each page has one card style tag, and every heart sits on its picture.
    - **The working pages (cart, checkout, account, wishlist, compare, auth, policies, help, search, 404).** Audited on the probe store at four widths, signed in with a cart:
      - The phone cart scrolled sideways by 2,084px. The rail's slides carry `sr-only` price labels (absolute), and the rail track wasn't positioned, so they escaped its clipping. The `Slides` rail track is now `relative`.
      - The cart summary's coupon input wouldn't shrink below its intrinsic width, pushing "Apply" out of the box. Coupon rows now use `min-w-0` / `shrink-0`. `TrustBadges` stack in narrow columns (auto-fit, at least 10rem each) instead of wrapping word by word.
      - Theme carousels whose last full card was cut by a sliver (`lg:w-[24%]` plus 20px gaps) now use exact-fit widths, e.g. `lg:w-[calc((100%-3.75rem)/4)]`. Nine sections in brutalist, glass, minimalist and playful, plus `Testimonials`' default.
      - The storefront, admin and controller Tailwind configs scan `src/**` and store-core `components/**`, not `lib/`. A class written only in `lib/site/code/parts/*` gets no CSS there (showcase scans `lib/site/code/**`). New part defaults and the frame classes live in component files.
      - Search sidebar: `<Filters>` kept `sm:p-6` padding in a 207px column, cutting brand names ("Gharana C…") and squeezing the price inputs to one letter. The studio's `<Filters>` uses `compact` padding, the price row wraps "Go" when tight, and the minimalist search sidebar is 16rem.
      - Designed account and wishlist pages:
        - The built-in screens kept their standalone `min-h-screen` (a ~400px gap) and their own `container px-4` (left edges 15-32px off the design's).
        - The account menu sat above the design and repeated the tab name.
        - A working component drawn inside a design now drops that chrome (`FRAMED` in code/parts/utility.tsx).
        - The account and order designs carry the menu inside the frame, and the layout's copy hides itself (`.account-nav-top:has(+ * [data-account-framed])`).
      - Sample products have no `thumbnail_url` (the provisioning seed wrote `image_url` only), so "You might also like", search suggestions, the checkout summary and the orders and wishlist APIs drew empty pictures. They fall back to `image_url` now, and the seed stores the picture as its thumbnail.
      - **Not designed by the studio:** the checkout's review step (`/checkout/review`: address, items, coupon, payment method, Pay) and the order confirmation are the built-in pages in every store. The designed `checkout` page is only the pay step after them. Both sit in the store's AI header and footer, colours and fonts.
    - **Guest cart at sign-up.** Signing up now merges the guest's cart and wishlist, as login already did. Before, a buyer who added items and then created an account at checkout lost them.
    - **Payout account lookup.** `getTenantBankAccount` reads the owner's account when no store-specific row exists. Onboarding saves accounts by owner only, so every store showed "No payout account on file" (the admin Commerce tab and the setup guide).
    - **Tenant default copy.** Tenants' empty-field copy no longer uses the flagship's claims (`TENANT_COPY_DEFAULTS` / `TENANT_TILE_DEFAULTS`): "Your Trusted Hardware Partner", fasteners and power tools, "10,000+ products", "500+ businesses", a 24-hour RFQ promise, the flagship's About picture and text.
      - The trust strip drops "Free delivery above ₹0" without a threshold, and "Cash on delivery available" while COD is off. COD is off on every platform-Delhivery store by design (`site-controls.ts`).
    - **Smaller fixes.** Legal pages wrap long URLs (`[overflow-wrap:anywhere]`; the privacy page scrolled sideways by 87 px on phones). The certificate email names both sign-in ways, since Google signs a `+alias` address in as the main one.
  - Not changed:
    - COD isn't testable on a platform-Delhivery store, and a prepaid order needs a real Razorpay payment, so no order was placed.
    - The store loads AdSense in non-personalised mode after "Reject non-essential", which is by design (Consent Mode).
    - Legal pages show the template's "last updated" dates.
    - The store's photos: 6 of 18, because its studio session was built before every sample product got one.

---

## What Has Been Done

### 1. Tenant Foundation (earlier sessions)
- **Control-plane schema** — `jeffi_control_plane` DB: `tenants`, `owners`, `owner_tenants`, `plans`, `plan_features`, `tenant_infra`, `provisioning_jobs`, `tenant_transactions`, `settlement_ledger`, `tenant_metrics_daily`, `tenant_migration_runs`
- **Host→tenant resolver** — middleware resolves the request `Host` header to a `TenantContext`, caches ~60s, rejects cross-tenant session replays
- **Tenant-aware DB pool** — `db.ts` routes each request to the tenant's own RDS (or the platform default when no tenant is in context). The `tenant_id` claim is snapshotted into sessions
- **Ecom control plane** — admin `Ecom Store` section (Customers / Instances / Store Status / Billing); superAdminOnly, reads the tenant registry
- **Owner auth** — passwordless (OTP + Google) owners; `owners` + `owner_tenants` tables; owner sessions separate from admin/customer
- **Onboarding wizard** — multi-step (plan → store → warehouse → bank → review); `slug` validation, reserved-word blocking, bank verification (penny-drop), onboarding gated on verified bank
- **Per-plan feature gating** — `plan-gate.ts`; scoped to Basic / Growth / Pro / Enterprise
- **Razorpay Route (POBO)** — linked accounts, 3% commission split, COD settlement ledger
- **Store-owner provisioning** — on `subscription.charged`, creates `super_admin` + mTLS cert in tenant DB, emails cert
- **Onboarding emails** — KYC submitted/approved/rejected, payment confirmed, store live
- **Migration fan-out** — `tenant-migrations.ts` + `POST /api/admin/ecom/migrations/run`
- **Custom domains** — `tenant_custom_domains` table, DNS CNAME verify, `CustomDomains.tsx`
- **Deprovision + backup** — `deprovisionTenant()`: status→terminated → backup DB to S3 → delete RDS + bucket → clear infra. Auto-fires on `subscription.cancelled/completed`
- **Deprovision choices + returning owners** — the admin Deprovision dialog asks, per item, whether to keep or delete the database, the media files and the configuration (nothing pre-selected; `keep` on `POST /api/admin/ecom/customers/{id}/deprovision`, everything kept when left out, as on a cancelled subscription). Copies are taken before anything is deleted (media under `tenant-backups/media/{owner}/{slug}/{stamp}/`, configuration = plan, custom domains and the store's `site_settings`), the store's API keys and admin/portal certificates are always revoked, and what was kept is recorded in `tenant_archives` for `TENANT_ARCHIVE_RETENTION_DAYS` (30) days; the hourly reconcile deletes it after that. A terminated store no longer blocks its owner from applying again: the wizard lists what was kept and the owner ticks what to restore (`draft.data.restore`), the pipeline restores the database (`restore_data`), the media (`create_bucket`) and, on a fresh database, the settings (`seed_settings`), and the same owner takes the old store name back (the terminated row is renamed `{slug}--old-{id}`). Not done: custom-domain CloudFront/ACM teardown (listed in the job's `manualCleanup`), Redis keys, objects over 5 GB in the media copy.
- **Restore on re-onboard** — detects a prior backup; OnboardWizard shows opt-in banner; `restore_data` step in the state machine
- **AWS provisioning provider** — real `@aws-sdk` RDS/S3 (`AwsProvisioningProvider`); enabled via `PROVISIONING_PROVIDER=aws`
- **ecom.jeffistores.in landing** — Bento grid, pricing page, split-screen signin/signup, screenshot showcases
- **SaaS landing SEO + mobile** — conditional nav, responsive layout, Google OAuth for tenant storefronts

### 2. Live-Test Fixes (2026-08-18 session)
All of these were **found by actually running the engine end-to-end** and are now committed.

| Fix | Commit | File(s) |
|-----|--------|---------|
| Middleware dropped `x-tenant-slug` on storefront/doc/tenant-admin rewrites → silently fell back to platform DB | `7af2bd1e` | `controller-service/src/middleware.ts` |
| `getPool()` ignored resolved tenant ctx (`enterWith` didn't survive the `await` back to caller) | `28c3729d` | `controller-service/src/lib/db.ts` |
| `aws-provider.tenantPool()` used IAM token for master user — wrong; master user is password-auth | `28c3729d` | `controller-service/src/lib/provisioning/aws-provider.ts` |

### 3. Provisioning Engine Hardening (2026-08-18 session)

#### P0 — blocked real customers without these (`220378e6`)
| Item | What |
|------|------|
| `preflight` step | Fails fast before any billable infra if `RDS_MASTER_PASSWORD` or `TENANT_APP_TARGET_IP` is unset |
| `verify_serving` step | HTTPS-probes `https://{slug}.jeffistores.in` before `activate` — won't mark active until the host actually serves |
| Stable DNS target | Removed hardcoded dead-IP default (`32.196.38.130`) from `tenant-dns.ts`; throws if `TENANT_APP_TARGET_IP` unset |
| Value-agnostic DNS teardown | `deleteTenantDns` now list-then-deletes with real record values; survives IP changes; stale records no longer left behind |
| Auto-rollback | Wired orphaned `rollbackProvisioning()` into the failure path; removes DNS + infra + sets `suspended` status — no leaked billing |
| Guarded `activate` | Refuses to set `active` if `rds_endpoint` not persisted (prevents main-DB fallback on a reorder) |
| Tenant nginx blocks committed | Added `~^(?<thost>...)\.jeffistores\.in$` regex `server_name` blocks to `infra/deploy/nginx-servers.conf` — were only hand-applied on the box; a repo rebuild EC2 would have 404'd every tenant |

#### P1 — robustness (`8db20174`)
| Item | What |
|------|------|
| Retry + backoff | Classifies transient vs terminal errors; retryable stays `pending` with exponential backoff (15s base → 10min cap); capped at 8 attempts; `attempts` column is now load-bearing |
| `next_attempt_at` column | Added to `provisioning_jobs`; `activeProvisioningJobs` skips jobs not yet due |
| Param-group teardown | Added `deleteParamGroup` + `isDbInstanceGone` to provider interface + AWS/stub impls; `deleteParamGroupWhenDbGone` helper wired into both `deprovisionTenant` and `rollbackProvisioning` — no orphaned `jeffi-tenant-{slug}-pg16` groups |

#### P2 — defense-in-depth (`163b6800`)
| Item | What |
|------|------|
| `wait_db_available` deadline | Fails after 25 min instead of polling forever (catches stuck/incompatible-parameters RDS) |
| Reconciliation sweep | `reconcileOrphanedTenants()` in tenant-registry; finds `status=active` + null `rds_endpoint` → flips to `suspended`; runs every cron tick |
| `seed_data` step | Optional no-op step after `restore_data`; only seeds if job carries `seedProfile`; empty-by-default is the explicit documented choice |

### 4. Infra Prerequisites (applied to prod, 2026-08-18)
All applied directly to the live environment.

| Item | Status |
|------|--------|
| `RDS_MASTER_PASSWORD` added to `jeffi/production` secret | ✅ done |
| Stable EIP `52.20.193.62` attached to prod EC2 | ✅ done |
| `TENANT_APP_TARGET_IP=52.20.193.62` in `jeffi/production` | ✅ done |
| CloudFront `E1M6ZFCWXAMF26` origin repointed to EIP DNS name | ✅ done |
| `admin.`/`business.` DNS A-records fixed to new EIP | ✅ done |
| Wildcard `*.jeffistores.in` TLS cert (certbot dns-route53) | ✅ already existed |
| IAM `jeffi-tenant-provisioning` policy on `jeffi-stores-ec2-role` | ✅ done |
| Tenant nginx regex blocks in `infra/deploy/nginx-servers.conf` | ✅ committed |
| SG intra-port-3000 rule removed (no longer needed) | ✅ done |

### 5. The Provisioning Steps (current, verified against `steps.ts`)

The state machine is **15 steps**, in this order. One step per worker tick; each is idempotent so a
crash/retry re-runs it safely. On success a step returns the next step name; on throw the job is
classified retryable (backoff, stays `pending`) or terminal (fail + auto-rollback).

| # | Step | What it does |
|---|------|--------------|
| 1 | `preflight` | Fails fast if `RDS_MASTER_PASSWORD` / `TENANT_APP_TARGET_IP` are unset — **before** any billable infra exists |
| 2 | `create_param_group` | PG16 param group with `max_connections=50` (100 OOM'd a t4g.micro previously) |
| 3 | `create_db_instance` | Creates the tenant's `db.t4g.micro`. Returns immediately; not yet available |
| 4 | `wait_db_available` | Polls for the endpoint. **25-min deadline**, then fails → rollback (catches stuck / incompatible-parameters) |
| 5 | `load_schema` | Applies desired-state schema, then the tenant reference seeds (`<owner>/database/seeds/tenant/*.sql`, e.g. the packing box catalogue; `node infra/scripts/db-files.mjs tenant-seeds`). No catalogue or orders: a fresh store is otherwise empty |
| 6 | `restore_data` | No-op unless the job carries `restoreFromKey` (churned owner re-onboarding from an S3 backup) |
| 7 | `seed_data` | No-op unless the job carries `seedProfile`; skipped entirely if the store was restored. Seam exists, **no profiles implemented** |
| 8 | `create_bucket` | Creates + locks down `jeffi-tenant-{slug}` (public-access-block on) |
| 9 | `write_infra` | Persists `rds_endpoint` + `s3_bucket` into `tenant_infra` |
| 10 | `generate_legals` | Templated terms/privacy/refund pages from business details + logo into the bucket. **Non-fatal** — a failure records `legalsError` and continues |
| 11 | `ensure_compute` | Basic → shared pool EC2; growth/pro/enterprise → **dedicated EC2**. If no `TENANT_APP_AMI_ID`/`POOL_INSTANCE_ID`, falls back to the shared `TENANT_APP_TARGET_IP`. Serving IP persisted to `tenant_infra.ec2_target` |
| 12 | `setup_delhivery` | Registers the pickup/client warehouse from onboarding config, and makes it the store's default warehouse (`seed-warehouse.ts`: open shelf `<CODE>-OPEN`, Delhivery link when registered; skipped when the DB already has a warehouse, e.g. restored). **Non-fatal** — shipments just can't be created until fixed |
| 13 | `configure_dns` | Route53 A-records for the plan's hostnames, pointed at the resolved serving IP |
| 14 | `verify_serving` | HTTPS-probes `https://{slug}.jeffistores.in`; any HTTP response proves the app tier answers. 6 attempts, then fail. **Skipped under the stub provider** (no real infra to serve) |
| 15 | `activate` | Guarded: refuses if `rds_endpoint` isn't persisted (else `getPool` would silently fall back to the platform DB). Sets tenant `active`, job `done` |

**After go-live on k8s (2026-11-15, not deployed):** `connect_crons`, then `build_site`. `build_site` builds the store's first site with the AI from the owner's onboarding "Your site" step (draft `data.site`). It calls the store admin's `POST /api/cron/site-build` with `CRON_SECRET` on every tick: the first call starts the build and later calls report progress until the site is published and Site Builder is live. The AI cost is platform-funded, capped by `SITE_BUILD_BUDGET_INR` (default 200), and never charged to the store's wallet (`ai_usage.wallet_ref = 'platform:site-build'`). The step is non-fatal (`continueOnError`, 45-minute wait). Since 2026-12-20 the free AI Site Studio design is built here too, after payment: `preflight` starts it and `build_site` waits for it, then installs it (`infra/docs/AI_SITE_STUDIO_PLAN.md`). It is skipped when the owner chose to design the site themselves, when the store was restored from a backup, and under the stub provider.

**Hostnames by plan tier** (`tenantHostnames`) — Basic: `{slug}`, `admin-{slug}`, `invoice-{slug}`;
growth+ adds `quotation-{slug}`, `purchaseorder-{slug}`; pro+ adds `forms-{slug}`, `{slug}.business`.

**Failure handling** — transient errors retry with exponential backoff (15s base, 10-min cap, max 8
attempts, deterministic jitter — no `Math.random`). Terminal errors (`AccessDenied`, `preflight:`,
`activate blocked`, `InvalidParameterValue`, …) fail immediately and fire `rollbackProvisioning()`:
DNS → dedicated EC2 → bucket → RDS → param group (only once the DB is confirmed gone) → clear infra
→ status `suspended` (distinguishable from a clean `terminated` deprovision).

### 6. Local Provisioning Testing (added 2026-08-26)

Running the engine from a laptop hits one problem the in-VPC app doesn't: the tenant RDS is created
`PubliclyAccessible: false` and its security group only admits in-VPC traffic, so the data-plane
steps (`load_schema`, `restore_data`, `backup`) hang until the 20s connect timeout.

**`TENANT_RDS_PUBLIC_TEST=true`** covers this. It is **LOCAL-TEST ONLY — never set it in production.**
When set, `createDbInstance`:

1. Creates the tenant RDS with `PubliclyAccessible: true` (pre-existing behavior), **and**
2. Detects this machine's public IP (`https://checkip.amazonaws.com`) and authorizes it on **5432**
   in the tenant RDS security group, described `jeffi-local-test <date> (safe to revoke)`.

Step 2 is new — it was previously a manual "pair with a one-time SG rule" step, which silently broke
every time your IP changed. It is **best-effort and never fatal**: if IP detection or the authorize
call fails it logs to stderr and provisioning continues (you may already have access, or be in-VPC).
It is idempotent (`InvalidPermission.Duplicate` = success) and re-runs on retry, so a mid-session IP
change self-heals. With the flag absent, `PubliclyAccessible` is `false` and **no SG call is made at
all** — prod behavior is unchanged.

Implemented via `authorizeSgIngress` / `revokeSgIngress` / `currentPublicIp` in `controller-service/src/lib/ec2-client.ts`
(the existing minimal SigV4 EC2 Query-API client — deliberately avoids adding `@aws-sdk/client-ec2`,
which would version-skew against the installed 3.477 SDK).

> **Housekeeping:** the tenant RDS SG (`sg-0e361f0f1b093bd83`) currently carries **5 stale CIDR rules**
> on 5432, one self-described `"TEMP local provisioning test - REMOVE after"` (`103.109.144.13/32`).
> They were left in place deliberately — some may be teammate/office IPs and are not safely
> distinguishable from abandoned test rules. Worth an audit; use `revokeSgIngress` to drop them.

### 7. Key Files
```
controller-service/src/lib/provisioning/
  steps.ts          — 15-step state machine (preflight→activate) + reprovisionDns (DNS-only plan change)
  trigger.ts        — single entry point for all 4 flows (triggerProvisioning + kickAdvance)
  aws-provider.ts   — real @aws-sdk RDS/S3/Route53 impl
  stub-provider.ts  — in-memory test stub
  provider.ts       — provider interface
  seed.ts           — optional seed_data seam (no-op; extend per profile)
  index.ts          — provider factory (PROVISIONING_PROVIDER=aws|stub)

controller-service/src/lib/tenant-dns.ts            — Route53 UPSERT/DELETE (value-agnostic teardown)
controller-service/src/lib/tenant-registry.ts       — control-plane pool, lookupTenant, reconcileOrphanedTenants
controller-service/src/lib/db.ts                    — tenant-aware DB pool, ensureTenantContext
controller-service/src/middleware.ts                 — host→tenant resolver, x-tenant-slug forwarding
controller-service/src/app/api/ecom/provisioning/route.ts        — canonical owner-portal trigger (owner-session gated)
controller-service/src/app/api/internal/provisioning/worker/route.ts    — ACTIVE driver; advances every in-flight job one step per 45s tick
controller-service/src/app/api/internal/provisioning/advance/route.ts   — legacy single-tenant self-advance loop (superseded; see below)
controller-service/src/app/api/internal/provisioning/reconcile/route.ts — hourly drift sweep (from instrumentation.ts)
controller-service/src/instrumentation.ts            — in-app scheduler; 45s provisioning worker + hourly reconcile
controller-service/src/lib/ec2-client.ts             — minimal SigV4 EC2 Query-API client (no @aws-sdk/client-ec2 dep)
infra/deploy/nginx-servers.conf        — nginx including tenant wildcard server_name blocks
controller-service/database/control-plane/
```

---

## What Is Pending

### Must-do before real customers (your action)

| # | Item | Notes |
|---|------|-------|
| 🔴 **1** | **Merge PR #425 → main** | Deploys all code fixes + makes prod pick up `RDS_MASTER_PASSWORD`. This is the real gate. Do NOT merge until you've reviewed. |
| 🔴 **2** | **Provisioning is now EVENT-DRIVEN (no cron)** | **Reworked 2026-08-22.** Provisioning is triggered by exactly four flows, all from the ecom owner portal, each handing a full self-contained payload to `triggerProvisioning()` (`controller-service/src/lib/provisioning/trigger.ts`): (1) first provision — `subscription.charged` webhook + onboard success page; (2) plan upgrade/downgrade — `change-plan` route → `reprovisionDns` (DNS-only, never recreates infra); (3) deprovision on missed payment — `subscription.cancelled`/`completed` webhook; (4) owner cancel — `POST /api/ecom/provisioning {action:'deprovision'}` cancels the Razorpay sub, and the webhook then deprovisions. The **GitHub Actions driver + `/api/cron/provisioning-worker` are deleted** (the GH workflow was also disabled in the Actions tab).<br><br>**⚠️ Corrected 2026-08-26 — how jobs advance.** This row previously claimed there was "no more cron worker" and that the engine self-advanced via a `setTimeout` re-invoke loop against `/api/internal/provisioning/advance`. **That approach was tried and abandoned** — in the Next server model the request scope is torn down after the response, so the post-response timer may never fire (observed in practice: the loop never started; see the comment in `trigger.ts`). What actually runs today:<br>• `triggerProvisioning()` drives the cheap control-plane steps **inline**, bounded to `MAX_INLINE_STEPS = 6`, then stops as soon as the job parks on a polling step (`wait_db_available` / `verify_serving`) or hits a terminal state.<br>• A **recurring in-app worker** takes it from there: `GET /api/internal/provisioning/worker` (Bearer `CRON_SECRET`), fired every **45s** by `setInterval` in `controller-service/src/instrumentation.ts`. It advances *every* active job one step per tick — this is what carries a job across the ~10-min RDS create.<br>• `/api/internal/provisioning/advance` still exists but is **not wired to the scheduler**; it is legacy. Both routes fire `provisionTenantOwnerAdmin` on transition to `done`. The `provisionTenantOwnerAdmin` super_admin/cert now fires when the job reaches `done` (after the tenant RDS exists), not at payment time. Admin operator routes (`/api/admin/ecom/customers/[id]/provision`+`/deprovision`) are kept as a manual override and now route through the same shared trigger. |
| | *Schedules in `instrumentation.ts`* | Two: the **45s provisioning worker** (above) and `reconcileOrphanedTenants()` (drift sweep) **hourly** against `/api/internal/provisioning/reconcile`. The sweep does not need 60-second resolution. |
| | *Clarification on "in-VPC"* | The worker/reconcile routes run **on the app**, which is already in-VPC, so their data-plane steps (`load_schema`, `restore_data`, backup) reach the `PubliclyAccessible: false` tenant RDS fine. Self-calls target `APP_URL` (`https://jeffistores.in`) with `Authorization: Bearer $CRON_SECRET`; CloudFront `/api/*` forwards `Authorization` (Managed-AllViewer) + disables caching, so it is a safe self-call host. **Running the engine from a laptop is the exception** — see *Local provisioning testing* below. |

### Important but not blocking

| # | Item | Notes |
|---|------|-------|
| 🟡 **3** | ~~Add alerting on failed/stuck provisioning jobs~~ | **Done (2026-11-24).** `sweepProvisioningIncidents()` (`controller-service/src/lib/provisioning/alerts.ts`) runs at the end of every provisioning worker tick, with the hourly reconcile as a backstop (an advisory lock stops two sweeps double-mailing). An incident is a tenant's latest job that is `failed`, or sits on one step past its `STEP_CATALOG.timeoutMs` (30 min for steps that bound their own wait) + a 15-min margin, from `step_started_at`. The admin gets one mail when it opens (slug, step, `last_error`, rollback status, link to `/ecom/customers/{id}?tab=provisioning`), one escalation if a stuck job then fails, and one recovery once the job moves past that step or finishes; nothing while it lasts. A stopped build or a deprovisioned store never alerts. State is a pair of `provisioning_step_events` rows (`alert_incident` / `alert_recovered`); no new table. Failures older than 7 days with no incident open are not mailed. This replaced the hourly `alertStuckJobs` digest, and the runner no longer mails a terminal failure itself. |
| 🟡 **4** | **Document the deprovision multi-minute reality** | RDS delete takes several minutes; deprovision returns before the DB is actually gone. Operators should know to wait before re-provisioning the same slug. |
| 🟡 **5** | **Wildcard cert renewal is now a fleet-wide SPOF** | Cert expires **2026-11-15**. Every tenant's HTTPS depends on it. Wildcards need DNS-01, so certbot auto-renew must retain working `dns-route53` creds on the box — a silent renewal failure takes down *all* tenants at once. Verify `certbot renew --dry-run` + add an expiry alert. |
| 🟡 **6** | ~~Release the idle EIP `32.196.38.130`~~ | **Reused (2026-10-08)** as the k3s core node's address — see `infra/deploy/k8s/README.md`. |
| 🟡 **7** | **`infra/deploy/aws/aws-infrastructure.yaml` still documents the dead IP** | `32.196.38.130` appears in 4 places incl. `EC2_HOST`. Verified **not consumed by any tooling** (doc-only, so nothing breaks) — but it's the file an operator would trust mid-incident. Update to `52.20.193.62`. |
| 🟡 **8** | **Never re-enable the EC2/RDS start-stop schedules** | `jeffi-start/stop-ec2` + `jeffi-start/stop-rds` in EventBridge group `jeffi-stores` are currently **DISABLED** (app runs 24/7 — correct for SaaS). Re-enabling them would take **every tenant storefront offline overnight**, and would stall the provisioning worker during the down window. The stale comment in `infra/deploy/sync-cron-setup.sh` ("app is only up 09:00–00:00 IST") predates this and should be corrected. |
| 🟡 **9** | **Local AWS CLI is authenticated as account ROOT** | The `default` profile holds **root access keys** (`arn:aws:iam::708835965056:root`, `AccountAccessKeysPresent: 1`). Root keys bypass all IAM policy/boundaries/SCPs; root MFA (enabled) does **not** protect them. 5 IAM users already exist. Point `default` at a scoped IAM admin (or Identity Center) and delete the root access keys. Does not affect the app, which correctly uses the `jeffi-tenant-provisioning` role on the EC2 instance profile. |

### Resolved / no action

| Item | Outcome |
|------|---------|
| `.mcp.json` `Authorization` header pushed in `9e11c9f4` | **Accepted — no rotation needed.** The credential is the **Razorpay MCP** token (`mcp.razorpay.com`) and is a **test-mode** cred (account is on `rzp_test_*` keys), so it cannot move real money. File is now untracked + gitignored (`edcae0c2`). The value remains readable in git history — if the account is ever switched to LIVE keys, re-check that this token was not promoted alongside them. |

### Razorpay (separate gate)
| Item | Notes |
|------|-------|
| Switch to LIVE Razorpay keys | Route linked accounts fail silently in test mode. `approve-kyc` route creates the linked account — works only with live keys. |

### Code quality (P1 items left in the analysis — not started)
These are nice-to-have improvements beyond what was built:
- ~~`wait_db_available` stuck-job alert~~: done (2026-11-24); the incident sweep mails a failed or stuck job once, plus once on recovery (Known issue #3).
- Seed catalog profiles in `seed.ts` (currently the seam exists but no profiles are implemented)
- `aws-provider.ts` uses 5 **extensionless dynamic imports** (`await import('../tenant-migrations-schema')`,
  `'../tenant-db-backup')`, `'../tenant-dns')`). Fine under Next's bundler (how the app runs), but they
  fail under raw Node ESM — so the engine can't be driven by a plain `node` script without adding
  `.js` extensions. Matters if the cron worker is ever moved to a standalone Lambda.

---

## Architecture in One Paragraph

Each signed-up tenant gets a dedicated `db.t4g.micro` RDS Postgres instance + an S3 bucket, provisioned by a 15-step state machine (`steps.ts`) driven by an in-app recurring worker (45s tick) running in-VPC. DNS (`{slug}.jeffistores.in` etc.) points at the shared prod EC2 via Route53 A-records. The app's middleware resolves the request `Host` header to a `TenantContext` and forwards `x-tenant-slug` to the route handler; `db.ts` uses that to route queries to the tenant's own RDS instead of the platform DB. Deprovision backs up the DB to S3, deletes RDS + bucket, and clears DNS — a returning owner can restore from the backup on re-onboard.

## Service types & public API (added 2026-10-13)

- `tenants.service_types text[]` — `store`, `messaging`, `documents` (default `{store}`). Onboarding now starts with a service picker (`onboard/OnboardEntry.tsx`): store → the existing 8-step wizard (extra services carried on submit); services-only → `ServicesOnboard.tsx` → `POST /api/ecom/onboard/services`, which creates an **active** tenant on the `services` plan (tier 0, product `services`) with the welcome wallet credit, auto-approved KYC, no subscription and **no provisioning**.
- Dashboard gate (`lib/ecom/owner-context.ts`): only store-only tenants are held in `/onboard` while `pending_approval`/`awaiting_payment`.
- Console nav is filtered by service type (`dashboard/nav.ts` `navFor`). New pages: Wallet (Razorpay top-up via `/api/ecom/wallet/topup/*`), API keys, Messaging (templates + log), Documents, Add a store (the full onboarding wizard on the same tenant id and wallet, `/onboard?mode=add-store`; tracked on `tenants.store_request` pending_approval → awaiting_payment → provisioning; `'store'` is added only at the first payment, `startStore`).
- Public API: `public.jeffistores.in` → `public-api-service/`; keys in control-plane `api_keys` / `api_key_usage_daily`. See `infra/docs/MICROSERVICES_PLAN.md` addendum.
- Hosts: `public.` is served by the gateway, not the Next app (`infra/deploy/k8s/platform/47-public-api-service.yaml`).

## KYB: business verification per service (added 2026-11-21)

- Each service needs its own set of things verified (`SERVICE_ITEMS`, `controller-service/src/lib/kyb/requirements.ts`). Documents and Messaging need the business details, the PAN and PAN card, and GST (or a reason plus a registration proof); Messaging also needs a website and its use; a store adds the payout bank and its licences. Showcase needs nothing beyond its own onboarding. Runbook: `infra/docs/KYB.md`.
- Uploaded documents are checked automatically: the PDF text layer or PaddleOCR (`POST /v1/ocr` on the AI gateway; the vision model while it's down), compared with the number, name, constitution and expiry given. Results are on `tenant_compliance_documents.analysis`; KYB documents are rows with `category = 'KYB'`.
- Gates: `POST /api/ecom/services/add` answers 409 `kyb_required` until the service's KYB is complete; the admin's service and KYC approvals answer 409 too (`force: true` to override). Messaging/Documents picked in the store wizard now get approval rows. Services approved before KYB stay approved.

## Platform ads and the ad-free add-on (added 2026-10-21)

- Every store host (flagship, `{slug}.jeffistores.in`, custom domains) loads the platform's Google AdSense account `ca-pub-3028325011384102` as Auto ads (`components/visitor/AdSense.tsx`, mounted in `app/layout.tsx`). Never on admin, ecom, business, forms, document, certificate or vault hosts, and not on login, signup, cart, checkout, account, review, subscribe or staff pages (`lib/analytics/adsense.ts` `adsAllowedOn`). `/ads.txt` is served on every host. `ADSENSE_DISABLED=1` switches ads off platform-wide.
- Without marketing-cookie consent only non-personalised ads are requested; the consent banner now shows on any store with ads, even one without its own Google tag.
- **Remove ads: Rs 500 / month** from the tenant wallet (top-ups already carry GST). Owner console → Billing → "Ads on your store" (`/api/ecom/billing/ad-free`, `lib/billing/ad-free.ts`). Stored on `tenants.ad_free_until` / `ad_free_renew`; the charge and the date extension run in one transaction, keyed `ad_free:<tenant>:<period start>`. The platform cron `ad_free_renew` (daily 05:00 IST) renews a day before the month ends and retries a short wallet for a week; ads come back as soon as `ad_free_until` passes (storefront cache 60 s). The storefront reads the store from middleware's `x-tenant-id`, and on a control-plane error keeps the store's last known answer (with none, it hides ads), so a paying store never shows one.
- Custom domains need their own AdSense site approval before ads serve on them.

## Showcase sites: hosting and AI design prices (added 2026-11-18)

- **Hosting:** the first month is free from the first publish, then Rs 200 / month from the workspace wallet (`showcase_renew` cron, `controller-service/src/lib/showcase/billing.ts`).
- **AI design:** the first design is free (platform-funded, `SHOWCASE_STUDIO_BUDGET_INR`, default Rs 150 of AI, enough for a full page on Opus); one that fails is continued free, within that budget. Every design after it (the studio's "Design this page again", or a new design after Start over) is a **redesign for a flat Rs 199** (`SHOWCASE_REDESIGN_PRICE_INR`) from the workspace wallet, whatever the AI uses. The Rs 199 is held on the wallet when the run starts (`ai_wallet_holds`, `runPaidGeneration` with `flat`) and kept only once the new page is saved; a run that fails, or whose process dies (the `ai_hold_sweep` cron), gets it all back. The AI may spend up to the free design's budget; what the AI uses is the platform's cost.
- A wallet that can't pay Rs 199 and keep its `min_balance` (Rs 0 unless an admin set one) gets a 402 `wallet_low` with the amount to add and a link to `/dashboard/wallet`, before anything runs. The client confirms the price it showed (`expect: 'paid'`, `priceInr`); a stale or missing price gets a 409 `price_changed` and the studio reloads it.

## Invoices / quotations / purchase orders live in document-service (added 2026-10-13)

- **Tenant document hosts** `invoice-{slug}.`, `quotation-{slug}.`, `purchaseorder-{slug}.jeffistores.in` are served by `document-service/` (`controller-service/src/tenant/public.tsx`: HTML viewer, `/<token>/json`, `/<token>/pdf`; also reachable as `/t/:app/:token`). The Next app no longer has `(business)/{invoice,quotation,purchaseorder}` pages or `api/public/{invoice,quotation,purchaseorder}` routes. Dev: middleware rewrites those hosts to `DOCUMENTS_URL`. Prod: the store's `documents` IngressRoute sends them to `{slug}-document-service`; the platform's own `invoice.`/`quotation.`/`purchaseorder.` hosts go to `jeffi-stores-document-service`.
- **Admin APIs** keep their URLs. `/api/admin/invoices/**`, `/api/admin/quotations/**`, `/api/admin/inventory/po/**` (incl. receive/GRN), `/api/admin/business/rfqs/[id]/convert-to-quotation`, `/api/admin/orders/[id]/einvoice` and `/api/orders/[id]/invoice` are thin Next routes: `authenticateAdmin` + scope check, then `controller-service/src/lib/documents/proxy.ts` forwards to document-service with an HMAC service token carrying `adminId/role/scopes` (or `userId` for the customer invoice download). Handlers are the lifted monolith code under `document-service/src/admin/**` (Next shim in `controller-service/src/shim.ts`).
- **Data access**: `infra/shared/tenancy` resolves the tenant from the control plane (`tenant_infra`) and opens a per-tenant pg pool (IAM auth; `localhost` endpoint uses `DATABASE_URL` creds in dev). It exposes the monolith's `query/queryOne/queryMany/getClient/withTransaction` names (audit `admin_id` set from the token) so lifted code is a path rewrite. Tenant S3 upload via `uploadInvoicePDF`.
- **Numbering / PDF from the monolith** (checkout, Razorpay webhooks, subscription cycles, COD remittance): `controller-service/src/lib/documents/invoice.ts` is now a client → `POST /orders/:id/invoice/{draft,number,generate}` on document-service. `assignInvoiceNumber` runs in the service's own transaction after the order transaction commits (idempotent).
- **Emails** from the service (invoice/quotation/PO finalized, business invoice) go through messaging-service (`internal: true`, priced with the margin like any send), not the monolith's SMTP; the online-order "status update with PDF attachment" became the invoice-finalized email with the view link (no attachments in messaging-service yet).
- Also moved: PO receive/GRN (`po/[id]/receive` + receive drafts) and `business/rfqs/[id]/convert-to-quotation`. Still in the monolith: legacy `admin/cash-sale/**`, `receipt-pdf.ts` and `store-logo.ts` (packing-slip/brochure/legacy receipt).
- E2E verified locally (scratch script, 49 checks): invoice draft→finalize→edit→amend→publish, cash sale, quotation→PDF→convert-to-invoice, PO draft→create→receive (GRN)→public page, e-invoice stub, RFQ→quotation, stock deltas on each step, emails logged in messaging-service.
- On the platform's own host the proxy sends the platform tenant id; document-service serves it from the main DB (`runAsPlatform`, `platformPool`).
- Env (`jeffi/services/local`): `DATABASE_URL`, `AWS_*`, `S3_BUCKET_NAME`, `RAZORPAY_KEY_*`, `SES_FROM_EMAIL`, `DEV_PUBLIC_PORT`; prod also needs `RDS_USER`, `EINVOICE_*`.
