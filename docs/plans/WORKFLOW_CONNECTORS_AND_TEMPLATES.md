# Workflow connectors, best-channel send and more templates

Status: building (2026-12-04). Follows [WORKFLOW_GENERIC_INPUTS.md](WORKFLOW_GENERIC_INPUTS.md): templates take typed trigger
inputs, never a store, tenant or owner picker.

## What already exists

SMS (`sms.template`, a DLT template), email (`email.send`) and WhatsApp (`whatsapp.template`, `whatsapp.text`,
`whatsapp.media`, `whatsapp.buttons`) are nodes today. `http.request` with a Connection reaches any HTTPS API.

## Any library template on WhatsApp and SMS

`whatsapp.template`, `sms.template` and `message.send` send any approved messaging-library template with its `{{1}}`,
`{{2}}`… values (`variables`, keyed `1`, `2`…). The few the outreach tools fill themselves (a lead's `details_needed`,
`callback`, `trial_ending`; a store customer's order and cart messages) still go through the tool. Every other slug goes
through `sendLibraryTemplate` (`lib/outreach/whatsapp.ts`) under the same gates: opt-out, suppression, WhatsApp consent,
the per-contact template quota, capture mode outside production. A store customer never gets a platform library
template: they hear only from the store's own messages.

## New nodes (the contract templates build against)

Every new node: an entry in `node-manifest/`, an executor in `nodes/`, its hooks, dry description, checks and summary in
`library/`, and a fixture in `tests/lib/outreach/workflows/node-fixtures.ts`. A dry run never sends; a live test reaches
only test numbers (phones) and sends nothing to chat apps or sheets unless the node is told to.

### `message.send`: Send message (best channel), category `message`

Tries channels in order and stops at the first that goes out.

| key | kind | notes |
| --- | --- | --- |
| `order` | select, required, default `whatsapp,sms,email` | `whatsapp,sms,email`, `whatsapp,email`, `whatsapp,sms`, `sms,email`, `email,whatsapp`, `whatsapp`, `sms`, `email` |
| `to` | phone | empty: the run's number |
| `email` | text | an address or `{{input.email}}`; empty skips email |
| `from` | select | auto, platform, store (as the other senders) |
| `waTemplate` | template | set: WhatsApp sends this approved template (business-initiated); empty: WhatsApp sends `text` |
| `variables` | args | template variables for `waTemplate` and `smsTemplate` |
| `smsTemplate` | sms_template | SMS needs a DLT template; empty skips SMS |
| `subject` | text | email subject |
| `text` | textarea, required | the WhatsApp text and the email body |

Ports `ok`, `error` (every channel failed or was skipped). Outputs `ok`, `channel` (`whatsapp`/`sms`/`email`),
`messageId`, `tried` (`[{ channel, error }]`).

### `contact.consent`: Record WhatsApp opt-in, category `contact`

WhatsApp only reaches a contact with consent on record (`consent_whatsapp_at`). The voice agent records a spoken yes;
this node records one given elsewhere, such as a form's tick box.

| key | kind | notes |
| --- | --- | --- |
| `consent` | text, required | must read the run's data (`{{input.whatsapp_opt_in}}`); true, yes, on or 1 is a yes |
| `wording` | textarea, required | the exact text the person agreed to, naming the business and WhatsApp |
| `source` | text, required | where they agreed |
| `proof` | text | a submission id or page |
| `to` | phone | empty: the run's number |

Ports `yes`, `no`, `blocked` (opted out, suppressed, or a store customer, whose opt-in belongs to the store). It never
lifts an opt-out and never replaces an earlier opt-in. The evidence lands in `consent_evidence` with a `consent_recorded`
event. The website lead capture and new signup templates use it with a `whatsapp_opt_in` input.

### `data.validate`: Check fields, category `data`

| key | kind | notes |
| --- | --- | --- |
| `phone` | text | an expression; checked and normalised to E.164 (India default) when set |
| `email` | text | an expression; checked and lower-cased when set |
| `required` | args | name -> expression; each must render non-empty |

Ports `valid`, `invalid`. Outputs `valid`, `errors` (`[{ field, error }]`), `phone`, `email`.

### Chat and sheet connectors, category `integration`

Secrets stay unrendered in the saved config (`keepSecrets`) and resolve at send time from `WORKFLOW_SECRET_<NAME>`;
nothing logs a value. Ports `ok`, `error`; outputs `ok`, `status`, `error`.

| type | label | fields |
| --- | --- | --- |
| `slack.message` | Slack message | `webhook` (text, required, default `{{secrets.SLACK_WEBHOOK_URL}}`, hooks.slack.com only), `text` (textarea, required) |
| `discord.message` | Discord message | `webhook` (default `{{secrets.DISCORD_WEBHOOK_URL}}`, discord.com/api/webhooks only), `text` |
| `teams.message` | Microsoft Teams message | `webhook` (default `{{secrets.TEAMS_WEBHOOK_URL}}`, *.webhook.office.com or *.logic.azure.com), `title` (text), `text` |
| `telegram.message` | Telegram message | `botToken` (default `{{secrets.TELEGRAM_BOT_TOKEN}}`), `chatId` (text, required), `text` |
| `sheets.append` | Google Sheets: add row | `credentials` (default `{{secrets.GOOGLE_SERVICE_ACCOUNT_JSON}}`, a service-account key), `spreadsheetId` (text, required), `sheet` (text, default `Sheet1`), `values` (args: column -> value, appended in that order) |

## New templates (pre-built workflows)

Typed inputs on the trigger (or a platform event); stock agents by slug only where one fits. Categories: Sales, Orders,
Feedback, Support, Store owners, Billing, Operations.

| id | category | trigger | idea |
| --- | --- | --- | --- |
| `abandoned-checkout-recovery` | Orders | event checkout.abandoned | wait, send the checkout link, a second nudge on the best channel, then a human task |
| `payment-failed-recovery` | Orders | event payment.failed | payment link now, best-channel reminder, staff task if still unpaid |
| `lead-nurture-drip` | Sales | manual (business, phone, email, category, city) | WhatsApp intro, wait for a reply, SMS/email follow-ups, tag hot or cold |
| `demo-booking-reminders` | Sales | manual (name, phone, email, demo time, meeting link) | confirm now, remind a day and an hour before, ask how it went |
| `nps-survey` | Feedback | manual (name, phone) | three-button rating; promoters asked for a referral, detractors get a ticket and a staff alert |
| `website-lead-capture` | Sales | webhook (name, phone, email, message, source) | check fields, dedupe, add to a sheet, welcome on WhatsApp, alert Slack, answer the form |
| `customer-reactivation` | Sales | list | template to past customers, classify the reply, tag or hand to a person |
| `invoice-payment-reminders` | Billing | manual (name, phone, email, amount, due date, pay link) | reminders before, on and after the due date, staff alert when overdue |
| `new-store-welcome-series` | Store owners | manual (owner, phone, email, store name) | welcome mail and WhatsApp, checklist on day 2, coach call on day 5 |
| `kyb-pending-chaser` | Store owners | event kyb.pending | reminder, the KYB agent, staff task if still pending |
| `store-inactive-winback` | Store owners | event store.inactive | the reactivation agent, then a person |
| `incident-escalation` | Operations | webhook (service, severity, summary, link, on-call phone) | Slack and Teams, page on-call by SMS for critical, escalate if not acknowledged |
| `workflow-failure-alerts` | Operations | error trigger | Slack, email to ops and a staff notice when any workflow fails |
| `daily-ops-digest` | Operations | schedule, daily 09:00 | fetch a metrics URL, AI summary, email and Slack |
| `new-signup-crm-sync` | Operations | webhook (name, email, phone, plan, source) | check, add to a sheet, Slack and Telegram, welcome mail |
| `support-sla-escalation` | Support | inbound message | classify urgency; urgent goes to staff and Slack with a handoff, the rest gets an AI answer |
