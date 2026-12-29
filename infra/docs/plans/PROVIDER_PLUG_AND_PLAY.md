# Plug and play providers

Status: proposal, 2026-12-19. Nothing here is built. The registry as it is today: `infra/docs/PROVIDER_REGISTRY.md`.

## The idea

In Providers › Registry the founder gives a new vendor's MCP server, API file or documentation, and its keys. An agent
reads what the vendor offers, matches it to what our stores need, and after tests and approval stores can use the
vendor with no code change. For every outside dependency, not only AI.

## The main decision: the agent works once, at setup

The agent produces a **recipe**: which vendor call serves each of our operations, which field goes where, how their
statuses translate to ours. Once approved the recipe is fixed data, and stores run it without an agent.

| | Agent on every call | Agent at setup, fixed recipe (recommended) |
| --- | --- | --- |
| Checkout speed | Seconds per call | The vendor's own speed |
| Cost | AI cost on every order | AI cost once per vendor |
| Same input, same result | Not guaranteed | Guaranteed |
| A wrong booking | Found by a customer | Found in the test run |

An MCP server fits the same way: the recipe names the tool and its arguments, and we call it directly.

## Setup flow

1. **Pick the kind** (AI, courier, SMS, WhatsApp and so on). Each kind has a **contract**: the operations our stores need.
2. **Give the source:** MCP address, OpenAPI file, Postman collection, or a PDF or web page of documentation.
   All four are needed: on 19 Dec 2026 Delhivery's own MCP server is read-only, and Twilio's hosted one only searches its
   documentation. Several Indian couriers showed no API file in a search, only documents.
3. **Give the keys.** The fields shown come from the source (API key, user and password, client id and secret).
4. **Review the match:** one row per operation with the vendor call, the fields, how sure the agent is, and what is missing.
   A person can correct any row.
5. **Test run** against the vendor's sandbox where there is one: quote, book, track and cancel for a courier; a message
   to our own number for SMS.
6. **Set the cost.** No cost, no go-live.
7. **Try it on one store**, then switch on for all. Every version is kept, and one click goes back.

## What each kind can do

| Kind | Operations a vendor must serve | Can it be plug and play? |
| --- | --- | --- |
| AI text, image, speech | answer, embed, picture, transcribe, speak | Yes. Vendors with an OpenAI, Anthropic or Gemini style API already work without code |
| Courier | quote, book, label, track, cancel, pickup | Yes, after login tokens and multi-step calls are added |
| Lead sources | search, details | Yes, for vendors whose terms allow it |
| Email | send, delivery status, bounce | Yes, after a contract is written |
| SMS | send, delivery status, opt-out | Partly. In India the vendor must also be linked to our DLT sender and templates, outside the API |
| WhatsApp | send, template, media, inbound, status | Partly. Meta approves templates per account, so they must be approved again |
| Maps, OCR, translation | lookup, read, translate | Yes, after a contract is written |
| Marketplaces, ads, social | many, different per vendor | No. The agent can draft a connector for a developer, not switch it on |
| Payments, payouts | charge, refund, settle | No. A wrong match moves real money, so these stay coded and reviewed |

## Keys

The rule of 2026-12-03 says no key value is typed in the controller. This idea needs keys typed there. Proposed change
to the rule: a **write-only box** that sends the value straight to AWS Secrets Manager and Azure Key Vault and keeps only
its name. The value is never stored in our database, logged, sent to the agent or shown again. Team › Dev credentials
already works this way (`lib/team-access/dev-credentials`). Services also need to read new keys without a restart.

## Safety

- **Vendor documents are data, not instructions.** The agent only fills in a recipe form; it holds no keys and cannot
  switch anything on.
- **Network:** calls stay on the approved vendor address, over https, with private addresses blocked. The workflow
  guard (`outreach/workflows/net-guard.ts`) does this; today's courier and AI adapters are weaker.
- **Approval:** an administrator approves. A changed recipe is a new version and is approved again.
- **Failure:** a vendor that keeps failing is skipped for the next in order, and the founder is told. A booking that may
  have gone through is never sent again to a second courier.

## Phases

| Phase | What | Result |
| --- | --- | --- |
| 0. Repairs | The four below | The registry does what it says |
| 1. Engine | Contracts, recipe, versions, file and document import, agent matching, review screen, test run; AI and couriers | Add a courier or an AI vendor from its documents |
| 2. MCP and harder APIs | MCP client, login tokens, multi-step calls, polling, signed requests | Most vendors fit |
| 3. Messaging | One sending path, SMS and WhatsApp contracts, DLT and template steps, signed status callbacks | New SMS and WhatsApp vendors |
| 4. The rest | Lead sources, email, maps, OCR, translation | The other kinds |

### Phase 0: found while studying this

1. The gateway drops `maxTokensParam` when it loads a provider (`ai-gateway-service/gateway/src/registry.ts`, `parseAdapterConfig`),
   so OpenAI models that need `max_completion_tokens` would fail even with the setting saved.
2. A provider with no price row is charged at the dearest price in the list, or at nothing when there is none
   (`store-core/src/lib/ai/billing.ts`, `unitPrice`). A price should be required before go-live.
3. messaging-service never reads the registry, so switching an SMS or WhatsApp vendor off there does not stop its sends.
4. Test on an SMS or WhatsApp row says OK without calling the vendor (`provider-registry/service.ts`, `testCoded`).

## Decisions for the founder

1. May keys be typed in the controller through the write-only box?
2. Payments and payouts stay out: agreed?
3. Which vendor first? Suggested: OpenAI for AI, and one courier with a sandbox.
