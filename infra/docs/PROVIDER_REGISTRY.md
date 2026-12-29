# Provider registry

The controller (Providers › Registry, `controller.<root>/providers/registry`) is where the platform's providers are
listed, switched on and off, ordered, tested and, for the kinds that allow it, added without a code change.

## Data

Control-plane tables, owned by controller-service (`database/control-plane/tables/provider-registry.sql`):

- `provider_registry`: one row per provider. `kind` (`ai`, `courier`, `sms`, `whatsapp`, `places`), `slug` (the name routing settings, prices
  and responses use), `label`, `adapter`, `base_url`, `config` (non-secret adapter settings), `credentials`
  (credential field -> env var name), `enabled`, `priority` (lower first), `builtin`, last test result
  (`health_status`, `health_detail`, `health_checked_at`).
- `provider_registry_models`: the models of a provider (`model_id`, `label`, `capabilities`, `default_for`,
  `enabled`, `sort`, `config`).
- Prices stay in `ai_price_list` (provider = the slug). The registry's model editor writes `cost_inr`; `price_inr`
  follows cost × the AI margin, as on Pricing › AI. Store billing reads it unchanged.

`seeds/seed-provider-registry.sql` seeds today's providers (`ON CONFLICT DO NOTHING`). A coded provider with no row
behaves exactly as before, so an empty registry changes nothing.

## Credentials

No credential value is ever entered in the controller or stored in the database (founder rule, 2026-12-03). A row's
`credentials` names env vars, and for a custom provider only `PROVIDER_*` names are accepted: anything else the
gateway holds (its token, its database URL) can never be sent to a vendor URL. The value goes into both secret
stores and the pod with the existing script, which writes AWS Secrets Manager and Azure Key Vault and restarts the
gateway:

```bash
infra/scripts/set-gateway-key.sh PROVIDER_OPENROUTER_API_KEY
```

The registry shows each referenced name as set or missing (the gateway reports presence, never values).

## AI

Coded providers (`anthropic`, `razer`, `azure`, `google`, `replicate`, `sarvam`, `pexels`, `pixabay`) keep their code
and env. A registry row for one of them:

- `enabled = false` takes it out of every route (reported as not configured);
- `priority` orders the gateway's default route per capability, unless the gateway env pins that order
  (`AI_TEXT_PROVIDERS`, `AI_IMAGE_PROVIDERS`, `AI_VIDEO_PROVIDERS`, `AI_STT_PROVIDERS`, `AI_TTS_PROVIDERS`); GET
  `/v1/providers` says which (`orderSource`);
- its models are added to the provider's pickable list (a new Claude model or Azure deployment needs no env change).

A custom provider uses one of three adapters, each reaching any vendor that speaks its API:

| Adapter | API | Capabilities |
| --- | --- | --- |
| `openai_compatible` | `/chat/completions`, `/embeddings`, `/images/generations`, `/audio/transcriptions`, `/audio/speech`, `/models` | text, vision, embed, image, stt, tts |
| `anthropic` | Messages API (`/v1/messages`, `/v1/models`) | text, vision |
| `gemini` | `generateContent`, `embedContent`, `/v1beta/models` | text, vision, embed, image |

