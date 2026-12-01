# WhatsApp business inbox

A store links its own WhatsApp number in **Settings › WhatsApp** (about a minute, through Meta's Embedded Signup), and
the admin panel's **Support** inbox then works as that number's WhatsApp: chats, media, templates, staff assignment,
internal notes, an operations panel (orders, quotations, invoices, payments) and an AI copilot. Everything is per
store: messages and settings in the store's own database, AI usage billed to the store's AI credits, Meta's
conversation charges billed by Meta to the store's own WhatsApp Business Account.

## How it fits together

| Piece | Where |
| --- | --- |
| Connect / disconnect, inbox AI settings | `packages/store-core/src/lib/messaging/meta-connect.ts`, `components/admin/whatsapp/WhatsAppSettingsPanel.tsx`, `admin-service/.../api/(admin)/admin/settings/whatsapp/**` |
| Graph API client | `packages/store-core/src/lib/messaging/meta-graph.ts` (app), `messaging-service/src/providers/meta.ts` (templates, template sends) |
| The store's number | control-plane `tenant_messaging_senders` row, provider `meta`, audience `customer`; the business token is encrypted in `config_enc`, the Cloud API ids sit in `meta` for webhook routing |
| Webhook | `controller-service/src/app/api/(public)/webhooks/meta-whatsapp/route.ts` → `controller-service/src/lib/messaging/meta-webhook.ts`, routed by `phone_number_id` (messages) or WABA id (templates) to the store |
| Chats | `support_sessions` (`wa_provider = 'meta'`), `support_messages` (`origin`: `phone` = sent from the WhatsApp Business app, `history` = imported, `auto` = AI auto-reply), media in the store's private Drive |
| Templates | the store's own WABA; per-store state in `wa_meta_templates`, submitted and synced by `messaging-service/src/wa-meta.ts` |
| AI | `packages/store-core/src/lib/support/wa-ai/**`, results in `support_ai_insights`; every call through the AI gateway |

Media never goes to the public bucket or CDN: inbound media is downloaded from Graph into the store's Drive (private
vault bucket, signed reads), and outbound documents are uploaded to Meta from there.

## Founder setup (one time)

Nothing Meta-side is automated: these are the founder's steps, on the business account (admin@jeffistores.in), never a
personal login. Until they are done, Settings › WhatsApp says "not set up yet" and nothing else changes.

### Meta Tech Provider checklist

1. **Business verification** of the Jeffi Stores business portfolio in Meta Business Manager.
2. **The Meta app** (the platform app already in `META_APP_ID`, type Business): add the **WhatsApp** product and
   **Facebook Login for Business**.
3. **Become a Tech Provider** (WhatsApp › Getting started in the app dashboard) and finish the access verification.
4. **App Review** for advanced access to `whatsapp_business_management`, `whatsapp_business_messaging` and
   `business_management`. Meta wants a screencast: Settings › WhatsApp › Connect, the popup, a message received in
   Support, a reply sent, a template sent.
5. **Embedded Signup configuration**: Facebook Login for Business › Configurations › Create, login variation
   "WhatsApp Embedded Signup", assets "WhatsApp accounts", the three permissions above. Its id is `META_ES_CONFIG_ID`.
   Coexistence (keeping the WhatsApp Business app on the number) is the v4 `whatsapp_business_app_onboarding` flow:
   check Meta's current requirements for the app version and countries before announcing it.
6. **Webhook**: app dashboard › WhatsApp › Configuration
   - Callback URL `https://jeffistores.in/api/webhooks/meta-whatsapp`
   - Verify token: the value of `META_WEBHOOK_VERIFY_TOKEN` (any long random string)
   - Subscribe to: `messages`, `smb_message_echoes`, `history`, `smb_app_state_sync`,
     `message_template_status_update`, `template_category_update`, `account_update`,
     `phone_number_quality_update`, `phone_number_name_update`.
