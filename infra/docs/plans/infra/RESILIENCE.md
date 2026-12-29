# Resilience for outbound calls

`@jeffi/resilience` (`infra/shared/resilience`, no dependencies) puts a time limit, retries, a circuit breaker and
a concurrency limit around calls that can hang or fail. The policy table is `src/policies.ts`.

## Using it

```ts
import { execute, resilientFetch } from '@jeffi/resilience'

const res = await resilientFetch('delhivery', url, init)                       // fetch
const out = await execute('s3', signal => s3.send(cmd, { abortSignal: signal })) // an SDK call
```

A target is `name` or `name:part`. A part starts from the policy of `name` (plus its own row, if any) and has
its own breaker and bulkhead, so failing reads do not stop bookings.

Call options: `timeoutMs` (0 when the site already has an `AbortSignal`), `retries`, `idempotent`, `fallback`,
`timeoutScope: 'headers'` for streams, `signalIsTimeout` when the site's own `AbortController` is its timer.

## Behaviour

- **Retries:** reads (GET, HEAD, OPTIONS), or a call with an `Idempotency-Key` header or `idempotent: true`.
  Only on a network error or 408, 429, 502, 503, 504. Exponential backoff with full jitter. `Retry-After` is
  waited out up to `retryMaxMs` (2 s); a longer one returns the answer as it is. Never a charge, refund,
  booking or send without a key. A Meta OAuth code exchange is a GET marked non-idempotent.
- **Breaker:** per process and target. Opens when a 30 s window has at least 10 calls, at least 5 failures and
  at least half failing; stays open 15 s; then one probe. A failure is a network error, a timeout or a 5xx
  (not 501). 4xx and 429 never count. A caller giving up counts neither way.
- **Bulkhead:** 64 in flight, 256 waiting, 10 s longest wait.
- **What callers see when refused:** nothing is sent. The error is a `TypeError` like fetch's own network
  failure, with `code` and `cause.code` `ECIRCUITOPEN` or `EBULKHEAD`. Razorpay answers
  `{ statusCode: 503, error: { code: 'SERVER_ERROR' } }`; the voice client its usual 503.

## Policies

"own" means the call site's earlier time limit was kept. Retries apply to repeatable requests only.

| Target | Timeout | Retries | Notes |
|---|---|---|---|
| `messaging`, `messaging:sync` | 60 s (stream and proxy: until headers) | 1 | |
| `documents` | 120 s (proxy: until headers) | 1 | |
| `voice` | own | 0 | 32 in flight |
| `ai-gateway:<part>` | own | 0 (the client decides) | 60 s window, 20 s open, 60 s queue wait; 503 is not a failure |
| `razorpay`, `razorpay:test` | 60 s | 0 | SDK calls, `payments/razorpay-guard.ts` |
| `razorpay:offers` | own | 1 | |
| `phonepe` | 60 s | 1 | token request marked safe to repeat |
| `delhivery`, `:track`, `:label` | 20 s | 1 (TAT lookup 0) | |
| `delhivery:book`, `delhivery:warehouse` | 60 s | 0 (all writes) | |
| `delhivery:rate` | 20 s or own | 0 | has a local fallback |
| `gst:einvoice`, `gst:ewaybill` | 60 s | 0 (all writes) | |
| `google:auth` | 10 s | 0 | sign-in token checks |
| `google:oauth`, `google:merchant` | 20 s | 1 (Merchant API 0: own loop) | |
| `google:sheets` | 60 s | 1 | |
| `google:ads`, `google:data-manager` | 60 s | 0 (own loop) | |
| `google:workspace` | own | 1 | |
| `meta-graph`, `meta-graph:manage` | 20 s or own | 1 | `meta-graph` is message and media sends |
| `meta-graph:social`, `meta-graph:catalog` | 60 s or own | 1 | |
| `ses` | SMTP: connect 15 s, greeting 15 s, socket 60 s | 0 | nodemailer queues; no bulkhead |
| `aws-sms`, `aws-whatsapp`, `aws-whatsapp:manage` | 25 s | 0 | the AWS SDK's own retries are unchanged |
| `twilio`, `twilio:status` | 35 s | 0 | |
| `twilio-content` | 20 s | 1 | |
| `fcm`, `fcm:auth` | own, 10 s | 0 | no bulkhead |
| `media-fetch` | 60 s or own | 1 | arbitrary hosts, so no breaker |
| `s3` (document-service) | 30 s | 0 | SDK retries |