Video stays on the coded providers (each vendor's job API differs).

The gateway reads the registry from the flagship database (`AI_CACHE_PG_URL`, the pool it already has) every 30
seconds and on `POST /v1/registry/reload`, which the controller calls after each save. Without a database, or before
the table exists, it routes exactly as before.

Gateway endpoints (behind the gateway token):

- `GET /v1/registry`: every AI provider, coded and custom, with enabled, priority, capabilities, configured and the
  missing env var names.
- `POST /v1/registry/reload`: re-read now.
- `POST /v1/registry/test` `{ slug }` or `{ provider }` (a draft): a cheap authenticated call; `{ ok, message, models? }`.

A store's requested order may name a custom provider. A name the gateway does not know (deleted or switched off) is
dropped; with nothing left, the default route is used.

Costs: the gateway prices a custom provider's calls, and models added to a coded provider, from `ai_price_list`
`cost_inr`; the coded providers' own price table is unchanged.

Store routing: Settings → Providers may order or pick a custom provider; `normalizeWithRegistry` (store-core
`lib/providers/policy.ts`) accepts a slug the registry lists. The gateway's AI_*_PROVIDERS env vars are unset in the
manifests, so the registry priorities apply; setting one pins that capability's order again (`orderSource: 'env'`).

### Enrichment

AI enrichment (the "AI enrich" field button, catalog enrichment, product copy, SEO/entity copy, Google taxonomy,
product FAQs, AI form fill) has its own gateway endpoint, `POST /v1/enrich`, and its own capability, `enrich`.

- Routing: registry providers with a model that has the `enrich` capability, by priority (the model marked default for
  `enrich`, else the first); with none, the request's own provider order. A coded provider joins only through a
  registry row with an enrich model.
- Price: an `ai_price_list` row `capability = 'text'`, `unit_type = 'call'` for the serving provider and model bills a
  flat per-call cost (Providers › Registry, "Cost per call"); without one the call is billed by its tokens.
- `/v1/chat` and `/v1/chat/stream` refuse an enrichment request (400 `use_enrich_endpoint`).

Store code calls `aiEnrich` (store-core `lib/ai/enrich-client.ts`), never `aiChat`, for enrichment.

Each store switches enrichment on in its own admin, Settings › Providers › AI enrichment (control-plane
`tenant_ai_enrichment`; no row = off, so every store, the flagship included, starts off). Turning it on shows the
price first: ₹ per call from the per-call price above (× the AI margin), else "up to" a typical call's tokens at the
dearest text price, plus the store's own 30-day average. `PUT /api/admin/settings/ai-enrichment` needs that price back
(`confirmPerCallInr`) and answers 409 with the new quote if it moved. While it is off, nothing is called or charged:

| Layer | While off |
| --- | --- |
| Admin UI | `AIEnrichButton` hides its button (GET on its endpoint returns `{ enabled }`) |
| Store routes | `refuseWhenEnrichmentOff` answers 403 `enrichment_off` before any AI work (admin, ecom and controller enrich routes, ai-fill-form, ai-faqs, catalog-enrichment run-all) |
| Store client | `aiEnrich` throws `EnrichmentOffError` (403) before the wallet hold |
| Gateway | `/v1/enrich` reads `tenant_ai_enrichment` for the request's store and answers 403 `enrichment_off`; it fails closed |

The ecom console's enrich button checks the workspace being billed; the controller's checks the flagship's switch.

## Couriers

Coded rows (`delhivery`, `shiprocket`) carry a switch and a priority; added couriers use the `generic_http` adapter.
Store-core reads the rows (`lib/shipping/providers/registry.ts`, cached 30 seconds through `controlPlanePool()`):

- `getProvider(slug)` returns the generic courier for a slug-shaped name; settings and keys are read on each call.
- `enabledProviders` lists the carriers that can book, by priority, without switched-off ones.
- `defaultProvider` keeps the store's setting unless that carrier is off, else takes the first by priority (a
  registry courier only when it has a key for the store). With no rows: Delhivery, as before.
- `carrierForBooking` refuses a switched-off carrier. COD on a registry courier needs the store's own keys.
- The status poll (`/api/admin/delhivery/sync-statuses`) tracks every non-Delhivery order through its provider.

Keys: the store's own (`tenant_integration_credentials` provider `courier:<slug>`, fields `api_key`,
`webhook_token`), else the platform's env vars the row names. Platform keys mean platform mode: the shipment is
wallet-billed from the carrier's quote, exactly as for Shiprocket. Store pods read a new env var after their next
rollout.

Settings (`config`, checked by `parseCourierConfig` in `lib/shipping/providers/generic/config.ts`):

