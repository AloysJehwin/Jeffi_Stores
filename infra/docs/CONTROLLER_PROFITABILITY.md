# Controller: Billing → Profitability

`controller.<root>/billing/profitability` (the Billing page's third tab). Gated like the rest of Billing
(`controllerPageArea('billing')`). One dashboard of what stores pay the platform against what the platform spends,
for the whole platform or one store. The store picker sits at the right of the tab line and sets `?tenant=<id>`; one store's
view opens with a "Showing <store>" line linking back to all stores, the store's billing and its details. The period bar
sets `?from&to`.

## What it shows

- KPIs: income, spend, profit, margin; AI providers, cloud (AWS servers), messaging; wallet top-ups and balance.
- Income vs spend over the period (with the profit line) and spend by group.
- Income: by stream (store plans, Showcase sites, add-ons, messaging, documents, AI, servers, domains, commission) and
  the wallet cash behind it. Top-ups are cash received; they count as income only when spent.
- Spend: every expense line with its basis (Recorded / Estimated), AI per provider (calls, cost, store vs platform
  share; self-hosted providers listed but not totalled), AI spend over time by provider, AI spend by feature.
- Stores (all-stores view only): income, AI, servers, messaging, domains, spend, profit and margin per store; a row
  opens that store's view.
- Bills: each bill source's state and last sync, Sync now, Record a bill, the bills entered by hand, and what still can't be pulled.

## Where the numbers come from

Loaders: `controller-service/src/lib/overviews/profitability.ts` (`loadIncome`, `loadSpend`, `loadStoreProfit`,
`loadStoreOptions`) and `profitability-store-ai.ts` (`readStoreAiCosts`). Page data: `billing/_components/profitability/data.ts`.

| Line | Source | Basis (when no bill covers it) |
| --- | --- | --- |
| Income | `REVENUE_ROWS_SQL` (the Overview's platform revenue): `billing_charges` / legacy settlement charges by line kind, wallet debits by category net of refunds, `tenant_transactions.platform_commission` | recorded |
| Top-ups, balance | `wallet_ledger` recharges, `tenant_wallets.balance` | recorded |
| AI providers | `ai_usage.cost_inr` (the gateway's provider cost per call). Flagship database: a call is a store's when `wallet_ref` matches that store's `ai` wallet debit, else the platform's. Stores with their own database: read there (`readStoreAiCosts`, skipping a database already counted) | recorded |
| Self-hosted AI (Ollama, Razer GPU, PaddleOCR, SD) | `ai_usage.cost_inr` at price-list cost; no provider bill, so not in spend | listed only |
| Store servers (AWS) | `infra` wallet debits ÷ (1 + the store's plan margin; the catalog margin without one) | estimated |
| Store messages, per channel | message wallet debits ÷ (1 + the message pricing sheet's margin) | estimated |
| Flagship messages | `message_logs.price` (provider's reported price, INR) where set, else the sheet's per-message cost; `email_logs` sent × the SES cost | estimated (recorded once every send is priced) |
| Domains | `tenant_domain_orders` (registered) and `tenant_domain_renewals` (done): `cost_usd × usd_inr` | recorded |
| Outreach calls | `outreach_calls.cost_paise`: what Exotel (INR) or the Twilio test line (USD at the live rate) billed per call, filled by each cost sync (`lib/costs/call-prices.ts`, calls ended 10+ minutes ago) | recorded |

Per store: direct spend plus a share of overhead. Overhead is the spend no store's direct cost explains (the Azure
cluster, untagged AWS, the platform's own AI and messages, bills that name no store), shared by each store's share of
income (`loadStoreProfit`). A store's own view shows its direct spend, with its overhead share under Profit. Shipping (Delhivery) wallet debits are pass-through and left out of both sides. Documents, Showcase sites
and add-ons run on the platform's own servers, so their cost sits in the cloud bills, not in a line of their own.

## Real bills

Bills live in `platform_costs` (control plane; `controller-service/database/control-plane/tables/platform-costs.sql`), one
row per billed line and UTC day, and each source's last sync in `platform_cost_syncs`. Code: `controller-service/src/lib/costs/`.

| Source | What it reads | Settings (controller secrets only; `COSTS_*` never reach store pods) | Set up |
| --- | --- | --- | --- |
| Google Cloud (Gemini, Veo) | The BigQuery billing export (standard usage cost), daily, by service, with credits as their own rows | `COSTS_GCP_BILLING_TABLE` (`project.dataset.table`), `COSTS_GCP_WIF_AUDIENCE`, `COSTS_GCP_SERVICE_ACCOUNT`, optional `COSTS_GCP_JOB_PROJECT`; signs in with the pod's token through workload identity federation, no keys | Console: Billing → Billing export → BigQuery export (standard usage cost) on. Then `COSTS_GCP_BILLING_DATASET=proj.dataset bash infra/deploy/gcp/costs.sh --apply` (pool `jeffi-pods`, service account `jeffi-cost-reader`) prints the settings |
| AWS | Cost Explorer, daily, by service and by the `jeffi-tenant` tag (store servers, their database volumes and dedicated RDS carry it) | `COSTS_AWS_ROLE_ARN` (assumed with the pod's web identity token), or `COSTS_AWS_ACCESS_KEY_ID` + `COSTS_AWS_SECRET_ACCESS_KEY` | `bash infra/deploy/aws/costs/apply.sh --apply` (role `jeffi-cost-reader`, Cost Explorer read only, activates the cost allocation tag) |
| Azure | Cost Management query, daily, by service | `COSTS_AZURE_TENANT_ID`, `COSTS_AZURE_CLIENT_ID`, `COSTS_AZURE_SUBSCRIPTION_ID` (fall back to `TEAM_AZURE_*`); the pod's federated token or `COSTS_AZURE_CLIENT_SECRET` | `bash infra/deploy/azure/costs.sh --apply` (Cost Management Reader on the subscription for the app) |
| Anthropic (the Console organization "Jeffi Stores", converted to a team organization 2026-11-30 so it has Admin keys) | Usage and Cost Analytics API (`client.beta.organization.analytics.cost`), daily, by model, the platform's workspaces | `COSTS_ANTHROPIC_ADMIN_KEY` (an Admin API key, `sk-ant-admin01-…`); optional `COSTS_ANTHROPIC_WORKSPACE_IDS` (else `ai_provider_identities`) | An org admin: platform.claude.com/settings/admin-keys → Create admin key (name, expiry) → copy it (shown once) |
| Twilio | Usage records, daily total incl. subaccounts | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` (already set) | none |
| Razorpay | Fee per payment for subscription charges and wallet top-ups | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` (already set) | none |
| By hand | Any bill: Replicate, Sarvam, fixed charges (numbers, DLT, domains), credits | | Bills card → Record a bill |

Store `COSTS_*` settings with `infra/scripts/team-access-secret.sh` (production Secrets Manager + Key Vault and the local
overrides; never `jeffi/local` or `jeffi/store`), e.g. `infra/scripts/team-access-secret.sh COSTS_ANTHROPIC_ADMIN_KEY` (hidden
prompt), then restart the controller. AWS, Azure and Google sign in with the controller pod's identity, so off the pod
(a laptop) their tiles say Production only and the sync skips them. Not `infra/scripts/set-secret.sh`: it also writes `jeffi/store` and `jeffi/local`.

AWS Cost Explorer charges $0.01 per request, so the AWS fetcher reserves each request (pages included) in
`platform_cost_api_calls` first and stops at 10 a UTC day (`lib/costs/budget.ts`; `COSTS_AWS_DAILY_CALL_LIMIT` can lower
it, never raise it). Past the cap the sync fails cleanly and the last good rows stay; the AWS tile shows today's count.

Syncs: the `cost_sync` cron daily at 10:30 IST (`/api/cron/cost-sync`) and Bills → Sync now
(`POST /api/admin/ecom/billing/costs/sync`, `ecom_billing:write`), each reading the last 35 days and replacing that
source's rows for them (bills get revised). A source that isn't set up is skipped. Hand-entered bills:
`GET/POST/DELETE /api/admin/ecom/billing/costs`. The Anthropic fetcher is the one allowlisted provider-SDK import outside
the gateway (`infra/scripts/ai-routing-allowlist.txt`): it reads billing with an admin key and makes no model call.

Where a bill covers a period it wins:
- an AI provider's bill replaces that provider's gateway per-call cost (the AI providers card shows both);
- the AWS bill replaces the store-server estimate; any messaging bill replaces the message estimates; any domains bill
  replaces the recorded domain costs;
- other bills (Azure, AWS services, fees, other) are lines of their own, marked Billed.
- a Twilio messaging bill (which includes call charges) replaces the Twilio test-call line.
A hand-entered bill is spread evenly over its days, so a period counts its share. Per store: AI by call, scaled to the
provider's bill; servers from the AWS bill where it names the store (else estimated); messages estimated, scaled to a
platform-wide messaging bill, or a bill that names the store; domains recorded; fees from Razorpay.

Credits (category `credits`, stored negative: Google's credit rows, or a hand-entered credit) are kept apart from spend:
Spend is before credits, and the Every expense card lists them with what was paid after.

## Still not pulled

Replicate and Sarvam have no billing API: their AI spend is the gateway's per-call cost unless a bill is entered. Fixed
charges (Exotel and Twilio numbers, DLT fees, domain renewals outside the registrar orders) are entered by hand.

## Tests

- Loaders: `controller-service/tests/lib/overviews/profitability*.test.ts`, DB-backed `controller-service/integration-tests/api-db/profitability.test.ts`.
- Bills: `controller-service/tests/lib/costs/*.test.ts` and the route tests for `billing/costs`, `billing/costs/sync` and `cron/cost-sync`.
- UI: `controller-service/integration-tests/ui/controller/billing-profitability/`.
