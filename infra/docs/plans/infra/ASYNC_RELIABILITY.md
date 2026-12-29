# Async reliability

Side effects that survive a process dying mid-request, a retried request and several replicas.

## Audit (state before this change, 2026-12-04)

### Events and triggers

| Path | How it works | Gap |
| --- | --- | --- |
| `recordEvent` (`controller-service/src/lib/outreach/events.ts`) | Plain insert into `outreach_events` | An audit log, not a bus. Nothing to fix |
| Workflow triggers (`checkout.abandoned`, `payment.failed`, `order.placed`, ...) | SQL polls over the business tables with a lookback window and `sourceRef` dedupe (`outreach/agent/store/triggers.ts`, `workflows/trigger-inputs.ts`) | None for emission: the business row is the event, written in the same statement |
| Workflow resume events | `workflow_events`: stored first, deduped by key, retried by `drainInbox` | Already durable |
| pg `NOTIFY`/`LISTEN` | Not used | - |
| Cron | The cron runner (a Redis claim per job and minute) calls `/api/cron/*`; the in-process schedule holds a Redis lock | Sweeps are the safety net for payments and ads conversions |
| Ads conversions | `ads_conversion_uploads` queue, re-swept from order state | Self-healing |
| Post-payment effects (`payments/capture.ts`) | Run in memory **after** the order transaction commits | **Lost** if the pod dies after commit: the retried webhook sees `already_paid` and returns. Affects emails, admin notice, attribution, move to processing, chat receipt, Route booking |
| Checkout routes (`razorpay/verify`, `orders/create`, `orders/create-direct`) | Same inline pattern | Same gap; not changed here (see Left over) |
| `commitDraftFromCapture` | Sets `pending_payment_intents.committed` **before** creating the order | A crash between the two leaves a paid checkout with no order; not changed here (see Left over) |

Route booking is not a safe call to repeat at Razorpay, but `recordCapturedPayment` inserts the ledger row first
(`ON CONFLICT DO NOTHING`, unique on `(tenant_id, payment_id)`), so a second call returns `duplicate` without
transferring.

### Inbound webhooks

| Webhook | Contract | Duplicate handling before |
| --- | --- | --- |
| Razorpay (`controller .../webhooks/razorpay`, `storefront .../webhooks/razorpay/[tenant]`) | 200 even on a logged error; 503 only for `TransientWebhookError` | None by event id; handlers are mostly idempotent |
| UPI / PhonePe (`handlePhonePeCallback`) | 200/400/404/503 | Re-reads order status (idempotent) |
| Meta WhatsApp | 503 unconfigured, 403 bad signature, else always 200 | Handlers idempotent on message id |
| SNS: `aws-messaging`, `ses-inbound` | 204; 503 so SNS retries | SES inbound by message id; delivery events repeat harmlessly |
| Twilio inbound / status (controller) | Always 200 TwiML / 204, 503 on error | Wallet ops idempotent on `msg:<sid>` |
| Marketplaces (Amazon, Myntra, AJIO, Flipkart) | Store first, then 200 | **Already an inbox**: `marketplace_webhook_events`, unique `(channel, event_key)`, lease, backoff. Left as is |
| Outreach workflow webhooks | - | Own `Idempotency-Key` handling. Left as is |
| Meta social | Always 200 | Only triggers a debounced re-sync; repeating is harmless. Left as is |
| Couriers (Delhivery) | Polled by cron | No webhook |
| messaging-service Twilio status, voice-service status | Server entry files / Python | Not changed here (see Left over) |

### Messaging sends

- `sendMessage` (`messaging-service/src/send.ts`): wallet debit, one provider call inline, `sent` or `failed` + refund.
  No retry, no dedupe: a caller that times out and retries sends twice.
- `@jeffi/bulk` reclaims items locked for 5 minutes and calls `sendMessage` again: **a crash mid-send re-sends**.
- SES throttles are retried inline by `@jeffi/mail-shell`. Twilio, Meta and AWS SMS/WhatsApp are not.
- Campaigns record `reference = messaging:<campaignId>`, which is not unique per message.

### Public and mobile APIs

- public-api `/v1`: Redis-only, `POST` only, no request hash (a reused key with a different body replayed the first
  answer), no in-flight guard (two concurrent retries both ran).
