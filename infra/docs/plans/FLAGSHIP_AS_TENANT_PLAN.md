# Jeffi Stores as a tenant: one billing path, unlimited wallet, central providers

Founder, 2026-12-01: every service except the controller runs the same code for Jeffi Stores as for any store.
Jeffi Stores is a tenant in the controller (on Azure). Every chargeable operation debits its wallet like any
store's; its wallet is **unlimited**, a feature the controller can grant any tenant. The flagship exemptions are
deleted, not switched off. The platform's main Razorpay and Delhivery accounts are **central providers**, keyed
by the platform secrets and shown and tested in the controller; Jeffi Stores uses them, and stores use their own
accounts or the central ones.

Supersedes Track C of [`CONTROLLER_PANEL_PLAN.md`](CONTROLLER_PANEL_PLAN.md).

## Foundation (landed first, on `feat/feature-release`)

- **The row.** `tenants.kind` (`store` | `flagship`) and `tenants.cloud` (`aws` | `azure`) in the control-plane
  schema. `controller-service/database/platform-only/migrations/2026-12-01_flagship_tenant_row.sql` inserts
  Jeffi Stores: the NIL id `00000000-0000-0000-0000-000000000000`, slug `platform` (already reserved, so no host
  resolves to it), plan Enterprise, `kind='flagship'`, `cloud='azure'`, `payment_required=false`,
  `messaging_addon='both'`, plus its wallet with `unlimited=true`. A CHECK ties `kind='flagship'` to the NIL id.
- **Unlimited wallet.** `tenant_wallets.unlimited`. Both wallet libraries (`infra/shared/wallet`, store-core
  `lib/payments/wallet.ts`) treat an unlimited wallet's floor as −∞: no charge is ever refused, but every debit is
  still written to `wallet_ledger` and still moves `balance`, so spend reads the same as any store's.
- **No exemptions in the wallet.** Both libraries lost their flagship early returns and `isFlagshipTenant` is gone.
  A wallet call with no tenant id throws.
- **Who pays.** `billingTenantId()` (store-core `lib/tenancy/tenant-context.ts`): the store on a store host,
  Jeffi Stores (`FLAGSHIP_TENANT_ID`) on platform hosts and platform jobs. It fails closed: a store host it can't
  resolve, or a store pod without tenant context, throws `TenantUnavailableError`. Never bill the flagship
  because a lookup failed.
- **Pre-checks.** `walletCanPay(tenantId, amountInr, floorInr)` in store-core `wallet.ts`; `isUnlimited` in
  `@jeffi/wallet`.
- **Central accounts.** store-core `lib/integrations/central.ts`: `centralRazorpay()` / `centralDelhivery()`
  read env only (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `DELHIVERY_API_KEY`). The
  controller-saved copy (`central_razorpay` / `central_delhivery` rows) was removed on 2026-12-03.

## Workstreams (one session each, disjoint files)

| # | Workstream | Owns |
|---|---|---|
| S1 | Flagship as a tenant in the controller and tenancy | `FROM tenants` loops, host resolution, plan gates, controller tenant pages, unlimited-wallet toggle, admin wallet page |
| S2 | AI charging | store-core `lib/ai/**`, `ai-client.ts`, `integrations/owner.ts`, site generation, studio corrections, showcase builder, AI routes, AI cost reporting |
| S3 | Messaging, documents and subscription items | `shared/messaging/**`, sms/whatsapp/mail, `lib/messaging/**`, `lib/documents/**`, messaging-service, document-service, ad-free, messaging add-on, requested add-ons, showcase billing, platform invoices |
| S4 | Central Razorpay + the Central providers page | `lib/payments/**` (not `wallet.ts`), `lib/subscriptions/**`, Razorpay routes and webhooks, top-ups, refunds, the controller page for both central accounts |
| S5 | Central Delhivery | `lib/shipping/**`, `resolveDelhiveryToken`, Delhivery routes and crons, COD rule, delivery mode |

Rules for every workstream: delete the flagship branch, don't disable it; use `billingTenantId()` wherever a
charge needs the current tenant; fail closed on lookup errors; keep each store's behaviour unchanged.

## Release notes

- The schema diff adds the columns before migrations run, then the migration inserts the row.
- Every `FROM tenants` loop must be filtered (S1) before the row reaches production: provisioning, reconcile,
  fan-outs, backups and sweeps must skip `kind='flagship'`.
