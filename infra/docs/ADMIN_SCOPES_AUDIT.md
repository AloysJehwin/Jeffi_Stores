# Admin scopes audit (2026-12-01)

Every scope in `infra/shared/store-core/src/lib/auth/scopes.ts` (`ADMIN_SCOPES`): what it is for, the pages it opens,
the APIs it guards, and how read and write behave. The audit also covers the role and plan changes that landed
with it (the store-admin `administrator` role retired, plan-locked pages shown instead of hidden), and the role
ranks added on 2026-12-17 (Owner > Manager > Staff, see "Roles and their ceiling").

## Who holds which scopes

| Who | Scopes they hold (`scopeGrant` in `lib/auth/auth-sessions.ts`) |
|---|---|
| `super_admin` (Owner) on a store | Every store scope the store's plan sells (`plan_features`), live, plus the scopes every plan sells (`everyPlan`: `team:*`, `credentials:*`). Scopes the plan doesn't sell are `lockedScopes`. |
| `super_admin` on the flagship | Every store scope (`TENANT_SCOPE_KEYS`). The flagship has no plan, so nothing is ever locked. |
| `admin` (Manager), `moderator` (Staff) | The scopes the owner ticked for them, up to the role's ceiling (`roleMayHold`), cut down to what the plan sells. Ticked scopes the plan no longer sells are `lockedScopes`; ticked scopes above the role are dropped. |
| Controller session (controller.<root>) | Presents to admin-API handlers as `CONTROLLER_SESSION_ROLE` (`'administrator'`), which `hasScope` lets through; the controller's own role scopes (`lib/controller-auth/roles.ts`) are checked first, in middleware and `principalGate`. Never a store admin. |
| API tokens (`jfc_`), service accounts (`jsa_`, certificates) | The holder's scopes (narrowed to what the token asked for), cut down to the plan, through the same `effectiveScopes`. A narrowed owner token acts as `admin` and a service account ranks with Manager, so neither holds an Owner scope. |

The store-admin `administrator` role is gone: `admins.role` is `super_admin`, `admin` or `moderator` (plus
internal `service_account` rows). The migrations `2026-12-01_admins_retire_administrator.sql`
(storefront-service) and `2026-12-01_auth_sessions_retire_administrator.sql` (admin-service) turn old rows into
`super_admin`. Until they run, `storeAdminRole()` reads a leftover `administrator` row as `super_admin`.

## Roles and their ceiling

The stored keys are unchanged; only the names users see changed (`storeRoleLabel()`, i18n `team.roles.*`):

| Stored key | Shown as | Rank |
|---|---|---|
| `super_admin` | Owner | 3 |
| `admin` | Manager | 2 (service accounts too) |
| `moderator` | Staff | 1 |

Each scope may carry a `minRole` (`ADMIN_SCOPES` in `scopes.ts`): the lowest role that may hold it. That is the one
role → scope map. `hasScope` refuses a scope above the caller's role whatever was ticked or stored, and `scopeGrant`
drops it from the session, so the sidebar, search, pages, API handlers, server actions, the admin assistant, API
tokens, the public API and the CLI manifest all follow it. The team pickers offer only what the chosen role may
hold, and `PATCH /api/admin/users/[id]` strips scopes above a new role. Never write a role check for an owner area:
give it an Owner scope.

| Settings area | Who | Scope |
|---|---|---|
| Account, Account security, own CLI and extension tokens, Numbers (read-only), Team hub, Setup guide (view) | Everyone | `settings:read`, `team_hub:*`, `setup_guide:read` |
| Site builder, Homepage, Site controls, Admin assistant, Daily email | Owner + Manager | `settings:write` (`minRole: 'admin'`) |
| Controls, Inflation, Audit log | Owner + Manager | `controls:*`, `inflation:*`, `audit:read` (`minRole: 'admin'`) |
| Team (invite, roles and access, deactivate or delete, reset 2FA or mobile, insights), everyone's CLI tokens, team export | Owner | `team:read` / `team:write` |
| Service accounts | Owner | `service_accounts:*` (`minRole: 'super_admin'`) |
| Providers, payment keys and payout accounts (Razorpay, PhonePe, UPI ID, bank account), own OAuth and Meta apps, WhatsApp number link and store-wide WhatsApp settings | Owner | `credentials:read` / `credentials:write` |
| Marking setup steps done | Owner | `setup_guide:write` (in `hasScope`) |

`team:*` and `credentials:*` are `everyPlan`: never plan-locked. `admin-service/integration-tests/api-db/scope-matrix.test.ts`
proves a lower role gets 403 on each top-role endpoint.

## How a scope is enforced