- public-api admin gateway: Redis, hash, 422 and 409 already; `POST` only although it forwards `PATCH`.
- mobile-service: no writes of its own; `/api/*` is forwarded to storefront unchanged. No mobile idempotency added:
  it belongs in the storefront handlers that own those writes.

## Switches

Everything that changes what a request returns or when an effect runs is **off by default**.

| Env | Where | Default | Effect when on |
| --- | --- | --- | --- |
| `WEBHOOK_INBOX=1` | controller, storefront | off | Dedupe inbound webhooks by event id |
| `EVENT_OUTBOX=1` | all store-core apps | off | Post-payment effects go through the outbox |
| `MESSAGING_SEND_RETRY=1` | messaging | off | Transient provider failures are queued and retried; also turns on batch dedupe |
| `MESSAGING_DEDUPE_BATCH=1` | messaging | off | Bulk/batch sends get a derived dedupe key |

Always on (only reachable when a client sends `Idempotency-Key`): public-api idempotency, and the message dedupe
key it passes to messaging.

Every store of state **fails open**: if a table is missing or the database call fails, the request runs as it did
before this change. Apply the DDL before turning a switch on.

## Tables

| Table | Folder | Why there |
| --- | --- | --- |
| `public_api_idempotency` | `public-api-service/database/platform-only/` | Only the platform's public API uses it |
| `webhook_inbox` | `storefront-service/database/` (tenant set) | Store webhooks write it in the store's database |
| `event_outbox` | `storefront-service/database/` (tenant set) | Must share the order's transaction |
| `message_dispatch` | `messaging-service/database/platform-only/` | Beside `messages`, which is platform-only |

No migrations: new tables only. `webhook_inbox.payload` holds provider payloads (customer contact details), so
processed rows are deleted after 14 days and failed ones after 30.

## Idempotency keys (public-api)

Scope = API key id. Header: 1-255 printable characters (400 otherwise). Applies to `POST` and `PATCH`.

1. Hash = SHA-256 of method, path with query, and the body with object keys sorted.
2. Claim with one `INSERT ... ON CONFLICT DO UPDATE ... WHERE expired or abandoned`, so two replicas can't both win.
3. Row exists, other hash: **422** `idempotency_key_reused`. Same hash, still running: **409**
   `idempotency_in_progress`. Finished: stored status and body, with `idempotent-replayed: true`.
4. On the way out the response is stored for 24 h. 5xx and 401/402/403/404/408/409/425/429 release the key instead:
   nothing was done and a retry should run.
5. A binary or oversized (over 1 MB) response marks the key used; a replay gets 409 `idempotency_not_replayable`.
6. A pod that dies holds the key for 5 minutes, then the same request may run again. `POST /v1/messages` also passes
   `metadata.dedupe_key` to messaging, so that re-run does not send twice.

The admin gateway keeps its Redis store; it now covers `PATCH` too.

## Webhook inbox

`claim -> run the handler -> mark processed | failed`.

- Unique `(provider, event_id)`. Razorpay: `x-razorpay-event-id` (else body hash); SNS: `MessageId`; Twilio:
  `MessageSid` (status callbacks add the status and price); Meta and PhonePe: body hash. Store-specific routes put the
  store in `provider`. A row is written only after the signature or credentials check out.
- `processed`: answered with the provider's normal success, handler not run.
- `processing` (another delivery holds it): providers that retry on non-2xx get 503, because a 200 would stop retries
  while the first attempt can still fail. Always-200 providers (Meta, Twilio inbound) get their 200.
- `failed`, or `processing` past its 2-minute lease: claimed again.
- Response codes and bodies are otherwise unchanged, and the work stays inline, so timing is the same.

This is effectively once, not a proof: a pod can die after a handler's effects and before `processed`. The handlers
are idempotent, as audited above.

## Transactional outbox

- The row is inserted in the order's transaction behind a savepoint. If that insert fails, the transaction carries on
  and the effects run inline as before: an outbox problem never blocks a payment.
- One row per effect, so a retry repeats only what failed. `dedupe_key = order:<id>:<payment>:<effect>` is unique.
- After commit the writer drains immediately, so latency matches today.
- The relay drains every 15 s: `UPDATE ... WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED)` takes rows with a
  5-minute lease. Completion is fenced on the attempt number, so an expired holder can't overwrite a newer one.
- It runs outside any request's context, and visits the pod's own database (flagship or pinned store) plus each store
  the process has had a payment webhook or order for.