| Field | Meaning |
|---|---|
| `auth` | `{ type: bearer \| header \| query \| basic \| none, name?, prefix? }`; the key is `api_key` |
| `headers` | Extra non-secret headers |
| `operations` | `create` (required), `track`, `cancel`, `rate`, `serviceability`, `label`, `pickup`, `test` |
| `statusMap` | Carrier status text (any case) to `created`, `picked_up`, `in_transit`, `out_for_delivery`, `delivery_attempted`, `delivered`, `rto_*` |
| `webhook` | Payload paths `awb`, `status`, `time?`, `edd?`, `courierName?`, and `tokenHeader` (default `x-webhook-token`) |
| `cod`, `labelFormat`, `timeoutMs` | COD support (default true), `4x6` or `a4`, request timeout |

Each operation is `{ method, path, query?, body?, bodyType?: json | form, ok?, error?, map? }`. `path` is added to the
base URL and may not leave its origin. In `path`, `query` and `body`, `{{field}}` fills from the call:

- create: `order.{ref,invoiceRef,date}`, `consignee.*`, `payment.{mode,cod,codAmount,totalAmount}`,
  `package.{weightGrams,weightKg,lengthCm,breadthCm,heightCm}`, `packages`, `pickup.*`, `items`, `productDesc`, `ewayBill`
- rate: `origin.pin`, `destination.pin`, `cod`, `weightGrams`, `weightKg`, dimensions
- serviceability: `pin`, `originPin`, `cod`, `weightKg`
- track, cancel, label: `awb`, `awbs`, `providerOrderId`, `providerShipmentId`

A string that is exactly `{{field}}` keeps the value's type (numbers, booleans, objects). `map` names dotted paths in
the answer: create `awb` (required), `providerOrderId`, `providerShipmentId`, `courierName`, `estimatedDeliveryDate`;
track `status` (required), `statusTime`, `edd`, `courierName`, `scans` with `scan.status`, `scan.time`,
`scan.location`; rate `charge` (required), `etaDays`, `courierName`, `zone`; serviceability `serviceable` (required),
`cod`, `prepaid`, `pickup`, `etaDays`; label `url` (https) or `base64` (a PDF); pickup `pickupId`. `ok` is a path that
must be truthy, `error` a path holding the carrier's message.

Pickup addresses travel inside each booking, so warehouses need no sync; return pickups and shipment edits are not
offered. Status pushes go to `POST /api/webhooks/courier/<slug>` on the store's host, with the `webhook_token`.

The controller's Test calls the `test` operation (else `serviceability`) with the key in the controller's own env.

## SMS and WhatsApp

Rows switch and order the platform's own accounts: SMS `twilio`, `aws`; WhatsApp `twilio`, `aws`, `meta`
(`lib/shared/messaging/registry.ts`, cached 30 seconds). The flagship's Site Controls choice goes first, then the
others by priority; a switched-off account is skipped and the first configured one sends. With every account of a
channel off, platform sends fail with "switched off in the provider registry". A store's own number keeps its own
provider and credentials. No custom SMS or WhatsApp provider can be added yet: DLT sender ids, Meta templates and
per-message pricing are coded per provider.

## Lead sources

Kind `places`, one coded row: `google_places` (Google Places API (New) Text Search), used by Outreach › Lists › Find
businesses. `credentials.api_key` names the env var (default `GOOGLE_PLACES_API_KEY`; only that name or a `PROVIDER_*`
one is accepted). Switching the row off stops new searches; Test runs an ids-only search, which Google does not bill.
Nothing can be added to this kind: scraping or other listing vendors are not a lead source (see
`infra/docs/plans/OUTREACH_AGENTS.md`, Lead sources).

Not in the registry: payments (checkout, refunds and Route differ per gateway, and a generic HTTP payment adapter
would be unsafe), maps, OCR, translation and voice (one coded vendor each, behind the AI gateway or the store's own
key).
