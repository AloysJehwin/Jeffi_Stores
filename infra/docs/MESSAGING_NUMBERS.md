# Messaging numbers per audience

_Added 2026-11-14._

A store can also connect its **own** WhatsApp number itself (Settings › WhatsApp, Meta Cloud API, provider `meta` on the
customer row): see [WHATSAPP_INBOX.md](WHATSAPP_INBOX.md).

Every store sends and receives SMS and WhatsApp on numbers split by **audience**:

| Audience | Who | Channels | Flagship | Store tenant |
| --- | --- | --- | --- | --- |
| `customer` | Shoppers: order updates, OTPs, campaigns, support, the shopping assistant | WhatsApp + SMS | yes | yes |
| `admin` | Store staff: the admin assistant, staff sign-in codes | WhatsApp only | yes | yes |
| `ecom` | Store owners on the ecom portal (messages reach the support inbox) | WhatsApp + SMS | yes | no |
| `inbox` | The store's own WhatsApp Business number, connected through Meta: chats staff answer under Conversations, WhatsApp. Nothing automatic goes out from it ([WHATSAPP_INBOX.md](WHATSAPP_INBOX.md)) | WhatsApp only | yes | yes |
| `api` | The WhatsApp API and SMS service: API workspaces (Play, Bulk messages, `/v1`) without a number of their own. **Dedicated** | WhatsApp + SMS | yes | no |
| `team` | Team WhatsApp: the platform team's chats in Support, opened when a Showcase workflow hands a lead off. Never borrows another number | WhatsApp only | yes | no |

`AUDIENCE_CHANNELS` (lib/messaging/audiences.ts) and the `tenant_messaging_senders_audience_channel_check` constraint enforce the channels. An SMS to staff (a sign-in code sent by SMS) goes out from the customer SMS sender: in India SMS goes out under the DLT header, which names the store rather than an audience.

Numbers live in control-plane `tenant_messaging_senders`, one row per (tenant, channel, audience), with the number's settings encrypted (`SOCIAL_TOKEN_ENC_KEY`). Twilio and AWS keys are never typed in or stored (2026-12-03): both are platform services, so every Twilio and AWS sender sends on the platform's secrets. Only a store's own Meta Cloud API number keeps its own token.

### The separation rule

_Added 2026-12-21._ `lib/messaging/number-roles.ts` (`crossingWith`) decides, and `saveTenantSender` refuses a crossing with a 409 (`code: number_crossing`) on both number APIs:

- One number serves one audience per channel, across every store, the platform env defaults included.
- The `api` number is dedicated: no other audience, channel or the AI caller's ID may share it, on any channel. Team WhatsApp can therefore never be it.
- The same audience may use one number for both its channels, and Team WhatsApp may reuse the AI caller's number (if WhatsApp accepts it; a 140-series ExoPhone usually can't be registered).
- Borrowing by fallback (staff SMS codes from the customer number, ecom from customer while it has no row) is by design, not a crossing. The API service borrowing the ecom number until its own is bound **is** a crossing: Providers → Numbers flags it.

## The flagship's numbers (Twilio, US, $1.15/month each)