- Backoff 15 s doubling to 1 h with jitter; after 8 attempts the row is `dead` with its last error.
- Delivery is **at least once**. Effects guard themselves: mails check `email_logs` for the same template and order
  since the event; attribution checks `conversion_order_id`; settlement relies on its ledger; the chat receipt and
  move-to-processing were already safe to repeat; the ads queue is `ON CONFLICT`. The admin "new order" bell can
  appear twice if a pod dies mid-send.
- Covered: `markOrderPaid` (webhooks, sweep, UPI), `applyLinkPayment`, `commitDraftFromCapture`. A gateway with its
  own booking function (manual UPI) still books inline: a function can't be stored in a row.
- Admin view: `SELECT status, count(*) FROM event_outbox WHERE status = 'dead'`. A panel is not built.

## Messaging dedupe, retry and dead letters

- Key: `metadata.dedupe_key`, or (batch dedupe on) a hash of batch id, channel, recipient, template, variables, body
  and reference. Identical duplicates inside one batch then send once.
- Claimed before anything else; `provider_called_at` is stamped just before the provider call.
  - Died before the stamp: the next attempt may send.
  - Died after it: outcome unknown, **never re-sent**; the caller gets the earlier message row. The worker marks
    it `unknown` once its 5-minute hold lapses (the message stays `queued` with that error, still charged).
  - Definitely failed (`failed`, `dead`): an explicit retry may send again.
  - A duplicate before the first has a message row gets 409 `duplicate_in_progress`. Keys are kept 30 days.
- Retried only when the provider certainly did not take the message: 429/503, throttling, refused or unresolved
  connections, SMTP 421/450/451/452, Meta rate-limit codes, and an open circuit breaker. Timeouts, resets and other
  5xx are ambiguous and fail as before.
- Backoff 30 s, 2 m, 10 m, 30 m, 2 h, then `dead`: refunded like any failed send.
- Not queued (the caller needs the answer now): codes and sign-in messages, sends from a store's numbers for staff,
  batch and bulk items, `metadata.retry = false`.
- A queued send answers `status: 'queued'`; the wallet was debited once and stays debited until the outcome.
- The worker claims with `SKIP LOCKED` within the pod's tenant scope. The channel switches are checked and sender
  credentials looked up again at send time; the stored job holds no credentials and is cleared once the send settles
  (`dead` rows keep it for 30 days).
- Code: `messaging-service/src/queue/` (`classify`, `deliver`, `dispatch`, `worker`).

## Replica safety

Every claim is a single atomic statement (`ON CONFLICT` or `SKIP LOCKED`) with a lease; no in-memory lock decides
who runs. In-process timers only trigger claims, so any number of them is safe. Leases expire, so a dead pod's work
is picked up by another.

Shutdown: `startOutboxRelay(track?)` and `startSendRetryWorker(track?)` return a stop function that claims nothing
more and resolves when the running work finishes. Pass the health work's `trackWork` as `track` so the drain waits
for it, and register the stop with `onStop`. A claimed send not yet started is queued again by the reaper.

## Left over

- Checkout routes (`razorpay/verify`, `orders/create`, `orders/create-direct`) and `applyQrPayment` still run effects
  inline. They can use `orderEffectEvents` + `enqueueOutbox` the same way.
- `commitDraftFromCapture`'s claim needs a leased claim (a column on `pending_payment_intents`).
- `messaging-service/src/server.ts`: `onStop(startSendRetryWorker(trackWork))` in `startBackground()` (without it
  the worker starts at the first queued send). Batch and bulk count anything but `sent` as failed, so they are not
  queued until that changes. Its Twilio status webhook has no inbox.
- A bulk item that was `unknown` after a restart is reported by `@jeffi/bulk` as failed, though it may have gone.
- The public API's batch route passes no dedupe key, so a batch re-run after a crash can send again.
- `infra/shared/store-core/src/instrumentation.ts`: `onStop(startOutboxRelay(trackWork))` so leftovers drain right after
  a restart (without it, the relay starts with the first webhook or order the pod handles). A pod serving several stores only
  picks up one store's leftovers after that store's next payment webhook or order.
- Failed Meta/Twilio webhooks were already acknowledged, so nothing redelivers them; their rows keep the payload for
  a replay tool that does not exist yet.
- A dead-letter panel for outbox and message dispatch.