## Turning it down or off

| Env | Effect |
|---|---|
| `RESILIENCE_DISABLED=1` | every call is the plain call again |
| `RESILIENCE_<TARGET>_DISABLED=1` | the same for one target |
| `RESILIENCE_<TARGET>_TIMEOUT_MS`, `_RETRIES` | per attempt limit (0: none), extra attempts |
| `RESILIENCE_<TARGET>_MAX_CONCURRENT` (0: no limit), `_MAX_QUEUE`, `_QUEUE_MS` | bulkhead |
| `RESILIENCE_<TARGET>_FAILURES`, `_RATIO`, `_MIN_REQUESTS`, `_WINDOW_MS`, `_OPEN_MS`, `_BREAKER=off` | breaker |

`<TARGET>` is upper case with `_` for other characters: `META_GRAPH`, `DELHIVERY_BOOK`, `AI_GATEWAY`. The
`name` form covers its parts; the `name_part` form wins. Env beats the table and the call site.

Nothing needs to be set. What differs from before, with no env: calls that had no time limit now have one,
reads are retried once, and a dependency that is mostly failing is refused for 15 s.

## Events

`setResilienceHooks({ onStateChange, onRetry, onTimeout, onReject })`, `setResilienceLogger(fn)` (default: one
JSON `console.warn` line per target and kind a second) and `setDependencyRecorder(fn)`, which receives every
event including `{ kind: 'call', target, ok, durationMs, status? }`. `resilienceSnapshot()` lists breaker state
and load per target. The registry is on `globalThis`, so registering once at startup is enough.

## Covered

- Internal: `ecom/service-client.ts`, messaging and documents proxies and clients, short links, send by
  template, support templates, WhatsApp library and template sync, workflow options, document-service mail.
- AI gateway: `shared/ai-client.ts`, `ai/media.ts`, `ai/stock.ts`. Voice: `outreach/voice-client.ts`.
- messaging-service providers: Meta, AWS End User Messaging (SMS, WhatsApp), SES, Twilio, Twilio Content.
- `infra/shared/push`; document-service S3.
- Payments: Razorpay, Razorpay offers, PhonePe checkout and Autopay. Couriers and tax: Delhivery, e-invoice,
  e-way bill.
- Google: sign-in checks, OAuth and token refresh, Sheets and Drive, Workspace, Ads, Data Manager, Merchant.
- Meta: Graph (WhatsApp setup, social posts, DMs, catalog), ad creative and inbox media fetches.

## Not covered

| Call | Why |
|---|---|
| Social sign-in (`auth/social/providers`), logo and image fetches in documents, brochure, packing slip, policies, WhatsApp replies | already limited to 4–10 s and fail soft |
| Credential tests (`integrations/stock-keys.ts`, PhonePe, Twilio, voice config), AI health probes | diagnostics with their own handling |
| Amazon, Flipkart, Myntra, AJIO, Amazon Ads, YouTube, LinkedIn, X | background syncs with their own limits (`channels/ratelimit.ts`) |
| `admin/delhivery/sync-statuses` direct Delhivery fetches | route file, outside this change |
| public-api-service proxy, `middleware.ts`, cron pings, `public-fetch.ts` in messaging and documents | owned elsewhere or already timed |
| AWS control-plane calls (EC2, signing) | not part of a user request |

## For related work

- **Queueing:** a send refused with `ECIRCUITOPEN` or `EBULKHEAD` never left the process, so it is safe to
  queue again. Both messages contain "circuit" or "breaker", and no timeout does. Without a retry queue it is
  marked failed, only sooner.
- **Keep-alive:** a shared keep-alive agent for cross-cloud calls would belong in `service-client.ts`; it needs
  `undici`, so it is not part of this.
- **Metrics:** plug into `setDependencyRecorder`; breaker state is `resilienceSnapshot()`.
- Breakers are not shared between pods, and one is shared by every store a process serves.

## Tests

`infra/shared/resilience/tests`, `store-core/tests/lib/payments/razorpay-guard.test.ts`. The root test setup calls
`resetResilience()` before each test so one test's failures cannot refuse the next one's calls.
