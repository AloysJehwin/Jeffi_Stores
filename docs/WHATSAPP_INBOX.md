# WhatsApp page

**Conversations › WhatsApp** (`/admin/whatsapp`) is the store's own WhatsApp number inside the admin panel: link the
number there in about a minute (Meta's Embedded Signup), then chat with customers and suppliers in a full-screen,
WhatsApp-like client with the app's data and tools beside each chat. It is **human to human**: staff talk, the AI is
their copilot (suggestions, drafts, summaries, transcripts, extraction) and never writes to a customer on its own
unless staff set a timer on that chat. The AI that answers customers by itself (support assistant, self-service) stays
in **Support**, which keeps web, app, email and Jeffi-assigned numbers.

Everything is per store: messages and settings in the store's own database, AI usage billed to the store's AI credits,
Meta's conversation charges billed by Meta to the store's own WhatsApp Business Account. Scopes `whatsapp:read` /
`whatsapp:write` (every store plan; `customers:*` also satisfies them); linking/unlinking and the store-wide AI settings
are the store owner's.

## How it fits together

| Piece | Where |
| --- | --- |
| The page | `admin-service/src/app/(admin)/admin/whatsapp`, `packages/store-core/src/components/admin/whatsapp/app/**` (shell, list, thread, composer, info pane) |
| API | `admin-service/.../api/(admin)/admin/whatsapp/**` (thin routes) over `packages/store-core/src/lib/whatsapp/**` and the shared chat bodies in `lib/support/inbox/api/**` (Support's routes use the same bodies) |
| Link / unlink, AI settings | `lib/messaging/meta-connect.ts`, `app/{LinkPanel,SettingsDrawer,useEmbeddedSignup}` |
| Timers and reminders | `lib/whatsapp/{timers,reminders}.ts`, swept every minute per store by `/api/cron/support-away-notify` |
| Graph API client | `packages/store-core/src/lib/messaging/meta-graph.ts` (app), `messaging-service/src/providers/meta.ts` (templates, template sends) |
| The store's number | control-plane `tenant_messaging_senders` row, provider `meta`, audience `customer`; the business token is encrypted in `config_enc`, the Cloud API ids sit in `meta` for webhook routing |
| Webhook | `controller-service/src/app/api/(public)/webhooks/meta-whatsapp/route.ts` → `controller-service/src/lib/messaging/meta-webhook.ts`, routed by `phone_number_id` (messages) or WABA id (templates) to the store |
| Chats | `support_sessions` with `channel = 'whatsapp'` and `wa_provider = 'meta'` (+ `pinned_at`, `archived_at`, `labels`, `ai_enabled`, `ai_timer_*`, `ai_reply_due_at`, `remind_*`), `support_messages` (`origin`: `phone` = sent from the WhatsApp Business app, `history` = imported, `auto` = AI on a timer; `reply_to_id`, `reactions`), media in the store's private Drive |
| Templates | the store's own WABA; per-store state in `wa_meta_templates`, submitted and synced by `messaging-service/src/wa-meta.ts` |
| AI | `packages/store-core/src/lib/support/wa-ai/**`, results in `support_ai_insights`; every call through the AI gateway |

Media never goes to the public bucket or CDN: inbound media is downloaded from Graph into the store's Drive (private
vault bucket, signed reads), and outbound documents are uploaded to Meta from there.

## Founder setup (one time)

Nothing Meta-side is automated: these are the founder's steps, on the business account (admin@jeffistores.in), never a
personal login. Until they are done, the WhatsApp page says "not set up yet" and nothing else changes.

### Meta Tech Provider checklist

1. **Business verification** of the Jeffi Stores business portfolio in Meta Business Manager.
2. **The Meta app** (the platform app already in `META_APP_ID`, type Business): add the **WhatsApp** product and
   **Facebook Login for Business**.
3. **Become a Tech Provider** (WhatsApp › Getting started in the app dashboard) and finish the access verification.
4. **App Review** for advanced access to `whatsapp_business_management`, `whatsapp_business_messaging` and
   `business_management`. Meta wants a screencast: Conversations › WhatsApp › Link, the popup, a message received, a
   reply sent, a template sent.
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

1. Conversations › WhatsApp › Link your WhatsApp. Two choices:
   - **Keep the WhatsApp Business app** on the number (coexistence): scan the QR in the app. Contacts and up to six
     months of chat history are imported; messages sent from the phone show as "WhatsApp app".
   - **A number not on WhatsApp**: verify it by OTP in the popup, then set a 6-digit two-step PIN.
2. Jeffi subscribes to the number's webhooks, saves it as the store's customer WhatsApp number (replacing a number
   Jeffi assigned, after a warning), shows "Chat on WhatsApp" on the storefront support page, invoices and quotations,
   and submits the utility templates to the store's own WABA for Meta approval.
3. The page becomes the chat client. The header shows the business photo, name, number and quality; its settings drawer
   has unlink, template resubmit, profile refresh and the AI settings.

## The client

- **List:** search, filters (all / unread / mine / unassigned / archived), labels, pin, archive, unread badges, reminder
  bells, assignment, "New chat" (with a template). The sidebar item shows the unread count.
- **Thread:** WhatsApp-style bubbles with date separators, ticks, replies (quotes) and reactions both ways; images,
  video, voice notes (waveform + the AI's transcript), documents with a PDF preview, stickers, locations, contact cards;
  messages sent from the phone app appear live. The 24-hour window shows in the header; outside it the composer is the
  approved-template picker.
- **Composer:** emoji, photos/videos/documents (several at once), voice notes recorded in the browser, quick replies,
  internal notes, **Products** (search the catalog, multi-select, each sent as an image card with its storefront link,
  `utm_source=whatsapp`), **Documents** (this customer's quotations, invoices, order confirmations, payment link, UPI
  QR, order status; outside the window as the document-header templates).
- **AI strip** (store and chat switches): the suggested reply (Use / Send), matched products to send, a payment
  screenshot's UTR matched to an open UPI payment (staff approve), a summary. **AI → Quotation** on one or several
  messages: summary + lines matched to the catalog, ambiguous/unmatched lines flagged, edited in the side panel, then
  one click creates the quotation and sends its PDF. Prices come only from the catalog.
- **AI timer** (per chat, off by default): "let the AI reply if nobody answers in 10 / 30 / 60 min" (optionally until a
  time), shown as a countdown in the header; any human reply cancels it; a store-wide default timer is optional and off.
  The AI answers only above the store's confidence threshold and never for complaints or payment proofs; when it
  declines, the assigned staff member gets a bell notification.
- **Reminders** per chat (1 h / 3 h / tomorrow 10:00 / custom): a bell notification to the assigned staff member.
- **Info pane:** the contact, labels, assignment, reminder, the customer's orders, quotations, invoices, payments and
  dues with one-click actions (convert an accepted quotation, payment link, UPI QR, documents), notes, AI history.
- Read-only members see chats but get no composer or actions. Support shows "Open in WhatsApp" for these chats.

## API (admin)

Base `/api/admin/whatsapp` (`whatsapp:read`; writes `whatsapp:write`; a chat route only reaches chats on the linked number):

| Route | What |
| --- | --- |
| `GET ''`, `POST/DELETE connect`, `PUT settings`, `GET/POST templates`, `POST profile` | bootstrap (connection, settings, me), link/unlink and AI settings (owner), approved templates / resubmit, refresh the business profile |
| `GET chats`, `GET/PATCH chats/:id` | the list (filters, labels, cursor) and pin / archive / labels / AI switch / close |
| `GET/POST chats/:id/messages`, `POST chats/:id/{attachments,read}`, `POST chats/:id/messages/:mid/reaction` | thread pages, send (with reply-to), uploads, read receipts, reactions |
| `PUT chats/:id/{ai-timer,reminder}` | the AI timer and reminders |
| `POST chats/:id/products`, `POST chats/:id/ai/quote-draft`, `POST chats/:id/quotations` | product cards, AI → quotation draft, create (and send) the quotation |
| `chats/:id/{context,customer,notes,assign,template,send,quotations/:qid/convert}`, `chats/:id/ai/**` | the info pane, documents, payment link / UPI QR, AI cards (the same bodies as Support's) |
| `GET agents`, `GET products`, `POST new-chat`, `POST send-document`, `GET stream` | team list, product search, start a chat, "Send on WhatsApp" from order/quotation/invoice pages, live events |

messaging-service: `POST /wa/meta/templates/sync`, `GET /wa/meta/templates`, `GET /wa/inbox-templates`.
Webhook: `GET/POST /api/webhooks/meta-whatsapp` (controller; listed in `service-routing.ts` PLATFORM_WEBHOOKS).

## Known limits

- Order and invoice PDFs need the order's tax invoice; an order without one answers "no invoice yet".
- The UPI QR uses the store's own UPI ID (UPG); a PhonePe store sends a payment link instead.
- "Attach to order" on a payment screenshot only lands on a UPI payment that failed or expired (that is when the
  existing UTR confirmation accepts one); an open payment still settles through its own flow. Staff always approve.
- Product suggestions carry stock status, not quantities.
- Providers › WhatsApp = Meta (a platform-owned number from `META_WHATSAPP_*`) sends free text; templates are only
  submitted for numbers a store links on the WhatsApp page.
- The AI timer only runs on chats on a store's own Meta number. Twilio/AWS chats keep the existing support assistant
  in Support.

## Billing

- Meta charges the store's WABA directly for conversations (Tech Provider model). Jeffi's price row `meta:whatsapp`
  is ₹0 cost and fee by default (Controller › pricing can change it); the wallet estimate is skipped for meta sends.
- A store with its own Meta number isn't locked behind the SMS & WhatsApp add-on for WhatsApp.
- AI is metered per store through the gateway like every other AI feature.