| Layer | No `:read` | `:read` without `:write` |
|---|---|---|
| Sidebar, mobile nav, search (`lib/admin/nav.ts`, `lib/admin/search/registry.ts`) | Link hidden. | Link shown. |
| Page gate (`middleware.ts`, `getScopeForPath`) | 403 "Insufficient permissions". If the role grants it but the plan doesn't: the plan-locked screen instead (`/admin/plan-locked`, with an Upgrade plan button for the owner). | Page opens. Add / new / edit form pages (any `/add`, `/new`, `/edit` segment) need the area's `:write`; a read-only member is sent to the record's view or the list. |
| Page UI (`AdminScopesContext`: `useCanWrite`, `RequireWrite`, `useCanUseAi`; or a server-derived `canWrite`) | — | No add, edit, delete, save, bulk-action or import controls; forms are read-only. `admin-service/tests/lib/admin-client-write-gate.test.ts` fails on a mutating client view with no write gate. |
| API path gate (`middleware.ts`, `getScopeForPath` for `/api/admin/*`) | 403. Plan-locked scopes are refused the same way: the backend is unchanged. | Read endpoints answer. |
| API handler (`requireAdminScope`, `hasScope`, helpers) | — | Every mutating handler checks a `:write` (or `:approve` / `settings_write`) scope and answers 403. `admin-service/tests/lib/admin-write-scope-audit.test.ts` fails on one that doesn't. |
| Server actions (`'use server'` in admin pages) | — | Each mutating action checks its `:write` scope itself: a server action can be called from any admin page, so the page gate does not cover it. |

Special cases in `hasScope`: `notifications:read` and `setup_guide:read` are granted to every admin (shell chrome,
sold on every plan); `setup_guide:write` to the store owner. `:write` implies `:read` for the same area. The legacy
parents in `LEGACY_SCOPE_PARENTS` (same-plan-tier splits only) still satisfy their children.

## Scope by scope

Pages: the admin routes the scope opens (`getScopeForPath`; a count is the number of pages under that path). APIs:
for a `:read` scope, the `/api/admin` prefixes whose path gate it is; for a `:write` (or `:approve`) scope, the
prefixes whose handlers check it. Read/write behaviour follows the table above unless the next sections say
otherwise. Headings are the scope groups in `ADMIN_SCOPES`, not the sidebar sections.

### Dashboard

| Scope | Intent | Pages | APIs (read gate → handlers) |
|---|---|---|---|
| `dashboard:read` | View dashboard analytics and traffic reports | `/admin`, `/admin/dashboard`, `/admin/drafts` | `/api/admin/dashboard` (2) |
| `notifications:read` | View the admin notification feed (bell) | — | `/api/admin/notifications` (2) |
| `setup_guide:read` | View the setup checklist and what is left to connect | `/admin/setup` | `/api/admin/setup-guide` (3) |
| `setup_guide:write` | Mark setup steps applied, approved or skipped | (same pages: forms, buttons) | `/api/admin/setup-guide` (3) (handlers) |

### Catalogue

