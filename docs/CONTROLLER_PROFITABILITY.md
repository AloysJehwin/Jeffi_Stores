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
- Not recorded yet: the bills the platform doesn't store and what pulling each would take.

## Where the numbers come from

Loaders: `controller-service/src/lib/overviews/profitability.ts` (`loadIncome`, `loadSpend`, `loadStoreProfit`,
`loadStoreOptions`) and `profitability-store-ai.ts` (`readStoreAiCosts`). Page data: `billing/_components/profitability/data.ts`.

| Line | Source | Basis |
| --- | --- | --- |
| Income | `REVENUE_ROWS_SQL` (the Overview's platform revenue): `billing_charges` / legacy settlement charges by line kind, wallet debits by category net of refunds, `tenant_transactions.platform_commission` | recorded |
| Top-ups, balance | `wallet_ledger` recharges, `tenant_wallets.balance` | recorded |
| AI providers | `ai_usage.cost_inr` (the gateway's provider cost per call). Flagship database: a call is a store's when `wallet_ref` matches that store's `ai` wallet debit, else the platform's. Stores with their own database: read there (`readStoreAiCosts`, skipping a database already counted) | recorded |
| Self-hosted AI (Ollama, Razer GPU, PaddleOCR, SD) | `ai_usage.cost_inr` at price-list cost; no provider bill, so not in spend | listed only |
| Store servers (AWS) | `infra` wallet debits ÷ (1 + the store's plan margin; the catalog margin without one) | estimated |
| Store messages, per channel | message wallet debits ÷ (1 + the message pricing sheet's margin) | estimated |
| Flagship messages | `message_logs.price` (provider's reported price, INR) where set, else the sheet's per-message cost; `email_logs` sent × the SES cost | estimated (recorded once every send is priced) |
| Domains | `tenant_domain_orders` (registered) and `tenant_domain_renewals` (done): `cost_usd × usd_inr` | recorded |

Per-store spend is direct spend only. Shared platform costs (the Azure cluster, AWS account overheads) are not split
per store. Shipping (Delhivery) wallet debits are pass-through and left out of both sides. Documents, Showcase sites
and add-ons run on the platform's own servers, so their cost sits in the cloud bills, not in a line of their own.

## Not recorded (what pulling each would take)

- AWS account bill: Cost Explorer `GetCostAndUsage` (by service and tenant tag) with `ce:GetCostAndUsage` on the controller role.
- Azure bill: Cost Management Query API, Cost Management Reader on the subscription, via the controller identity.
- AI provider invoices: each provider's usage/billing API, or a monthly invoice entry.
- Twilio / AWS messaging bills and outreach call minutes (`outreach_calls.cost_paise` is never written).
- Razorpay fees on subscription charges and top-ups: settlement reports stored per payment.

## Tests

- Loaders: `controller-service/tests/lib/overviews/profitability*.test.ts`, DB-backed `controller-service/integration-tests/api-db/profitability.test.ts`.
- UI: `controller-service/integration-tests/ui/controller/billing-profitability/`.