7. **Allowed domains** for Facebook Login: every admin host (`jeffistores.in`, `admin.jeffistores.in`,
   `admin-*.jeffistores.in` patterns as Meta allows, and the stores' custom admin domains).

### Env keys

| Key | Who reads it | Notes |
| --- | --- | --- |
| `META_APP_ID`, `META_APP_SECRET` | controller, store admin, messaging-service | already set for Social; the same Tech Provider app |
| `META_ES_CONFIG_ID` | store admin | Embedded Signup configuration id |
| `META_WEBHOOK_VERIFY_TOKEN` | controller | webhook verify handshake |
| `META_GRAPH_VERSION` | all | optional, default `v27.0` |
| `META_WHATSAPP_PHONE_NUMBER_ID`, `META_WHATSAPP_TOKEN`, `META_WHATSAPP_WABA_ID` | app, messaging-service | optional: a platform-owned Cloud API number for Providers › WhatsApp = Meta |

Set them with `scripts/set-secret.sh <KEY>` (into `jeffi/production`, which `jeffi/store` is rebuilt from; add
`--also messaging` for `META_APP_ID` and the `META_WHATSAPP_*` keys), then restart the controller, the store pods and
messaging-service. Locally they go in each service's `.env.local.overrides`.

## What a store does

1. Settings › WhatsApp › Connect. Two choices:
   - **Keep the WhatsApp Business app** on the number (coexistence): scan the QR in the app. Contacts and up to six
     months of chat history are imported; messages the owner sends from the phone show in Support as "WhatsApp app".
   - **A number not on WhatsApp**: verify it by OTP in the popup, then set a 6-digit two-step PIN.
2. Jeffi subscribes to the number's webhooks, saves it as the store's customer WhatsApp number (replacing a number
   Jeffi assigned, after a warning), shows a "Chat on WhatsApp" link on the storefront, invoices and quotations, and
   submits the inbox templates to the store's own WABA for Meta approval.
3. Support is the inbox. Disconnect is on the same page.

Only the store owner (super_admin with settings write) can connect or disconnect.

## Inbox

- Chat list with unread counts, search, WhatsApp filter; a chat shows images, video, voice notes (with the AI's
  transcript), documents, stickers, locations and contacts, read ticks, and the 24-hour window.
- Inside the window staff reply freely, with several attachments at once. Outside it the composer becomes a template
  picker (only templates approved on the store's number). "New chat" starts a conversation with a template.
- Assign to a team member, internal notes (never sent), echoes from the phone app.
- Operations panel: the customer (matched by phone, created if new), their orders, quotations, invoices, payments and
  dues; one click to send a product, create/send a quotation, convert an accepted quotation to an order and invoice,
  send an invoice/quotation/order PDF, a payment link or the store's UPI QR, or an order status. Outside the window
  these go as the approved utility templates with a document header.
- "Send on WhatsApp" on the order, quotation and invoice pages.

## AI

Per customer message (through the AI gateway, billed to the store): voice notes transcribed, images read (product
photos, handwritten lists, payment screenshots → UTR matched to the store's open UPI intents), intent classified
(product enquiry, quote request, order status, payment proof, complaint), items/specs/quantities extracted in
Tamil/Hindi/English mixes and matched to the catalog by meaning and spec. Staff get a suggested reply card (Send /
Send product card / Add to quote), a draft quotation from the chat, an offer to convert and send a payment link when a
quotation is accepted, a chat summary, and follow-up nudges for quotations left unanswered.

Guardrails: prices and discounts come only from the catalog; quotations and invoices are drafts until staff approve;
a payment screenshot only suggests a match. Auto-reply is per store, **off by default**, answers only simple
questions above the store's confidence threshold and inside its business hours.

## API (admin)

| Route | What |
| --- | --- |
| `GET/PUT /api/admin/settings/whatsapp[/inbox]`, `POST/DELETE …/connect`, `POST …/templates` | connection state, connect/disconnect (store owner), inbox AI settings, resubmit templates |
| `GET /api/admin/support/sessions/:id/context` | the operations panel (customer, orders, quotations, payments, dues, window, provider) |
| `POST …/sessions/:id/{customer,notes,assign,template,send}` | create/link the customer, internal notes, assign, send a template, send product / document / payment link / UPI QR / order status |
| `POST …/sessions/:id/quotations/:qid/convert` | accepted quotation → unpaid order + invoice |
| `GET /api/admin/support/{agents,templates,products}`, `POST …/new-chat`, `POST …/send-document` | team list, approved templates, product picker, start a chat, "Send on WhatsApp" from order/quotation/invoice pages |
| `GET …/sessions/:id/ai`, `POST …/ai/{analyze,summary,quote,payment}`, `POST …/ai/insights/:iid` | AI cards: re-read, summarise, draft quotation, attach a UTR for approval, send/dismiss a suggestion |

messaging-service: `POST /wa/meta/templates/sync`, `GET /wa/meta/templates`, `GET /wa/inbox-templates`.
Webhook: `GET/POST /api/webhooks/meta-whatsapp` (controller; listed in `service-routing.ts` PLATFORM_WEBHOOKS).

## Known limits

- Order and invoice PDFs need the order's tax invoice; an order without one answers "no invoice yet".
- The UPI QR uses the store's own UPI ID (UPG); a PhonePe store sends a payment link instead.
- "Attach to order" on a payment screenshot only lands on a UPI payment that failed or expired (that is when the
  existing UTR confirmation accepts one); an open payment still settles through its own flow. Staff always approve.
- Product suggestions carry stock status, not quantities.
- Providers › WhatsApp = Meta (a platform-owned number from `META_WHATSAPP_*`) sends free text; templates are only
  submitted for numbers a store connects in Settings › WhatsApp.
- Auto-reply only runs on chats on a store's own Meta number. Twilio/AWS chats keep the existing support assistant.

## Billing

- Meta charges the store's WABA directly for conversations (Tech Provider model). Jeffi's price row `meta:whatsapp`
  is ₹0 cost and fee by default (Controller › pricing can change it); the wallet estimate is skipped for meta sends.
- A store with its own Meta number isn't locked behind the SMS & WhatsApp add-on for WhatsApp.
- AI is metered per store through the gateway like every other AI feature.