| Scope | Intent | Pages | APIs (read gate → handlers) |
|---|---|---|---|
| `products:read` | View products, variants, images and units | `/admin/data-source`, `/admin/products` (7) | `/api/admin/brochure` (2), `/api/admin/data-source` (13), `/api/admin/products` (36) |
| `products:write` | Create, edit and delete products, variants, images and units | (same pages: forms, buttons) | `/api/admin/ai` (2), `/api/admin/brochure`, `/api/admin/data-source` (7), `/api/admin/draft-locks`, `/api/admin/drive` (2), `/api/admin/editor-sessions`, `/api/admin/media` (2), `/api/admin/products` (29), `/api/admin/uploads` (handlers) |
| `categories:read` | View product categories and brands | `/admin/categories` (6) | `/api/admin/categories` (7) |
| `categories:write` | Create, edit and delete categories and brands | (same pages: forms, buttons) | `/api/admin/ai` (2), `/api/admin/categories` (6), `/api/admin/draft-locks`, `/api/admin/editor-sessions`, `/api/admin/uploads` (handlers) |
| `brands:read` | View product brands | `/admin/brands` (6) | `/api/admin/brands` (4) |
| `brands:write` | Create, edit and delete product brands | (same pages: forms, buttons) | `/api/admin/ai` (2), `/api/admin/brands` (3), `/api/admin/draft-locks`, `/api/admin/editor-sessions`, `/api/admin/uploads` (handlers) |
| `catalog_enrichment:read` | View AI-powered catalog enrichment suggestions | `/admin/catalog-enrichment` | `/api/admin/catalog-enrichment` (9) |
| `catalog_enrichment:write` | Use AI tools (field enrichment, AI fill, email and campaign copy, images) and run bulk catalog enrichment | (same pages: forms, buttons) | `/api/admin/catalog-enrichment` (6) (handlers) |
| `merchant_sync:read` | View Google/Amazon merchant feed sync status | `/admin/merchant`, `/admin/merchant-sync` | `/api/admin/merchant` (15) |
| `merchant_sync:write` | Run and manage Google/Amazon merchant feed synchronization | (same pages: forms, buttons) | `/api/admin/channels` (3), `/api/admin/integrations` (6), `/api/admin/merchant` (9) (handlers) |
| `merchant_sync:settings_write` | Change Google Merchant Center shipping settings, return policies and promotions | (same pages: forms, buttons) | `/api/admin/merchant` (handlers) |
| `amazon:read` | View Amazon listing health, Buy Box, fees, orders and sales reports | `/admin/amazon` | `/api/admin/amazon` (8) |
| `amazon:write` | Connect Amazon, refresh data and fix listings | (same pages: forms, buttons) | `/api/admin/amazon`, `/api/admin/channels` (4), `/api/admin/integrations` (handlers) |
| `amazon_pricing:write` | Change Amazon prices and manage repricer rules | (same pages: forms, buttons) | `/api/admin/amazon` (2) (handlers) |
| `myntra:read` | View Myntra orders, returns, listings, stock, settlements and alerts | `/admin/myntra` | `/api/admin/myntra` (12) |
| `myntra:write` | Connect Myntra, map listings, push stock and import settlements | (same pages: forms, buttons) | `/api/admin/channels` (3), `/api/admin/myntra` (7) (handlers) |
| `ajio:read` | View AJIO orders, returns, listings, stock, settlements and alerts | `/admin/ajio` | `/api/admin/ajio` (13) |
| `ajio:write` | Connect AJIO, map listings, push stock and import settlements | (same pages: forms, buttons) | `/api/admin/ajio` (7), `/api/admin/channels` (3) (handlers) |
| `flipkart:read` | View Flipkart shipments, returns, listings, stock, settlements and alerts | `/admin/flipkart` | `/api/admin/flipkart` (13) |
| `flipkart:write` | Connect Flipkart, map and submit listings, push stock and import settlements | (same pages: forms, buttons) | `/api/admin/channels` (3), `/api/admin/flipkart` (7) (handlers) |
| `vault:read` | View digital files and vault access logs | — | — |
| `vault:write` | Upload, replace and delete digital files; set download permissions | (same pages: forms, buttons) | `/api/admin/products` (handlers) |
| `drive:read` | Browse Drive folders shared with you, view and download files | `/admin/drive` | `/api/admin/drive` (12) |
| `drive:write` | Upload, rename, move, share and delete Drive files and folders | (same pages: forms, buttons) | `/api/admin/drive` (9) (handlers) |

### Orders

| Scope | Intent | Pages | APIs (read gate → handlers) |
|---|---|---|---|
| `amazon_orders:write` | Import Amazon orders into Orders and push stock to Amazon | (same pages: forms, buttons) | `/api/admin/amazon` (3) (handlers) |
| `myntra_orders:write` | Accept, reject and dispatch Myntra orders, and handle Myntra returns | (same pages: forms, buttons) | `/api/admin/myntra` (2) (handlers) |
| `ajio_orders:write` | Accept, reject and dispatch AJIO orders, and handle AJIO returns | (same pages: forms, buttons) | `/api/admin/ajio` (3) (handlers) |
| `flipkart_orders:write` | Pack, dispatch and cancel Flipkart shipments, and handle Flipkart returns | (same pages: forms, buttons) | `/api/admin/flipkart` (3) (handlers) |
| `subscriptions:read` | View customer subscriptions and their cycles | `/admin/subscriptions` (3) | `/api/admin/subscriptions` (4) |
| `subscriptions:write` | Cancel, pause, resume and sync customer subscriptions | (same pages: forms, buttons) | `/api/admin/subscriptions` (handlers) |

### Sales

