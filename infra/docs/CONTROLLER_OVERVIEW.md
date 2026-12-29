# Controller Overview dashboard

The home page of the controller panel (`controller.<root>/`). It follows the store admin dashboard's layout and uses its widgets, with platform data and the controller theme.

## Where it lives

| Piece | File |
|---|---|
| Page and loading skeleton | `controller-service/src/app/(controller)/controller/(home)/page.tsx`, `(home)/loading.tsx` |
| Cards, sections, period bar, skeletons | `controller-service/src/app/(controller)/controller/_components/overview/` |
| Loaders (SQL) | `controller-service/src/lib/overviews/controller-home.ts` |
| Access gate | `controller-service/src/lib/auth/controller-viewer.ts` (`controllerViewer()` wraps `controllerRefusal`) |

- The page sits in the `(home)` route group, so its Overview-shaped `loading.tsx` doesn't become the fallback for sibling pages that have no `loading.tsx` of their own (Approvals, Numbers and others). The URL is still `/`.
- Access: middleware and `ControllerLayout` already refuse anyone `controllerRefusal` turns away. The page also gates on `controllerViewer()` before it loads anything, and answers 404 otherwise. Nothing is keyed on `admins` ids.

## Layout

1. **Header** with a lucide icon.
2. **Quick links:** Stores, Approvals, Billing, Pricing, Support, Store status.
3. **Period bar:** the kit `PeriodBar` (presets, custom dates, the comparison span), kept in `?from&to`.
4. **KPI cards** with deltas and sparklines: platform revenue, MRR, wallet top-ups, wallet spend, new signups, live stores, messages sent, AI calls.
5. **Platform revenue** chart (this period against the previous one), next to **Needs attention**.
6. **Stores & money:** stores by status with signup → live conversion, revenue by stream, wallet top-ups against spend.
7. **Usage & infrastructure:** messages by channel and source, AI usage, and stores by region with the provisioning queue (links to Clouds & nodes).
8. **Activity:** recent signups, go-lives, subscription payments and top-ups, plus the top stores by revenue and by usage.
9. **Platform setup guide** (unchanged, now at the bottom).

## Loading

- Each card is its own async section behind its own `Suspense`, showing a skeleton with the card's real title. Sections that depend on the period are keyed on it, so they show their skeleton again when the period changes.
- Loaders are memoised per request (`_components/overview/data.ts`, React `cache`), so the KPI row and the cards share one run of each loader.
- A failing loader turns only its own card into an error state.

## Where the numbers come from

All of it reads the control-plane tables (`controlPlanePool()`), aggregated in SQL. Days are IST.

- **Stores** (`tenants`):
  - Live = `active`. Setting up = `pending_approval`, `awaiting_payment` or `provisioning`. In review = a pending KYC or service approval. Churned = `terminated`.
  - Signups = rows created in the period. Signup → live = stores created in the period that are now live, suspended or terminated, the same rule as the Stores overview.
  - Go-lives = provisioning jobs that finished (`done`) in the period.
- **Revenue:** what the platform billed in the period:
  - subscription charges split by line kind (`billing_charges`, plus legacy `settlement_ledger` charges): store plans, Showcase sites, the messaging add-on, ad-free;
  - wallet usage by category, net of refunds (`wallet_ledger`): messaging, documents, AI, servers, domains, and the wallet-paid subscription lines;
  - order commission (`tenant_transactions.platform_commission`).
  - Top-ups and shipping are pass-through, so they aren't revenue.
  - MRR is the paying billing subscriptions plus paying stores not on one yet, the same as the Billing overview.
- **Wallet:** top-ups are `recharge` rows. Spend is every other row, net.
- **Messages:**
  - Stores and API workspaces: one wallet debit per message id (`msg:` for store sends, `pub:` for API workspaces).
  - The flagship isn't billed, so its own sends come from `message_logs` (outbound).
- **AI:**
  - Store calls are `ai` wallet debits.
  - Platform calls (the flagship and platform features) are `ai_usage` rows at provider cost.
- **Needs attention:** every platform overview kind (`ATTENTION_SQL`: halted subscriptions, failed or stuck provisioning, KYC and service approvals, low wallets, failed domains, expiring certificates and more), plus two kinds only the Overview shows:
  - halted workspace billing subscriptions;
  - SMS senders waiting for DLT verification (`sms_dlt.verified = false`).
- **Infrastructure:** stores by `tenant_infra.region`, pooled against dedicated servers, and the `provisioning_jobs` queue.

### Left out because the data doesn't exist yet

- **Messaging margin:** the provider cost of a store's messages isn't stored in the control plane.
- **Failed webhooks:** the platform has no webhook failure log.
- **Per-cloud split:** stores have no cloud column until Azure provisioning (Track D). The Infrastructure card links to Clouds & nodes.

## Indexes

`idx_wallet_ledger_occurred` (`wallet_ledger.occurred_at`), in `controller-service/database/control-plane/indexes.sql`, serves the platform-wide period scans. The other queries use existing indexes, such as `idx_ai_usage_created` and `idx_billing_charges_charged`.

Against the local DB every section loads in under 0.4 s. AI usage is the slowest, because it scans about 500k `ai_usage` rows.

## Tests

- `controller-service/tests/lib/overviews/controller-home.test.ts`: the maths, and each loader against a fake pool.
- `controller-service/integration-tests/api-db/controller-home.test.ts`: the loaders against a seeded `jeffi_test` (`npm run test:db`).
- `controller-service/integration-tests/ui/controller/overview/`: the cards, sections, period bar, page gate and skeleton.
