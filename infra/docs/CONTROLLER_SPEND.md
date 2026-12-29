# Controller: Billing & pricing → Spend

`controller.<root>/spend` and `/spend/<tenant id>`. Gated like Billing (`controllerPageArea('billing')`, `/spend` maps to
the `billing` area in `PAGE_AREAS`). What the platform pays out for each store: AI, cloud, SMS, WhatsApp, email,
push, Google and other APIs, delivery and other services. Jeffi Stores (the flagship, tenant
`00000000-0000-0000-0000-000000000000`) is a store here like any other, flagged with a badge. It is not overhead.

## Pages

- **List** (`/spend`): the period bar (`?from&to`); a headline (spend this period, stores' part, not tied to a store,
  billed / recorded / estimated) and the split by category; filters (status, category, search: `?status&category&q`);
  a row per store with its total, a column per category and the change; a row opens the store's page with the period
  (and the category, when filtered). Below: **Not tied to a store** (bills that name no store and that no store's
  usage explains) and **Not counted yet** (the gaps below).
- **Store** (`/spend/<id>?tab=`): tabs Overview, AI, Cloud, SMS, WhatsApp, Email, Push, Google & APIs, Delivery,
  Other. Overview: KPIs (spend, billed, recorded, estimated), spend over time by category, the category split, every
  expense line, who is paid, AI by feature, self-hosted AI. A category tab: KPIs (spend, share of the store's spend,
  units, largest service), spend over time by service, the service split, its lines; AI adds a capability split
  (text, vision, images, video, speech, embeddings). A gap category shows what is missing; an empty one says so.

## Where the numbers come from

Loader: `controller-service/src/lib/overviews/tenant-spend.ts` (`loadTenantSpend`), with the own-database reader
`tenant-spend-stores.ts` (`readStoreSpend`), types in `tenant-spend-types.ts` and the page shapes in
`tenant-spend-view.ts`. Page data: `spend/_components/data.ts` (the catalog margin, the message pricing sheet, the
live USD rate and the shipping margin, like Profitability). The records and rules are Profitability's
(`infra/docs/CONTROLLER_PROFITABILITY.md`), attributed per store instead of per platform.

| Category | Source | Basis |
| --- | --- | --- |
| AI | `ai_usage.cost_inr`. In the flagship database a call is the store's whose `ai` wallet debit has `external_ref = wallet_ref`, else Jeffi Stores'. Own-database stores (`tenant_infra.rds_endpoint`) are read in their own database, a database already counted is skipped. An AI bill in `platform_costs` that names no store is spread over the stores' calls to that provider | recorded; billed once a bill is spread |
| Self-hosted AI | Ollama, Razer GPU, PaddleOCR, SD: price-list cost, no bill. Listed per store, not totalled | listed only |
| Cloud | `infra` wallet debits ÷ (1 + the plan's infra margin). An AWS bill line tagged with the store (`platform_costs.tenant_id`) replaces it | estimated / billed |
| SMS, WhatsApp, Email | message wallet debits (`sms`, `whatsapp`, `media`, `email`) ÷ (1 + the sheet's margin). Jeffi Stores' sends no wallet paid for (`message_logs` with no `msg:<sid>` debit, `email_logs` with no `mail:<id>` debit; sends through messaging-service are its `pub:<id>` debits, so their log rows are left out) at the provider's price or the sheet's cost. A messaging bill naming the store replaces the estimate | estimated / recorded / billed |
| Delivery | `shipping_forward`, `shipping_rvp`, `shipping_correction`, `shipping_cancel_credit` debits on the platform courier account ÷ (1 + the shipping margin) | estimated |
| Other | domain orders and renewals (`cost_usd × usd_inr`; an unnamed domains bill is spread over them), Jeffi Stores' outreach calls (`outreach_calls.cost_paise`), RCS, voice and campaign debits, payment fees and other bills naming the store | recorded / billed |
| Not tied to a store | `platform_costs` lines with no `tenant_id` other than AI and domains: Azure, untagged AWS, Twilio's "All usage", Razorpay fees. Not spread: Twilio's bill also covers numbers, inbound and calls | billed |

## Not counted yet (no per-store record)

- **Cloud:** shared cluster pods, S3 storage and Azure have no store tag; only server debits and tagged AWS lines count.
- **Push:** FCM and Expo charge nothing; `push_sends` is a de-duplication log with no cost.
- **Google & APIs:** Google Maps / Places (the address form) bill the platform's GCP account with no per-store record.
  Google Ads and Merchant Center APIs are free. A GCP bill line for Maps/Places that names a store lands here.
- **Delivery:** only the platform courier account. Stores on their own Delhivery or Shiprocket account pay the courier
  directly (the store's Delivery tab says so), and the wallet does not record which carrier shipped.
- **Bills without usage:** Replicate and Sarvam have no billing API (their per-call price is used); fixed charges
  (numbers, DLT) are entered by hand under Profitability → Record a bill.

## Code

- Pages: `controller-service/src/app/(controller)/controller/spend/` (`page.tsx`, `[id]/page.tsx`, `loading.tsx`s,
  `_components/`: `data.ts`, `sections.tsx`, `SpendCards.tsx`, `SpendTable.tsx`, `SpendFilters.tsx`, `SpendLinks.tsx`,
  `labels.ts`, `palette.ts`, `skeletons.tsx`).
- Nav: `controller-nav.ts` (`/spend`, Billing & pricing), icon `Spend` in `AdminSidebarNav.tsx` `NAV_ICONS`, copy in
  `infra/shared/i18n/messages/en/controller.console.json` (`nav.spend`, `spend.*`).
- Tests: `controller-service/tests/lib/overviews/tenant-spend.test.ts`, `tenant-spend-view.test.ts`;
  `tests/components/controller/page-gates.test.ts` covers the gate.