| Scope | Intent | Pages | APIs (read gate → handlers) |
|---|---|---|---|
| `orders:read` | View orders, shipment status and documents | `/admin/orders` (3) | `/api/admin/inventory` (2), `/api/admin/orders` (45) |
| `orders:write` | Update orders, create shipments, cancel and manage fulfilment | (same pages: forms, buttons) | `/api/admin/orders` (27), `/api/admin/returns` (2) (handlers) |
| `returns:read` | View return requests | `/admin/returns` | `/api/admin/returns` (4) |
| `returns:write` | Approve, reject and process return requests and refunds | (same pages: forms, buttons) | `/api/admin/returns` (2) (handlers) |
| `replacements:read` | View replacement requests | `/admin/replacements` | `/api/admin/replacements` (3) |
| `replacements:write` | Process replacement requests and issue replacement orders | (same pages: forms, buttons) | `/api/admin/returns` (2) (handlers) |
| `quotations:read` | View and download B2B quotations | `/admin/quotations` (3) | `/api/admin/quotations` (8) |
| `quotations:write` | Create, edit and convert B2B quotations to invoices | (same pages: forms, buttons) | `/api/admin/draft-locks`, `/api/admin/quotations` (4), `/api/admin/razorpay` (handlers) |
| `enquiries:read` | See enquiries of IndiaMART, TradeIndia and JustDial | `/admin/enquiries` (3) | `/api/admin/enquiries` |
| `enquiries:write` | Work on enquiries and connect the sites | (same pages: forms, buttons) | `/api/admin/enquiries` (handlers) |
| `invoices:read` | View invoices and invoice details | `/admin/cash-sale` (3), `/admin/invoices` (3) | `/api/admin/cash-sale` (5), `/api/admin/invoices` (14), `/api/admin/orders` |
| `invoices:write` | Create offline invoices, cash sales and manage invoice drafts | (same pages: forms, buttons) | `/api/admin/cash-sale`, `/api/admin/draft-locks`, `/api/admin/invoices` (10), `/api/admin/orders` (handlers) |
| `customers:read` | View customer accounts, notes, tags, activity and support chats | `/admin/customers` (3), `/admin/support` | `/api/admin/customer-tag-definitions`, `/api/admin/customers` (17), `/api/admin/support` (13) |
| `customers:write` | Edit customer accounts, add notes, tags, manage CRM tasks and reply in support chats | (same pages: forms, buttons) | `/api/admin/customer-tag-definitions`, `/api/admin/customers` (8), `/api/admin/support` (6), `/api/admin/users` (handlers) |
| `whatsapp:read` | Read the WhatsApp chats on the store's number, with each customer's orders, quotations and payments | `/admin/whatsapp` | `/api/admin/whatsapp` (all) |
| `whatsapp:write` | Reply on WhatsApp, send templates, products, documents and payment links, assign chats and use the AI suggestions | (same page: composer, actions) | `/api/admin/whatsapp` (handlers); linking/unlinking the number and the store-wide AI settings also need the store owner |
| `crm:read` | View the CRM pipeline, deals and customer relationship data | `/admin/crm` | `/api/admin/crm` (3) |
| `crm:write` | Manage CRM pipeline stages, deals and customer relationships | (same pages: forms, buttons) | `/api/admin/customers` (handlers) |
| `tasks:read` | View team tasks and follow-ups | `/admin/tasks` | `/api/admin/tasks` (3) |
| `tasks:write` | Create, assign and complete team tasks | (same pages: forms, buttons) | — |

### Fulfilment

| Scope | Intent | Pages | APIs (read gate → handlers) |
|---|---|---|---|
| `delhivery:read` | View Delhivery pickup requests and scheduling | `/admin/delhivery`, `/admin/pay` (2), `/admin/wallet` | `/api/admin/delhivery` (9), `/api/admin/financial` (9) |
| `delhivery:write` | Schedule and manage Delhivery pickup requests | (same pages: forms, buttons) | `/api/admin/delhivery` (4), `/api/admin/financial` (6) (handlers) |
| `packing_slips:read` | View and download packing slips | `/admin/packing-slips` | `/api/admin/packing-slips` (6) |
| `packing_slips:write` | Generate bulk packing slips | (same pages: forms, buttons) | `/api/admin/packing-slips` (2) (handlers) |
| `labels:read` | View label generator | `/admin/labels` | `/api/admin/labels` (6) |
| `labels:write` | Generate and download product labels with QR codes and barcodes | (same pages: forms, buttons) | `/api/admin/labels` (2) (handlers) |
| `quick_scan:read` | View QuickScan interface | `/admin/scan` | — |
| `quick_scan:write` | Scan and update order shipping status | (same pages: forms, buttons) | `/api/admin/scan` (handlers) |

### Marketing