| Audience | Number | WhatsApp display name | WhatsApp sender, checked 2026-12-20 |
| --- | --- | --- | --- |
| customer | +1 (872) 217-9910 (the platform env `TWILIO_WHATSAPP_FROM`) | Jeffi Stores | Online |
| admin | +1 (872) 217-1682 (bound in the controller's Numbers page on 2026-12-03; WhatsApp only) | Jeffi Stores Team | Online |
| ecom | +1 (872) 270-4479 (bought 2026-11-19 with Get a number; WhatsApp and SMS) | | Online |

Staff codes sent by SMS go out from the customer number, +1 (872) 217-9910.

+1 (872) 219-0609 was bought for ecom on 2026-11-15. Its WhatsApp sender went offline with Twilio error 410 ("create a support ticket"), and the number was released on 2026-11-18.

All three numbers are in the platform's own Twilio account, which has no sub-accounts, and on the same WhatsApp Business account. That means they share its business verification and approved templates, and each new number starts at Meta's lowest sending tier.

- **Webhooks:** both WhatsApp webhooks point at `https://jeffistores.in/api/webhooks/twilio`, and so does the ecom number's SMS webhook. The customer number's incoming SMS goes to a separate n8n workflow.
- **Entering them:** the controller's Numbers page, one card per audience. They send through the platform's Twilio account.

## Where they are set

- **Providers → Numbers** (`/providers/numbers`; the old `/numbers` redirects there; area `numbers`) starts with **Where each number is used**: one row per number with every use that resolves to it (own row, borrowed, platform default, or the Calling setting for the AI caller's ID), where people see it (the site's phone and chat link, the staff-only reply, caller ID), and the crossings above. Uses with no number at all (Team WhatsApp before one is bound) are listed last with a link to bind one. Built by `platformNumberMap()` (controller `lib/messaging/number-roles-map.ts`). The SMS, WhatsApp and Calling cards on Providers link to it.
- **Flagship**: the cards below the map on Providers → Numbers (a controller session; the admin panel's Settings → Numbers is read-only): ecom WhatsApp + SMS, API service WhatsApp + SMS, Team WhatsApp. Its customer- and admin-facing numbers are on Stores → Jeffi Stores → Numbers. No keys are asked for: the number must be in the platform's Twilio or AWS account. API: `PUT|DELETE /api/admin/settings/messaging-numbers/{channel}?audience=`.
  - The admin-facing and ecom cards also have **Get a number**, the same one-step buy as a store's (below), through `/api/admin/ecom/00000000-0000-0000-0000-000000000000/numbers`.
  - The customer-facing number can't be bought there (the API refuses it too). A bought number would take live shopper messages before WhatsApp approves it.
- **A store**: the platform administrator, Ecom → Stores → the store → Numbers (customer-facing and admin-facing). API: `PUT|DELETE /api/admin/ecom/{tenantId}/messaging-senders/{channel}?audience=`.
- **The admin panel's Settings → Numbers** (read-only, no credentials) answers "which number is used where" (`numberMap`, lib/messaging/number-map.ts):
  - **Numbers your messages go out from**: one row per audience and channel with the number that really sends, what it is used for, and where it comes from: the store's own, the platform's, or the customer number (staff SMS, and staff WhatsApp while no admin number is active). A number waiting for WhatsApp is named under the one still sending.
  - **Numbers people see**: the contact phone and the WhatsApp chat link from Site Controls → Store. No message goes out from these. A chat link to a number that isn't connected here gets a warning, as its chats never reach the admin.

## Getting a store's numbers (messaging add-on, ₹500/month)

The add-on costs ₹500 a month:

| Item | Monthly cost |
| --- | --- |
| Customer-facing Twilio number | ₹101.20 |
| Admin-facing Twilio number | ₹101.20 |
| WhatsApp registration, upkeep and support | ₹197.60 |
| Cost | ₹400 |
| Price, with the 25% margin (`DEFAULT_MESSAGING_COST_LINES`; migration `2026-11-15_messaging_addon_price_500.sql`) | ₹500 |

Message usage is billed from the wallet as before.

When a store buys it, the platform administrator opens **Ecom → Customers → the store → SMS & WhatsApp numbers**. For each audience, **Get a number** does the following (`lib/messaging/tenant-numbers.ts`, `/api/admin/ecom/[tenantId]/numbers`):

1. Searches the platform's Twilio account by US area code. Twilio sells no Indian numbers.
2. Buys the chosen number, after a confirm that shows the monthly price, and points its incoming messages at the platform webhook.
3. Binds the number to every channel the audience has: customer gets WhatsApp and SMS, admin gets WhatsApp. No credentials are stored (`platform_account`); the number sends through the platform's Twilio account.
4. Registers the number as a WhatsApp sender on the platform's WhatsApp Business account under the display name you typed, which Meta reviews. The status shows on the page, with Refresh, Retry WhatsApp and Release. Release removes the number from WhatsApp and gives it back to Twilio, which stops the charges.
5. Holds WhatsApp back until the sender is Online:
   - The SMS row is `active` at once. The WhatsApp row is saved `pending`, and the card shows "Waiting for WhatsApp".
   - Sender lookups only take `active` rows, so the audience's previous number keeps sending WhatsApp: the customer-facing number, or on the flagship the platform default.
   - Every 5 minutes, the `messaging_numbers_online` job (`/api/cron/messaging-numbers-online`) checks the pending senders. When one is Online, the job makes its row `active`. Refresh status does the same.
   - Retry WhatsApp puts the row back to `pending` until the sender is Online again.
   - A row that is already active stays active if WhatsApp later reports it offline. The page shows the status, and Retry is there.

Local dev and tests use a fake number provider (`number-provider.ts`): nothing is bought.

- **WhatsApp account policy:** Meta expects each business to have its own WhatsApp Business account. Registering store numbers on the platform's account works for now, but a display name Meta doesn't see as related to the verified business can be rejected. The long-term path is each store connecting its own account through Twilio's Tech Provider sign-up.
- **SMS in India:** SMS on a Twilio number goes over the international route (about ₹7.86 per message). Once the JEFFIS header is registered with AWS (India DLT on AWS, below), a store's customer SMS moves to the shared header.

## Which number sends

`getTenantSender(tenant, channel, audience)` (store-core) and `tenantSender(...)` (messaging-service) take the audience's own row, else the customer row, else (flagship only) the platform env (`TWILIO_WHATSAPP_FROM`, `TWILIO_FROM_NUMBER`, the AWS keys). So nothing changes until a number is entered. The flagship has no tenant, so its rows are looked up under `00000000-0000-0000-0000-000000000000` both by store-core's direct sends (`ownSender`) and by messaging-service (`messagingTenant()`).

- **A store without a number** can't send SMS or WhatsApp. messaging-service locks the channel (`channel_locked`), and store-core's direct sends (support replies, the admin assistant, CRM free text, campaign SMS) report the channel unconfigured. They never fall back to the platform env, whose numbers are the flagship's.
- **API workspaces** (the ecom dashboard's Play and Bulk messages, `/v1`): a workspace without a number of its own sends from the platform's `api` number; until one is bound, from the flagship's ecom number (a flagged crossing), else the platform env. `metadata.sender.tenant` records the row's owner, so status callbacks and polling use that row's account. Replies to the ecom number land in the support inbox.
- **Showcase leads** (outreach contacts that are not store owners or shoppers): their WhatsApp goes from the platform's `team` number once one is active, so the whole conversation stays on one number and one Support thread; until then from the customer number. A node's "Send from" still wins. The `team` audience never falls back to another number: Team WhatsApp sends fail cleanly instead.
- **Staff verification codes** (an admin's mobile, `admin-mobile.ts`: Account settings and the certificate portal) are sent and billed as the platform, outside the store's Site Controls switches and the add-on lock, so a store with an empty wallet or no add-on still gets them. They go out from the store's admin number, else its customer number (a code by SMS always uses the customer SMS number), else the flagship's numbers as before. A store's row that can't be decrypted falls through to the flagship's numbers instead of failing.
  - The store travels in the service token, not the request: `sendByTemplate({ asPlatform, senderTenant })` → `serviceToken(…, senderTenant)`. messaging-service honours `senderTenant` only on the platform tenant's internal tokens, so it never appears in the public `SendMessageRequest`.
  - The store's admin pod sends to the store's own messaging pod, which takes this one call (`POST /messages`, a platform internal token naming its own store) besides its own tenant's. It used to refuse it.
  - `metadata.sender.tenant` names the store, so status callbacks and polling use its row. The message itself stays the platform's.

- Callers pass `audience`: `sendByTemplate({ audience })` (→ `POST /messages { audience }`), `sendWhatsAppDirect({ audience })`, `getWhatsAppProvider(audience)`.
- Admin-facing today: the admin assistant's replies, admin mobile verification codes (from the store's numbers, above), and the "staff only" reply.
- Everything else defaults to `customer`.
- messaging-service records `metadata.sender.audience` on each message, so delivery callbacks and polling use the same account.

## Inbound

All numbers point at one webhook: Twilio `https://jeffistores.in/api/webhooks/twilio`, or the AWS SNS topic → `/api/webhooks/aws-messaging`. The number messaged (`To`, or `display_phone_number` on AWS) decides the store and audience (`resolveInbound`, matched on digits). The legacy `?t=<tenantId>` hint still works for a number with no row.

- **admin number**: only the admin assistant.
  - Anyone who isn't an eligible admin gets one "this number is for staff only, message us at <customer number>" reply a day.
  - Nothing from it reaches the customer chat.
- **ecom number** (flagship): the support inbox (`handleInboundWhatsApp` with `audience: 'ecom'`), with no shopper assistant.
  - The session remembers the number last messaged (`support_sessions.wa_audience`: customer or ecom).
  - Replies go out from that number: text, attachments, and the template sent outside the 24-hour window. A store owner who wrote to the ecom number gets the answer in the same chat.
- **team number** (flagship): only Team WhatsApp in Support (`handleTeamWhatsApp`, controller `lib/team-whatsapp`), on Twilio, AWS and Meta alike. STOP opts the person out and is confirmed from the same number.
- **customer number**: the customer chat and the shopping assistant.
  - A STOP from an outreach lead we wrote to also opts them out of outreach, whether or not a workflow waits for their reply (`outreach/inbound.ts`).
  - On a store **without** a separate admin number, an admin's verified mobile still reaches the assistant (the old shared-number behaviour).
  - Once the store has an admin number, the customer number never reaches the assistant.
- **Twilio signatures**: checked against the platform's `TWILIO_AUTH_TOKEN`.

## Team WhatsApp: one support timeline per lead

Controller → Support → Team WhatsApp keeps one thread per lead (one per phone, `team_wa_conversations` / `team_wa_messages`, code in `controller-service/src/lib/team-whatsapp`). Every WhatsApp message to or from the lead lands there, not only the chats a hand-off starts.

- **Outbound.** A lead's WhatsApp goes out from the Team number once one is bound (a node's "Send from" still wins; never the API service number). Each send is recorded in the thread when its `outreach_messages` row is saved: the workflow's sends (Showcase preview link, questions, follow-ups, templates), the AI agent's replies and the team's own messages. Delivery and read receipts update the thread by provider message id.
- **Inbound.** A lead's reply to any platform number is mirrored into the thread (sender `customer`), deduplicated by provider id. On the Team number the outreach inbound path still runs, so a workflow waiting for a reply sees it. STOP opts the person out.
- **Sender tag.** Each message says who sent it: the lead, a team member, a workflow (with the workflow's name and a link to the run) or the AI. The AI call shows as an entry with its summary, flags and a transcript link.
- **Take over / hand back.** A team member can take the lead over at any time. While taken over, every workflow step that reaches the lead waits (the run shows "held: taken over", with no time limit), the AI does not answer their messages and automated sends are refused with `taken_over`; the team's own sends are never held. The team's messages are also stored as the lead's outreach messages, so the AI knows what was said. "Hand back to workflow" clears the takeover and any hand-off (the AI resumes) and wakes the held runs at once. A hand-off node with "Open a Team WhatsApp chat" assigns the thread to its team and marks it taken over, so the rest of that run waits for the hand-back instead of ending.
- **Rules.** Free text only inside WhatsApp's 24-hour window; outside it the approved support reply template carries the text. No consent, opted out or suppressed: only notes. With no Team number bound the inbox says so and links to Providers → Numbers; nothing borrows another number.

## Admin assistant sign-in (WhatsApp)

A verified admin mobile (`admin_mobiles`) is not enough. Each (store, admin, phone) needs a session (`controller-service/src/lib/admin-agent/whatsapp-auth.ts`):

1. The first message gets a challenge. The admin sends the 6-digit code from the authenticator app they use for admin sign-in. Without one, a 6-digit code is emailed to their address.
2. A correct code opens an **8-hour** session and answers the message that triggered the challenge.
3. **LOGOUT** ends every session for that phone.
4. **5 wrong codes** lock sign-in for 15 minutes.
5. The existing gates still apply on every message:
   - store switch (`feature_agent_whatsapp_enabled`)
   - plan scope `agent:write`
   - the admin's own `agent:write`
   - YES/NO approval for every change, with money, cancellations and mass sends kept panel-only

## Shopping assistant links

Customer tools (`customer-agent/tools.ts`, through `getCustomerTool`) add `url`, the product's page on this store, to every product they return. The prompt asks the assistant to:
- find products in the catalogue,
- ask one question when the need is vague,
- suggest 1–3 products with name, price, stock and the url on its own line,
- send only urls the tools returned.

WhatsApp shows a preview of the first link.

## Going live (API service and Team WhatsApp numbers, 2026-12-21)

1. Release: the migration `controller-service/database/platform-only/migrations/2026-12-21_messaging_sender_api_team_audiences.sql` widens the audience checks; the schema diff adds `team_wa_conversations` and `team_wa_messages`.
2. Choose and bind an API service number (WhatsApp + SMS) and a Team WhatsApp number on Providers → Numbers. Neither is chosen yet; until then API sends stay on the ecom number (flagged) and Team WhatsApp says no number is bound.
3. Point the Team number's incoming webhook at `https://jeffistores.in/api/webhooks/twilio` (Twilio), the AWS SNS topic, or the Meta app's webhook (a Meta number), and register it on WhatsApp.

## Going live

1. Release this change. The schema diff adds the `audience` column; the flagship migration `controller-service/database/platform-only/migrations/2026-11-14_messaging_sender_audience_key.sql` drops the old (tenant, channel) key.
2. Buy or assign the extra numbers. Point each number's incoming webhook at the URL above; no `?t=` is needed.
3. Enter them:
   - flagship: the controller's Providers → Numbers
   - each store: Ecom → store → Numbers
4. WhatsApp templates belong to the WhatsApp Business account. A number on the same account (the flagship's three) shares its approved templates. A store's own Meta account (Cloud API number) needs its templates approved there.

## Workflow WhatsApp is utility only

_Added 2026-12-09._ Workflows and Outreach send only Meta **utility** templates on WhatsApp, never marketing.

- The controller sends `requireUtility: true` on `POST /messages`; messaging-service answers 422 `not_utility` for anything else. The category is the one Meta holds for the copy on the number (`wa_meta_templates.category`), else the library's, else the seed catalog's.
- The editor's picker lists utility templates only and publishing flags the rest. The samples send marketing messages (cold intros, win-backs, cart reminders) by email or SMS.
- Not covered yet: a shopper agent's own store sends (controller `lib/outreach/agent/store/messaging.ts`), which include `cart/abandoned`.

**How a template reaches a Meta number.** Connect and Resync submit the store's whole catalog. Every 10 minutes the leader pod also refreshes status and category, submits catalog entries the account has none of, and retries failed ones (at most every 6 hours, 20 submissions per account per run), so a template added to the catalog goes to Meta on its own. A rejected one goes again on Resync after its text changes. Until Meta approves it, a send gets 422 `template_not_approved` and the run log names the template.

If Meta moves an approved template to marketing, workflow sends refuse it. Nothing resubmits an approved template: appeal in WhatsApp Manager, or reword it under a new slug.

Utility is not unlimited: the number's own Meta messaging limit (unique recipients per 24 hours, by tier) still applies to utility messages. WhatsApp Manager shows the current tier.

## Providers for Outreach

_Added 2026-11-24._ The controller's **Settings → Providers → Integrations** holds the Outreach program's configuration, for the platform owner only. It is non-secret and goes to `platform_provider_settings` (`voice_provider`, `voice_config`, `sms_dlt_entity_id`, `sms_dlt_sender_ids`). No key, token or password is typed in, stored or shown: they come from the platform's secrets as env vars, and the page only says whether each is set and tests it. voice-service reads the configuration from `GET /api/internal/outreach/voice-config` on the controller with a service token whose `service` is `voice`, and reads its own copy of the secrets.

| Setting (typed in the controller) | Where it comes from |
| --- | --- |
| Call provider | Exotel places real calls (AgentStream). Twilio test line calls only the test numbers. |
| Exotel Account SID, region | Exotel dashboard → Settings → API settings (the host beside the keys: `api.in.exotel.com` for Mumbai) |
| Exotel caller number | Exotel → ExoPhones: the 140-series number |
| AgentStream app ID | Exotel App Bazaar: the flow with the AgentStream applet, the number in its URL |
| Twilio from number | Twilio Console → Phone numbers |
| Test numbers | Your own phones, E.164, at most 20 |
| Voice per language, speech models | Sarvam's Bulbul v3 voice list (`en` ishita, `hi` priya, `ta` ishita, `te` neha, `kn` neha, `ml` pooja, `mr` priya, `bn` roopa, `gu` priya by default); models default to Saaras v3 (speech-to-text) and Bulbul v3 (text-to-speech) |
| Azure Speech region | The region of the Speech resource |
| Claude model ID | Default `claude-haiku-5-5` |
| DLT entity ID, sender IDs | Airtel DLT portal: Entity → Profile, and Headers. Env fallbacks are `AWS_SMS_DLT_ENTITY_ID` and `AWS_SMS_DLT_SENDER_IDS` (comma-separated); a store override row wins over both. Each SMS template's DLT template ID is set on the template |

| Secret (env only) | Where it comes from |
| --- | --- |
| `EXOTEL_API_KEY`, `EXOTEL_API_TOKEN` | Exotel dashboard → Settings → API settings |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | Twilio Console → Account info (the messaging account) |
| `SARVAM_API_KEY` | Sarvam dashboard → API keys |
| `AZURE_SPEECH_KEY` | Azure portal → the Speech resource → Keys |
| Claude | Workload identity federation (`ANTHROPIC_ORGANIZATION_ID` plus the environment's identity ids); `ANTHROPIC_API_KEY` only as a fallback |

On the Airtel DLT portal, add PE–TM chains for Karix and Sinch, the telemarketers AWS End User Messaging delivers through, and Exotel's TM ID `1002641844184516305` for calls. **Test Exotel** reads the account balance with the keys in the secrets; it places no call.

## India DLT on AWS

Indian SMS must carry the Principal Entity ID and the content template ID. On AWS End User Messaging both go in `DestinationCountryParameters` (`IN_ENTITY_ID`, `IN_TEMPLATE_ID`), and only for +91 numbers. A send with an entity ID but no template ID still goes out (AWS may reject it) and logs one `sms_dlt_template_id_missing` warning naming the template slug, never the number.

Where each id comes from:
- Entity ID, first match wins: the store sender's `dlt_entity_id`, then the Providers setting `sms_dlt_entity_id` (the store's row, then the platform default), then env `AWS_SMS_DLT_ENTITY_ID`.
- Template ID, first match wins: the per-send `dlt_template_id`, then the template's `sms_dlt_template` row (set by `dltTemplateId` on a seed catalog SMS entry, the "DLT template ID" field in the SMS template editor, or `dlt_template_id` on the template API).
- Sender id: the row's `dlt_header`, else `sms_dlt.default_header`, replaces the origination identity for Indian sends.
- Message type: the row's `dlt_route` (`promotional` sends as PROMOTIONAL; transactional, service and otp as TRANSACTIONAL); with no row, a marketing/promotional/campaign template category sends as PROMOTIONAL.

**India SMS (DLT) via AWS sender.** An SMS sender of this type (Settings → Numbers for the flagship, Ecom → store → Numbers for a store) is an `aws` row with `credentials: 'platform'`: messaging-service sends with the platform's own AWS credentials from **ap-south-1**, so no keys are stored or shown. Pick a header from the platform's registered headers (`sms_dlt_sender_ids`; shared under Jeffi's entity) or enter the store's own header plus its own entity ID. "Check sender ID" calls `DescribeSenderIds` in ap-south-1 and shows Registered or Not registered; it requests nothing. Only the platform administrator can create, change or remove senders. The DLT sheet to approve before registering templates is `infra/docs/DLT_SMS_TEMPLATES.csv` (`node infra/scripts/dlt-template-sheet.mjs > infra/docs/DLT_SMS_TEMPLATES.csv`). SMS bodies start with the brand, say "Rs." (a rupee sign forces UCS-2: 70 characters a segment) and stay GSM-7.

One-time steps for the founder:
1. On the Airtel DLT portal, add PE–TM chains for **Karix and Sinch**, AWS's Indian aggregators.
2. Register transactional sender IDs in the AWS console in **ap-south-1**; promotional ones go through an AWS Support case.
3. Set the entity ID (`sms_dlt_entity_id` in Providers, or `AWS_SMS_DLT_ENTITY_ID`) and fill each SMS template's DLT template ID.
