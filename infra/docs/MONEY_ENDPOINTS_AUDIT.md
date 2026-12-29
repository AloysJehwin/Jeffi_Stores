# Money endpoints audit (15 Dec 2026)

Every endpoint that makes the platform spend money (AI, messaging, paid APIs, compute), and how it is paid for.

The rule for each kind of endpoint:

- **Store side** (admin panel, business, storefront, the ecom portal): the store's wallet pays.
  - It is priced from store pricing.
  - The balance is checked or held before the spend, with a top-up error when it is short.
  - The debit is idempotent on an external ref, and refunded when the provider fails.
  - Each charge is one ledger row.
- **Controller** (the team's workspace): never charged to a wallet. A spending route needs a controller area scope (`:write`) or platform admin, bounded inputs, and a rate limit. Stores and anonymous callers must not reach it.

The audit started from the AI gateway client (`lib/shared/ai-client.ts`), the AI billing code (`lib/ai/billing.ts`) and the wallets (`@jeffi/wallet`, `lib/payments/wallet.ts`). From there it followed every caller to its routes. `infra/scripts/check-ai-routing.mjs` confirms no code calls a provider outside the gateway.

## How a charge works

| Spend | Priced by | Charged | Refund |
|---|---|---|---|
| AI text, embeddings, vision, OCR, speech | `ai_price_list` cost (or the gateway's reported cost) × the AI margin | **Hold** the estimate before the call (`lib/ai/call-hold.ts`). The hold uses `preauthorize`, which debits `ai:<usage id>`, or answers 402 `AiWalletError` when the wallet is short. Once the call answers, `settle` trues it up. | `releaseCall`: `settle` with status `failed` trues the debit up to 0. |
| AI images, video | same | `preauthorize` / `settle` in `lib/ai/media.ts` | same |
| Paid generations | a whole store: AI cost + 50% (`SITE_REGEN_MARGIN`), at most ₹1,500; a Showcase redesign, picture or extra change: a flat price | a cap hold in `paid-generation.ts`, then a true-up; the `ai-hold-sweep` cron settles stuck holds | true-up |
| SMS, WhatsApp | messaging pricing × 1.4 | after the send, `debitMessaging` keyed `msg:<sid>` (can go negative); the delivery status trues it up | `refundMessageEstimate` |
| Email | fixed estimate × 1.4 | after the send, `debitEmailCost` keyed `mail:<SES id>` | none (no delivery callback) |
| Shipping (Delhivery) | courier quote | wallet check before the AWB; the estimate is charged keyed to the AWB, and the AWB is cancelled if the charge fails | AWB cancel refund; invoices true up |
| Domains | server quote | debit `domain:<order>` before registration | credited back on failure |

Marketing sends are blocked when the balance can't cover them (`messagingGateAllows(channel, true)`). Transactional sends are never blocked.

## Store-side inventory

| Endpoint / area | Spends | How it is charged | Verdict |
|---|---|---|---|
| Admin AI routes: product copy, enrichment, captions, ads copy, site builder `ai` and `ai/compose`, agent, insights | AI text, vision | ai-client hold → settle, store wallet. Gated by `aiDenial` (`catalog_enrichment:write` or the route's write scope). | **Fixed**: was charged after the call (see below) |
| Admin `catalog-enrichment/run-all` | AI text, ≤200 products | per call, as above. `catalog_enrichment:write`. | OK; see note 2 |
| Admin / business media: images, video, logo, banners | image, video | `preauthorize` / `settle` | OK; see note 1 |
| Admin WhatsApp inbox AI: analyse, transcribe, vision, reply, summary | text, audio, vision | ai-client hold, store wallet | **Fixed**: PDF OCR was unbilled |
| Storefront `ai-pitch`, `ai-cart-insight`, `ai-recap`, `ai-affirmation` (anonymous) | AI text | ai-client hold, store wallet; plan-gated (`storefrontAiGate`). A short wallet shows the shopper "unavailable". | **Fixed**: unbounded input, generic rate limit |
| Storefront `reviews/generate` | AI text | the same; zod-bounded input | **Fixed**: rate limit |
| Storefront `customer-agent/chat` (signed-in shopper) | AI text, ≤10 loop turns | the same; each turn holds its own estimate | **Fixed**: rate limit |
| RAG / search embeddings | embed | ai-client hold | **Fixed** (hold) |
| Staff voice memos, spoken replies (transcribe, TTS) | audio | ai-client hold | **Fixed** (hold) |
| SMS / WhatsApp sends, inline (`MESSAGING_INLINE`) | provider fee | estimate debit after the send, then true-up | OK |
| SMS / WhatsApp / email via messaging-service | provider fee | debit before the send, refund on failure, Twilio status true-up | OK; see note 3 |
| Email (`debitEmailCost`) | SES fee | after the send | **Fixed**: a short wallet sent free |
| Shipping: create shipment, pickups, cancel | courier | see the table above | OK |
| Ecom domains: orders, renewals | registrar | see the table above | OK |
| Ecom studio: design AI, tweak, regenerate page | AI text, image | Free allowance is platform-paid (`runPlatformFunded`). Past it, `claimCorrection` charges the price list's `studio_change` for the workspace that pays (`itemPriceFor`, ₹20 in India); the client's price is only a consent check. Owner-gated (`studioOf`). | OK; see main-session items |
| Ecom Showcase generation, redesign | AI | paid generation (flat, hold → true-up) | OK |
| GTIN sync, marketplace pushes (Amazon, Flipkart, Myntra, AJIO) | the store's own seller accounts | nothing to charge: the platform pays nothing | OK |
| Stock photos (Pexels, Pixabay) | free APIs | nothing to charge | OK |
| Translation / transliteration (`aiTranslate`, `aiTransliterate`) | the gateway's own MT on the Razer box | unmetered by design | founder item 2 |
| Compute (pods, RDS, storage) | infra | only the plan subscription; no hourly wallet debit (`controller lib/ecom/cost.ts`) | founder item 1 |

## Controller inventory

| Endpoint / area | Spends | Gate | Verdict |
|---|---|---|---|
| `(admin)/admin/ecom/outreach/*`: calls, sketches, jobs, agent | AI, voice, SMS, WhatsApp | `outreachGuard(req, 'write')`. Platform-funded with a budget (`runPlatformFunded('outreach', …)`). | OK |
| Outreach AI phone calls (voice-service → `(internal)/internal/outreach/calls/*`) | Claude, STT, TTS, telephony | service-auth internal routes. Platform-paid: usage is priced at cost and logged to `ai_usage` as `outreach_call` (`lib/outreach/call-usage.ts`). | OK |
| Support (`controller/support/*`): AI drafts, translation | AI | `supportGate` | OK |
| Infrastructure (pods, nodes, scaling) | cloud | `requireInfrastructure` | OK |
| Templates library, AI pricing, providers | none / AI drafts | `requireAdminScope(…:write)` | OK |
| KYB document reads (`kyb/read.ts`) | OCR, vision | platform-paid (`billing: false`, OCR without a feature); controller-gated | OK by design |
| Google Ads manager, social, campaigns (the Marketing section) | ad spend in the store's own accounts | `authenticateAdmin` + `isPlatformAdmin` + controller host | OK; the section is still being built in other sessions |
| Public workflow webhooks `webhooks/outreach-workflows/{chat,form}` | platform AI | public by design (n8n-style triggers). `readCappedBody`, chat input ≤20 000 chars. | **Fixed**: had only the generic webhook limit (200 per 10 s) |
| Public provider webhooks: Twilio, AWS messaging, SES inbound, cert portal | none | signature (Twilio), `verifySns`, `verifyPortalToken` | OK |
| `ai-hold-sweep` cron | settles holds | `CRON_SECRET` | OK |

## Fixed in this branch

1. **AI calls held their price before the provider ran** (text, streaming, embeddings, vision, OCR, speech). The old flow charged after the call with only a read-only pre-check (`ensureWalletCanPay`), which had two holes:
   - concurrent calls all passed the check and overdrew the wallet;
   - a short wallet at charge time left the row `unpaid` and the call free.

   `lib/ai/call-hold.ts` now holds the estimate and settles it to the real price, or releases it when the call fails:
   - A stream that dies after output is charged for what it streamed.
   - A stream that falls back to a plain call swaps its hold for the plain call's.
   - A zero estimate (sub-paisa) charges the real price at settle, forced, since the call was served.

   `recordUsage` and `ensureWalletCanPay` are gone. A real-DB test (`infra/shared/store-core/integration-tests/api-db/ai-wallet-hold.test.ts`) fires 5 concurrent holds at a wallet that covers 2: exactly 2 pass and 3 get a 402, the balance never goes below the floor, and settle and release are idempotent.
2. **Email charged below the floor.** `debitEmailCost` ignored a refused debit, so mail sent while the wallet was short was free. It now passes `allowNegative`, like SMS and WhatsApp (the mail is already out); the low balance then stops marketing sends.
3. **WhatsApp inbox PDF OCR billed**, under `wa_inbox_vision` (the inbox's reading feature). Before, `aiOcr` had no feature, so the read was free.
4. **Storefront AI input bounds.** The anonymous `ai-*` routes took names, brands and categories of any length into a prompt billed to the store. Now:
   - each field is clipped (`clipField`: 120 characters, 60 for labels);
   - carts become ≤12 bounded lines (`cartPromptLines`);
   - quantities and counts are clamped.
5. **Rate limits for billed AI routes**, per IP (`lib/shared/rate-limit.ts`):

   | Route | Limit |
   |---|---|
   | `ai-*` storefront lines | 60/min |
   | `reviews/generate` | 10/min |
   | `customer-agent/*` | 20/min |
   | public workflow chat/form triggers | 30/min |

## Noted, not fixed (low)

1. **`videoJob` trusts a client-supplied usage id.** It only settles a `pending` video row in the store's own DB, so a store could at worst mis-settle its own pending video with another job's seconds.
2. **`catalog-enrichment/run-all` has no single-flight guard.** Two concurrent runs double the AI work (each call is still charged).
3. **The two messaging paths disagree on transactional sends.** The remote messaging-service path refuses a transactional send on a low balance; the inline path never does.
4. **Holds price at the dearest row.** Holds are taken before routing (`provider 'auto'`), so a nearly empty wallet is refused even when the cheaper model would have fit. The threshold is the same as the old pre-check.

## For the main session (site-builder charges, not edited here)

- **Studio free corrections are per owner per IST day.** (Since 2026-12-20: one per IST week, `CORRECTIONS_FREE_PER_WEEK`.)
  - Where: `controller lib/site-studio/allowance.ts` sets `CORRECTIONS_FREE_PER_DAY = 3` and resets on `today()` (IST); `corrections.ts` handles `takeFree` and the `corrections_today` counter.
  - For "3 per week", the reset key has to become an IST week.
  - The paid path is sound: `claimCorrection` refuses unless the price shown matches the price list's `studio_change` (₹20 in India), and the charge is the server's price.
- **Admin-panel AI site edits have no free allowance today.**
  - `admin site-builder/ai` and `ai/compose` bill every call to the wallet by tokens, through ai-client.
  - A flat ₹20 per edit must run the edit's AI calls inside `runPlatformFunded(…, walletRef)`, as `paid-generation.ts` does, or the store pays twice (₹20 and the tokens).
- **The multilingual add-on is sound** (audited at `e573fb7db` on `feat/feature-release`, after this base).
  - `ecom/showcase/[siteId]/multilingual` is owner-only (`ownerApi` + `getOwnedShowcase`).
  - It adds a `showcase_multilingual` subscription line priced on the server (₹99/month), only while autopay runs.
  - The showcase translates only when that line is paying (`showcaseMultilingualActive`). Translation is platform-paid and capped per site per month (₹25, 300 calls), with in-process de-duplication per site and locale.
  - Two small points:
    - The cap is checked before each chunk, not reserved. Concurrent locales or pods can overshoot it by about one chunk each.
    - `billing: false` writes no `ai_usage` row, so Profitability doesn't see the spend. Wrapping the run in `runPlatformFunded('showcase_translation', budget, fn)` would log it with no wallet debit, as outreach does.
- **The prepaid ₹1,000 signup fee is not audited** (not in this base or on `feat/feature-release` yet). Charge it like paid generations:
  - hold before the work;
  - true up after it, idempotent on one external ref;
  - refund on failure;
  - let `ai-hold-sweep` settle stuck holds.

## For the founder (pricing decisions)

1. **Compute is not wallet-billed.** Pods, DB and storage are covered by the plan subscription only. Decide whether to keep them in the plan or add a metered charge.
2. **Machine translation is free to stores.** `aiTranslate` and `aiTransliterate` run on the platform's Razer box and are never metered. Decide whether to price them.
3. **Unpriced items.** The active `ai_price_list` has a row for every capability and unit the code bills. A provider or model with no row of its own is priced at the dearest row for its capability; this is logged and never free.