| Scope | Intent | Pages | APIs (read gate → handlers) |
|---|---|---|---|
| `reviews:read` | View product reviews | `/admin/reviews` | `/api/admin/reviews` (3) |
| `reviews:write` | Approve, reject and moderate product reviews | (same pages: forms, buttons) | `/api/admin/reviews` (handlers) |
| `coupons:read` | View discount coupons and Razorpay bank offers | `/admin/coupons` (6), `/admin/offers` (4) | `/api/admin/coupons` (8), `/api/admin/offers` (2), `/api/admin/product-offers` (6) |
| `coupons:write` | Create, edit and delete discount coupons | (same pages: forms, buttons) | `/api/admin/ai` (4), `/api/admin/coupons` (5), `/api/admin/draft-locks`, `/api/admin/drive` (2), `/api/admin/editor-sessions`, `/api/admin/media` (2), `/api/admin/offers`, `/api/admin/product-offers` (6) (handlers) |
| `review_forms:read` | View Google review incentive forms and submissions | `/admin/review-forms` (6) | `/api/admin/review-forms` (7) |
| `review_forms:write` | Create and manage Google review incentive forms | (same pages: forms, buttons) | `/api/admin/draft-locks`, `/api/admin/editor-sessions`, `/api/admin/review-forms` (5) (handlers) |
| `mailer:read` | View email campaigns and audience previews | `/admin/mailer` (4), `/admin/marketing` (4) | `/api/admin/mailer` (10), `/api/admin/marketing` (2) |
| `mailer:write` | Create, send and schedule email campaigns to customers | (same pages: forms, buttons) | `/api/admin/ai-generate-email`, `/api/admin/ai` (2), `/api/admin/draft-locks`, `/api/admin/editor-sessions`, `/api/admin/mailer` (9), `/api/admin/orders` (4), `/api/admin/uploads` (handlers) |
| `templates:read` | View email, SMS and WhatsApp message templates | `/admin/marketing` | `/api/admin/messaging-templates` (6) |
| `templates:write` | Edit message templates and submit WhatsApp templates for approval | (same pages: forms, buttons) | `/api/admin/ai` (5), `/api/admin/mailer`, `/api/admin/media` (2), `/api/admin/messaging-templates` (5), `/api/admin/uploads` (handlers) |
| `campaigns:read` | View marketing campaigns | `/admin/campaigns` (8), `/admin/customer-programs`, `/admin/loyalty`, `/admin/referrals` | `/api/admin/campaigns` (20), `/api/admin/customer-programs` (2), `/api/admin/loyalty` (2), `/api/admin/referrals` |
| `campaigns:write` | Create and manage marketing campaigns | (same pages: forms, buttons) | `/api/admin/ai` (2), `/api/admin/campaigns` (12), `/api/admin/draft-locks`, `/api/admin/editor-sessions`, `/api/admin/integrations`, `/api/admin/loyalty` (2), `/api/admin/mailer`, `/api/admin/referrals`, `/api/admin/uploads` (handlers) |
| `traffic:read` | View storefront traffic and visitor analytics | `/admin/traffic` | `/api/admin/traffic` (2) |
| `google_ads:read` | View Google Ads performance, campaigns, keywords and sync status | `/admin/google-ads` | `/api/admin/google-ads` (32), `/api/admin/integrations` |
| `google_ads:write` | Connect or disconnect a Google Ads account and run an Ads sync | (same pages: forms, buttons) | `/api/admin/google-ads` (12), `/api/admin/integrations` (2) (handlers) |
| `google_ads_campaigns:write` | Create Google Ads campaigns and change budgets, bids, keywords, ads, assets and recommendations | (same pages: forms, buttons) | `/api/admin/ai` (2), `/api/admin/draft-locks`, `/api/admin/google-ads` (12) (handlers) |
| `amazon_ads:read` | View Amazon Sponsored Products performance, campaigns, keywords and search terms | `/admin/amazon-ads` | `/api/admin/amazon-ads` (4), `/api/admin/integrations` (2) |
| `amazon_ads:write` | Connect Amazon Ads and change campaigns, budgets, bids, keywords and negatives | (same pages: forms, buttons) | `/api/admin/amazon-ads` (3), `/api/admin/channels` (2), `/api/admin/integrations` (2) (handlers) |
| `myntra_ads:read` | View Myntra Ads spend, sales, campaigns and products from imported reports | `/admin/myntra-ads` | `/api/admin/myntra-ads` (2) |
| `myntra_ads:write` | Import Myntra Ads reports from the Myntra Partner Portal | (same pages: forms, buttons) | `/api/admin/channels` (2), `/api/admin/myntra-ads` (handlers) |
| `ajio_ads:read` | View AJIO Ads spend, sales, campaigns and products from imported reports | `/admin/ajio-ads` | `/api/admin/ajio-ads` (2) |
| `ajio_ads:write` | Import AJIO Ads reports from the AJIO Seller Central | (same pages: forms, buttons) | `/api/admin/ajio-ads`, `/api/admin/channels` (2) (handlers) |
| `flipkart_ads:read` | View Flipkart Ads spend, sales, campaigns and products from imported reports | `/admin/flipkart-ads` | `/api/admin/flipkart-ads` (2) |
| `flipkart_ads:write` | Import Flipkart Ads reports from the Flipkart Ads console | (same pages: forms, buttons) | `/api/admin/channels` (2), `/api/admin/flipkart-ads` (handlers) |
| `meta_ads:read` | View Facebook and Instagram ads performance and Conversions API health | `/admin/meta-ads` | `/api/admin/integrations` (2), `/api/admin/meta-ads` (6) |
| `meta_ads:write` | Connect a Meta ad account and run a Meta Ads sync | (same pages: forms, buttons) | `/api/admin/channels` (3), `/api/admin/integrations` (2), `/api/admin/meta-ads` (2) (handlers) |
| `meta_ads_campaigns:write` | Create Meta campaigns and change budgets, ad sets and ads | (same pages: forms, buttons) | `/api/admin/ai` (2), `/api/admin/meta-ads` (2), `/api/admin/uploads` (handlers) |
| `social:read` | View social posts, the calendar, insights and the social inbox | `/admin/social-posts` | `/api/admin/social-posts` (5), `/api/admin/social` (18) |
| `social:write` | Connect social accounts, write and schedule posts, reply to comments | (same pages: forms, buttons) | `/api/admin/ai` (4), `/api/admin/channels` (2), `/api/admin/drive` (2), `/api/admin/integrations` (2), `/api/admin/media` (2), `/api/admin/social-posts` (5), `/api/admin/social` (13), `/api/admin/uploads` (handlers) |
| `social:approve` | Approve social posts that need sign-off before they publish | (same pages: forms, buttons) | `/api/admin/social-posts` (2) (handlers) |

### Finance

| Scope | Intent | Pages | APIs (read gate → handlers) |
|---|---|---|---|
| `financial:read` | View payables, receivables, P&L and financial summaries | `/admin/financial` (4) | `/api/admin/financial` (22), `/api/admin/integrations` (3), `/api/admin/payments` (2) |
| `financial:write` | Record payments, process payouts and sync financial data | (same pages: forms, buttons) | `/api/admin/channels` (2), `/api/admin/financial` (5), `/api/admin/integrations` (2), `/api/admin/payments` (handlers) |
| `inventory:read` | View stock levels, purchase orders, suppliers and movements | `/admin/inventory` (2), `/admin/purchase-orders` (2), `/admin/suppliers` (5) | `/api/admin/inventory` (17), `/api/admin/purchase-orders` (3), `/api/admin/suppliers` (6) |
| `inventory:write` | Manage stock, raise purchase orders and update supplier records | (same pages: forms, buttons) | `/api/admin/draft-locks`, `/api/admin/editor-sessions`, `/api/admin/inventory` (13), `/api/admin/suppliers` (2) (handlers) |
| `shelving:read` | View warehouse shelving and bin locations | `/admin/shelving` | `/api/admin/shelving` (8) |
| `shelving:write` | Manage warehouse shelving, bins and stock locations | (same pages: forms, buttons) | `/api/admin/shelving` (6) (handlers) |
| `gst:read` | View GST reports, GSTR summaries and tax compliance tools | `/admin/gst` | `/api/admin/gst` (5) |
| `gst:write` | File GST returns and manage compliance actions | (same pages: forms, buttons) | `/api/admin/gst` (2) (handlers) |

### AI

| Scope | Intent | Pages | APIs (read gate → handlers) |
|---|---|---|---|
| `agent:read` | View AI agent conversations and tool call logs | `/admin/agent` (3) | `/api/admin/agent` (14) |
| `agent:write` | Use the AI admin assistant; approve and reject proposed tool actions | (same pages: forms, buttons) | `/api/admin/agent` (8) (handlers) |

### Business

| Scope | Intent | Pages | APIs (read gate → handlers) |
|---|---|---|---|
| `business_customers:read` | View business partner accounts and approval status | `/admin/business` (3) | `/api/admin/business` (6) |
| `business_customers:write` | Manage business partner accounts, approvals and discounts | (same pages: forms, buttons) | `/api/admin/business` (2), `/api/admin/users` (handlers) |
| `business_rfqs:read` | View business partner RFQ requests | `/admin/business` (3) | `/api/admin/business` (7) |
| `business_rfqs:write` | Respond to and manage business partner RFQ requests | (same pages: forms, buttons) | `/api/admin/business` (4), `/api/admin/draft-locks` (handlers) |

### Settings

| Scope | Intent | Pages | APIs (read gate → handlers) |
|---|---|---|---|
| `inflation:read` | View bulk price adjustment history and logs | `/admin/inflation` | `/api/admin/inflation` (5) |
| `inflation:write` | Run and rollback bulk price adjustments via inflation tool | (same pages: forms, buttons) | `/api/admin/inflation` (2) (handlers) |
| `settings:read` | View system settings and configuration | `/admin/settings` (4) | `/api/admin/certificates`, `/api/admin/edd-settings` (2), `/api/admin/hero-slides` (4), `/api/admin/homepage` (2), `/api/admin/site-builder` (19), `/api/admin/site-controls` (3), `/api/admin/users` (4) |
| `settings:write` | Edit store settings: Site controls, Site builder, Homepage, the admin assistant and the daily email (Manager and up) | `/admin/settings/site-builder`, `/admin/settings/site-controls`, `/admin/settings/homepage` | `/api/admin/ai` (5), `/api/admin/draft-locks`, `/api/admin/drive` (2), `/api/admin/edd-settings`, `/api/admin/editor-sessions`, `/api/admin/hero-slides` (4), `/api/admin/homepage-draft` (3), `/api/admin/homepage-sections` (2), `/api/admin/homepage` (2), `/api/admin/media` (2), `/api/admin/settings` (7), `/api/admin/sign-in-methods`, `/api/admin/site-builder` (18), `/api/admin/site-controls` (2), `/api/admin/template-variables` (2), `/api/admin/uploads` (handlers) |
| `controls:read` | View site controls, feature flags and background job status | `/admin/controls` | `/api/admin/controls` (4) |
| `controls:write` | Toggle feature flags, site controls and run background jobs | (same pages: forms, buttons) | `/api/admin/controls` (2) (handlers) |
| `audit:read` | View system audit logs, cron job history and agent tool call logs | `/admin/audit` | `/api/admin/audit` (6), `/api/admin/cron` (3) |
| `audit:write` | Post audit log entries from service accounts and automated systems | (same pages: forms, buttons) | `/api/admin/audit` (handlers) |
| `service_accounts:read` | View M2M service accounts and their status | `/admin/service-accounts` (2) | `/api/admin/service-accounts` (3) |
| `service_accounts:write` | Create, revoke and manage M2M service accounts and certificates | (same pages: forms, buttons) | `/api/admin/service-accounts` (3) (handlers) |
| `team:read` | View team members, their roles and access, and everyone's CLI tokens (Owner) | `/admin/team` | `/api/admin/users`, `/api/admin/team` (2), `/api/admin/cli/tokens?all=1` |
| `team:write` | Invite, edit, deactivate and remove team members; change roles and access; reset their sign-in (Owner) | (same pages: forms, buttons) | `/api/admin/users` (3), `/api/admin/cli/tokens/[id]` (any member's), MFA reset (handlers) |
| `credentials:read` | View the store's providers and payment accounts (Owner) | Settings → Providers | `/api/admin/settings/providers`, `/api/admin/settings/ai-enrichment`, own-app panels |
| `credentials:write` | Change providers, payment gateway keys, the UPI ID and bank account, the store's own app credentials and the WhatsApp number link (Owner) | (same pages: forms, buttons) | `/api/admin/integrations/{razorpay,phonepe,upi,oauth-app,meta-app}`, bank account fields of `/api/admin/settings`, `/api/admin/whatsapp/{connect,settings,profile,templates,commerce}` (handlers) |

### Ecom Store

| Scope | Intent | Pages | APIs (read gate → handlers) |
|---|---|---|---|
| `ecom_customers:read` (controller only) | View SaaS tenant stores, plans and status | — | — |
| `ecom_customers:write` (controller only) | Manage SaaS tenants: suspend, resume, terminate, change plan | (same pages: forms, buttons) | — |
| `ecom_instances:read` (controller only) | View per-tenant EC2/RDS/nginx/CDN/cert infrastructure status | — | — |
| `ecom_billing:read` (controller only) | View tenant subscriptions, settlement ledger and payouts | — | — |
| `ecom_billing:write` (controller only) | Manage tenant subscriptions, adjust settlements, trigger payouts and edit the AI and server price lists | (same pages: forms, buttons) | — |
| `ecom_outreach:read` (controller only) | View outreach programs, lists, contacts, calls and the audit trail | — | — |
| `ecom_outreach:write` (controller only) | Run outreach programs: enable, set caps and windows, import lists, suppress and requeue contacts | (same pages: forms, buttons) | — |

## What the audit fixed

| Finding | Fix |
|---|---|
| Server actions checked no scope. A Next server action can be called from any admin page, so a member who could open any page could create a brand, start a product, coupon or supplier draft, raise a purchase order or change the homepage. | `requireActionScope('<area>:write')` (`lib/auth/action-scope.ts`) opens all 24 actions in 20 files (brands, categories, coupons, offers, products, purchase orders, suppliers, review forms, campaigns, homepage). Product create/update keep their own `productsWriteError()` check. The audit test fails on a new action without one. |
| Add / new / edit pages opened for read-only members (gated on `:read`); only the save failed. | Middleware sends a read-only member from any `/add`, `/new` or `/edit` page to the record's view or the list (`formPageNeedsWrite`). |
| The write-scope audit test passed a whole route file if any handler in it checked a `:write` scope. | The test checks each mutating handler on its own (including `export const POST = …` and re-exports), through a file-local helper or a recognised lib helper. Per-handler allowlist entries carry reasons. |
| `products/[id]` DELETE checked only the owner role. | Also needs `products:write`. |
| Edit links, draft panels, "Add"/"Create"/"New message" buttons and brochure buttons showed for read-only members (brands, categories, coupons, offers, review forms, suppliers, products, campaigns, messaging, purchase-order drafts; product links in Products and Returns overviews). | Hidden without the area's `:write`; product names link to the view page instead of the editor. |
| `DraftRowActions` gated Publish/Discard on `orders:write` for every entity. | `writeScope` is a required prop; each list passes its own. Since removed: the drafts list publishes on each row, gated on that row's `writeScope`. |
| Messaging (mailer) Send, row and mobile controls checked `campaigns:write`; the mailer APIs need `mailer:write`. | Gated on `mailer:write`. |
| Offers' product lists needed `coupons:write` to read. | `coupons:read`. |
| GETs with no scope check: Site builder AI page and site, template variables, media videos, scan/product. | Each checks a read scope (template variables, media and scan accept any of the areas that use them). |
| Admin API prefixes with no path scope, so only the handler refused. | `getScopeForPath` maps product-offers (`coupons:read`), site-builder, hero-slides, homepage*, edd-settings (`settings:read`), dashboard (`dashboard:read`), marketing/messaging (`mailer:read`), customer-tag-definitions (`customers:read`), brochure (`products:read`). Shared helpers (scan, media, template-variables) and change-log (`audit:read` in the handler) stay unmapped. |
| The flagship's owner held only the scopes stored on its row (8 locally) and reached everything through the administrator bypass. | `scopeGrant`: the flagship `super_admin` holds every store scope. `storedAdminScopes()` (`lib/auth/stored-scopes.ts`) gives the same answer where a role is read straight from `admins`: Site controls, Homepage, draft hand-over candidates, ops-email attachments. |
| Pages outside the plan were hidden, so an owner couldn't tell what an upgrade buys. | They show in the sidebar, mobile nav and search with a lock; the page is the plan-locked screen (what it does, which plan includes it, Upgrade plan for the owner → ecom Plan & servers). APIs still refuse. |

## Behaviour per scope, where it differs from the table

- `notifications:read`, `setup_guide:read`: every admin; `setup_guide:write`: the store owner (in `hasScope`).
- `settings:read`: opens the Settings hub (Account, Account security, Numbers read-only, CLI & tokens). Team needs `team:read`, Providers `credentials:read`, Service accounts `service_accounts:read`, Audit log `audit:read`. Site builder, Homepage and Site controls (sidebar, Online store) need `settings:write` to open at all, their read APIs included.
- `customers:read` also opens Support (Conversations); `customers:write` replies there.
- `whatsapp:read` opens Conversations > WhatsApp (chats on the store's own number; read-only members get no composer or actions); `whatsapp:write` replies and acts there. Link / unlink and the store-wide AI settings: `credentials:write` (the owner) with `whatsapp:write`. A `whatsapp:*` gate only reaches chats on the store's linked number (`channel = 'whatsapp'`, `wa_provider = 'meta'`); Support keeps web, app, email and Jeffi-assigned numbers. Sold on every store plan.
- `invoices:read` also opens Cash sale; `delhivery:read` also opens Wallet (every plan with the platform's Delhivery).
- `financial:*` decides the payments shoppers record. A store outside India whose plan doesn't sell it: `orders:read` shows one order's payment, `orders:write` approves or rejects it (`lib/payments/bank-transfer/access.ts`), because it can be paid no other way.
- `products:read` also opens Data source.
- `campaigns:read` also opens Programs, Loyalty and Referrals; `mailer:read` Messaging; `templates:read` Templates.
- Legacy parents (`LEGACY_SCOPE_PARENTS`): `orders:*` still satisfies `delhivery:*`, `inventory:*` `shelving:*`, `mailer:*` `campaigns:*` and `templates:*`, `campaigns:*` `social:*`, `inflation:*` `controls:*`, `customers:*` `whatsapp:*` (WhatsApp chats lived in Support before the WhatsApp page).
- `ecom_*` scopes are controller-only: never offered to a store admin (`TENANT_SCOPE_KEYS`, the team scope grid), and their pages and APIs live on controller.<root>.
- Manager (`admin`) and Staff (`moderator`) hold the scopes the owner ticks, up to their ceiling: Staff never holds a `minRole: 'admin'` scope, neither holds an Owner scope.

## Moved to the controller, and doubtful items decided by the founder (2026-12-01)

- Moved: the setup guide's Platform apps → `/controller/platform-apps` (area `providers`).
- Already in the controller, admin side read-only or dead: messaging numbers (`/controller/providers/numbers`), standard templates (`/controller/templates`), provider and stock-key changes (`/controller/providers`), the ecom pages.
- Now controller-only: provider credential checks and tests, stock image keys (the flagship's Providers tab shows the secrets list read-only); `/v1/platform/*` on the public API answers 410 and is out of the API docs.
- Kept for the flagship owner as before: Drive manages every folder, CLI/API tokens last at most 24h.
- Kept with the flagship owner for now: the per-family platform OAuth app (`integrations/oauth-app/[family]`); a controller page for it is a follow-up.
