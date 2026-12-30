# AI gateway: chosen provider and model, WebSocket sessions, Gemini Live calls

Three linked pieces (founder request, 2026-12-21):

1. Any gateway request may name the `provider` and `model` it must run on.
2. The gateway takes WebSocket sessions: streamed chat, and realtime sessions that proxy Google's Live API.
3. The AI caller (voice-service) can talk through Gemini Live over the gateway's WebSocket instead of the Sarvam → Claude →
   Sarvam pipeline. The workflow's Phone Call node picks the engine and the model.

Google's Live API facts below were read from Google's docs on 2026-12-21 (the ai.google.dev pages now redirect to
aistudio.google.com/docs/live-api, /api-reference/live, /docs/models/gemini-live-1, /docs/pricing).

## 1. Chosen provider and model

Every request kind accepts two optional fields: `provider` and `model`. That covers chat, stream, enrich, vision, embed,
images, video, transcribe, speak and translate. Without them nothing changes: the request follows the order, falls
through providers and uses `models` as before.

With `provider` (and optionally `model`), the gateway runs that provider alone. A failure is returned as it is: nothing
falls through to another provider. `model` on its own goes on the first provider in the order that lists it (a provider
whose list is open, like Ollama while it is unreachable, only when none lists it); the order stays, so the request can
still fall through. That is the same as `models: { <that provider>: model }`. On `/v1/vision`, `model` alone keeps its
old meaning (the Razer box's vision model).

Images and video already took `provider`: it used to be tried first and then fall through. It now runs that provider
alone, like every other kind. Store media calls (`infra/shared/store-core/src/lib/ai/media.ts`, `opts.provider`) that relied
on the fallthrough now get that provider's error.

The checks run in this order, before any provider is called:

| Check | Answer |
|---|---|
| `provider` is not a provider slug | `400 bad_request` |
| unknown, switched off in the registry, not configured (no key or deployment), not serving the capability, or not in the request's `providers` (the store's order, i.e. switched off for that store) | `409 provider_inactive`; `error` names the provider and why |
| `model` not on that provider's list for the capability (`GET /v1/providers`) | `400 model_unknown`; `error` lists the allowed ids |
| `metered: true` (the caller bills the call to a store wallet) and no active `ai_price_list` row for the provider and model (an exact row or the provider's `*` row; `razer` also matches `ollama` rows) | `409 model_unpriced` |

The answer body is `{ error, code }`. The SDK throws `AiGatewayError` with `status` and `code`; the store client's
`aiRefusalCode(err)` reads the code. The store client (`infra/shared/store-core/src/lib/shared/ai-client.ts`) sends
`metered: true` whenever it holds the call on the wallet and a provider or model was chosen.

`GET /v1/providers/active?capability=<cap>&providers=a,b&metered=1` lists what a UI or a workflow can offer: providers
that are switched on, configured and healthy, limited to `providers` when given, each with its models. Each model is
marked `priced` when the price list is loaded. With `metered=1`, unpriced models are left out. Capabilities: `text`,
`vision`, `embed`, `image`, `video`, `stt`, `tts`, `translate`, `live`. Without `capability`, every capability is listed.

```json
{ "capabilities": { "live": [ { "provider": "google", "label": "Google", "models": [
  { "id": "gemini-live-1", "label": "Gemini Live 1", "default": true, "priced": true } ] } ] } }
```

SDK: `providersActive(capability?, opts?)`. Store client: `aiActiveProviders(capability?, { cacheNamespace?, metered? })`.
The store client passes the store's own provider order.

## 2. WebSocket sessions

`GET /v1/ws/chat` and `GET /v1/ws/live`, with `Upgrade: websocket` and the same `Authorization: Bearer <AI_GATEWAY_TOKEN>`
as HTTP. The tenant context that HTTP carries in the body goes in the query string:

| Query | Meaning |
|---|---|
| `provider`, `model` | the choice and checks from section 1, run before the upgrade |
| `providers` | the store's order, comma-separated |
| `metered=1` | billed to a store wallet: the chosen model must be priced |
| `namespace` | tenant id or `platform` (cache partition, logs) |
| `budgetInr` | the most this session may cost the platform (INR). Reaching it closes the session with `4402` |

If the handshake is refused, the gateway answers with plain HTTP and a JSON body `{ error, code }` instead of upgrading:

- `401 unauthorized`
- `404 not_found`
- `400 bad_request` or `model_unknown`
- `409 provider_inactive` or `model_unpriced`
- `503 session_limit`, `draining` or `not_configured`

### Live (`/v1/ws/live`)

Without `provider`, the first configured provider that serves `live` (`AI_LIVE_PROVIDERS`, default `google`) is used
with its default model. The client sends `start` within 10 s:

```json
{ "type": "start", "instructions": "<system prompt>", "tools": [{ "name": "…", "description": "…", "parameters": { } }],
  "voice": "Kore", "language": "hi", "inputRate": 16000, "transcribe": true, "maxSeconds": 900,
  "vad": { "silenceMs": 500, "prefixMs": 100, "startSensitivity": "high", "endSensitivity": "low" }, "thinking": "minimal" }
```

`voice`, `language`, `vad` and `thinking` are optional. Live models take bare language codes (`hi`, `ta`, `te`, `kn`,
`ml`, `mr`, `gu`, `bn`) and `en-IN`; the gateway sends `hi-IN` as `hi`. An unsupported voice or language makes Google
close the session, and the client then gets `4409`.

The gateway opens Google's session and answers
`{ "type": "ready", "sessionId", "provider", "model", "inputRate", "outputRate": 24000, "maxSeconds", "idleSeconds" }`.

Client → gateway:

- **binary frame:** mono 16-bit little-endian PCM at `inputRate`. 8 kHz telephony audio may be sent as it is (Google
  resamples). Send chunks of about 20–100 ms.
- `{ "type": "text", "text" }` text input (a nudge such as "the caller has been silent"; never shown to the caller as
  text).
- `{ "type": "tool_result", "id", "name", "result": { }, "scheduling"?: "INTERRUPT" | "WHEN_IDLE" | "SILENT" }`
- `{ "type": "audio_end" }`: the microphone paused (Google flushes its buffered audio).
- `{ "type": "close" }`: ends the session; the final `usage` and `closed` come back, then close `1000`.

Gateway → client:

- **binary frame:** the model's speech, mono 16-bit little-endian PCM at 24 kHz.
- `{ "type": "transcript", "role": "user" | "assistant", "text" }`: incremental pieces. The turn is the text received
  between two `turn_complete`s.
- `{ "type": "tool_call", "calls": [{ "id", "name", "args" }] }` and `{ "type": "tool_cancel", "ids": [] }`
- `{ "type": "interrupted" }`: the caller spoke over the model. Drop every queued output sample now (barge-in).
- `{ "type": "turn_complete" }`
- `{ "type": "usage", "usage": <Usage> }`: the session's running total, after every `usageMetadata` from Google.
- `{ "type": "resumed" }`: Google asked the gateway to move (`goAway`, or a connection lifetime reached). The gateway
  reconnected with the session-resumption handle. The client keeps its one socket throughout.
- `{ "type": "error", "code", "message" }`, then the close below.
- `{ "type": "closed", "code", "reason", "usage": <Usage> }`, the last message.

### Chat (`/v1/ws/chat`)

There is no `start`. Requests go over the open connection:

- `{ "type": "chat", "id", "request": <AiChatRequest> }`: the connection's `provider`/`model` apply unless the
  request names its own. The gateway answers `{ "type": "text", "id", "text" }`, `{ "type": "tool_call", "id",
  "name" }`, and then `{ "type": "done", "id", "response": <AiChatResponse> }` or `{ "type": "error", "id", "error",
  "status", "code"? }`.
- `{ "type": "cancel", "id" }` stops that request.
- `{ "type": "close" }`

At most `AI_WS_CHAT_CONCURRENCY` (4) requests run at once. A further request gets `error` `429 busy`. The session's
`usage` (`promptTokens`, `completionTokens`, `costInr`, `requests`) comes with `closed`.

### Close codes

| Code | Reason |
|---|---|
| 1000 | normal close (client `close`, or the session finished) |
| 1001 | the gateway is shutting down and the drain time ran out |
| 1009 | a message over `AI_WS_MAX_MESSAGE_BYTES` (1 MiB) |
| 1011 | internal error |
| 4400 | `bad_request`: invalid JSON, unknown type, a binary frame on chat, a bad `start` |
| 4402 | `budget_exhausted` |
| 4408 | `start_timeout` or `idle_timeout` (no frame for `AI_WS_IDLE_S`, 60 s) |
| 4409 | `provider_inactive`: Google refused the model, voice or language (its 1007/1008) |
| 4429 | `upstream_rate_limited`: Google quota or concurrency (its 1011 with 429) |
| 4502 | `upstream_error`: Google unreachable, setup failed, or the session dropped and could not be resumed |
| 4503 | `slow_consumer`: the client stopped reading and more than `AI_WS_MAX_BUFFER_BYTES` (8 MiB) is queued for it |
| 4504 | `session_time_limit`: `maxSeconds` reached (`AI_LIVE_MAX_SECONDS`, 1200) |

### Robustness

- **Auth.** The bearer token is checked at the handshake, as for HTTP. The token never goes in the URL.
- **Limits.**
  - At most `AI_WS_MAX_SESSIONS` (100) sessions per pod (`503 session_limit`).
  - `start` within 10 s.
  - The idle timeout, and the hard `maxSeconds`.
  - Messages up to 1 MiB.
  - A ping every 20 s; a client that misses two pongs is dropped.
- **Backpressure.** Both directions are paced. When the side being written to has more than `AI_WS_HIGH_WATER_BYTES`
  (1 MiB) queued, the gateway stops reading the other side until it drains. Past `AI_WS_MAX_BUFFER_BYTES` a stuck
  client is closed with `4503`.
- **Draining.** On SIGTERM, new upgrades get `503 draining`. Open sessions run on for the shutdown grace and are then
  closed with `1001`.
- **Logs.** A session logs only its id, kind, provider, model, namespace, duration, frame and byte counts, audio
  seconds, token totals, cost and close code. It never logs text, transcripts, audio or tool arguments.
- **Upstream.** Google's Live endpoint is
  `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent`,
  with the gateway's own `GOOGLE_AI_API_KEY`. The key goes in Google's query string, gateway to Google only. The
  gateway sets:
  - `sessionResumption` (the latest handle is kept);
  - `contextWindowCompression.slidingWindow`, which lifts Google's 15-minute audio-session limit;
  - input and output transcription.

  Google drops connections after about 60 minutes on `gemini-live-1` and `gemini-4-live`, and after about 10 minutes
  on older models; it sends `goAway` first. Within the client's session the gateway reconnects with the handle up to
  3 times. Google also closes after 120 s with no input, and the gateway keeps the session alive with
  `audioStreamEnd` when the client is quiet.

## Metering live sessions

Google bills tokens by modality. Its docs don't say whether `usageMetadata` is per turn or a running total. The gateway
treats each message as that response's usage and adds them up, so check the first bills against `ai_usage`. Per
message:

- **Uncached input.** Prompt tokens minus cached tokens, by modality (`promptTokensDetails` minus
  `cacheTokensDetails`). Text is priced per 1,000 tokens (`token_1k_in`). Audio is priced per minute at
  25 tokens = 1 second (`audio_minute`, the model's row).
- **Cached input.** At the model's cached rate. `gemini-live-1` caches implicitly at a 95% discount. The gateway folds
  cached tokens into the input quantities at that weight, the way Claude's cache reads are folded today.
- **Output.** Text (`token_1k_out`, thinking tokens included). Audio per minute (`audio_minute` on the row
  `<model>:output`).
- **No breakdown.** When a message carries no modality breakdown, the gateway prices the audio it counted itself
  (seconds in and out). Any remaining tokens are priced as text.

The running `Usage`:

```json
{ "provider": "google", "model": "gemini-live-1",
  "tokens": { "textIn": 0, "audioIn": 0, "cachedIn": 0, "textOut": 0, "audioOut": 0, "thoughts": 0 },
  "audioSeconds": { "in": 0, "out": 0 },
  "units": [ { "capability": "text", "type": "token_1k_in", "qty": 0 },
             { "capability": "text", "type": "token_1k_out", "qty": 0 },
             { "capability": "audio", "type": "audio_minute", "qty": 0 },
             { "capability": "audio", "type": "audio_minute", "qty": 0, "model": "gemini-live-1:output" } ],
  "costInr": 0 }
```

How the figures are used:

- **`costInr`.** The platform's cost from the gateway's price table (`pricing.ts`, USD list prices at the live USD→INR
  rate).
- **`units`.** Priced by the caller from `ai_price_list`, the same as every other AI call. A store's wallet is charged
  through the store client's hold and settle. An outreach call reaches `outreach_calls.usage` and `ai_usage` through
  voice-service's usage report (`live` part, `controller-service/src/lib/outreach/call-usage.ts`).

The price list needs these rows, seeded in `seed-plans.sql`; the founder edits them at `/admin/ecom/ai-pricing`:

| Row | Unit |
|---|---|
| `text/google/<model>` | `token_1k_in`, `token_1k_out` |
| `audio/google/<model>` | `audio_minute` (input) |
| `audio/google/<model>:output` | `audio_minute` (output) |

Google list prices, paid tier:

| Model | Text in / out (per 1M tokens) | Audio in / out (per 1M tokens) | Audio per minute in / out |
|---|---|---|---|
| `gemini-live-1`, `gemini-4-live` | $0.75 / $4.50 | $3.00 / $12.00 | $0.005 / $0.018 |
| `gemini-2.5-flash-native-audio-preview-12-2025` (legacy, shuts down 2027-03-31) | $0.50 / $2.00 | $3 / $12 | |

## 3. Gemini Live in the AI caller

Models: Google recommends `gemini-live-1` (GA) for voice agents. The Flash Live models are now marked legacy:
`gemini-3.1-flash-live-preview`, and `gemini-2.5-flash-native-audio-preview-12-2025`, which shuts down on 2027-03-31.

Default model: `gemini-live-1`. The gateway offers `AI_GOOGLE_LIVE_MODELS`, default `gemini-live-1, gemini-4-live,
gemini-3.1-flash-live-preview, gemini-2.5-flash-native-audio-preview-12-2025`.

**Audio.** Google takes 16-bit little-endian PCM at any rate (natively 16 kHz) and answers at 24 kHz. voice-service
sends 16 kHz and resamples 24 kHz down to the call's 8 kHz output.

**Languages.** Hindi, Tamil, Telugu, Kannada, Malayalam, Marathi, Gujarati, Bengali and en-IN are all supported.

**Voices.**
- Older models: 30 preset voices (Zephyr, Puck, Charon, Kore, Fenrir, Leda, Orus, Aoede, …).
- `gemini-live-1` and `gemini-4-live`: 2,000+ voices, listed by `GET /v1beta/voices?type=prebuilt`.

**Session contract.** The controller puts the engine on the call session:

```ts
voiceEngine?: { kind: 'gemini_live'; provider?: string; model?: string; voice?: string }
```

When `voiceEngine` is absent, the call uses `{ kind: 'pipeline' }`, today's Sarvam (or Azure) STT → Claude → TTS. When
it is set without a provider or model, voice-service uses `google` and `VOICE_LIVE_MODEL`
(default `gemini-live-1`). The Phone Call
node (operation `place`) has three fields:
- `voiceEngine`: `pipeline` (default) or `gemini_live`;
- `liveModel`: a select loaded from the gateway's active `live` providers, stored as `<provider>:<model>`;
- `liveVoice`: optional.

voice-service reaches the gateway at `AI_GATEWAY_URL` (http → ws) with `AI_GATEWAY_TOKEN`, never Google directly.
Behaviour kept under both engines:

- **Persona.** The controller's prompt goes in as Live's system instruction: a human name, never claims to be human,
  truthful when sincerely asked.
- **Greeting first.** The greeting plays first and cannot be interrupted: caller audio is held back until it ends.
  Recording starts only after it.
- **Tools.** The same tools go through the controller's `invokeTool` endpoint. A tool's `say` is returned for the model
  to say word for word.
- **Guards and limits.** The tool-call cap per turn, silence check-ins, `maxDurationS`, voicemail detection, and the
  apology on failure.
- **Transcripts and call flags.** Transcripts come from Live's input and output transcription. Call flags and
  structured output come from the tools and the transcript, exactly as now.
- **Barge-in.** On `interrupted`, the output queued for the caller is dropped.

### Expected latency

Mouth-to-ear, measured from the end of the caller's speech to the first audio heard:

| Engine | Path | Expected |
|---|---|---|
| Pipeline | 0.48 s silence + Smart Turn, Sarvam final transcript (~150–300 ms), Haiku first token (~350–500 ms), Bulbul first audio (~200–300 ms), plus telephony | about 1.3–1.8 s |
| Live | Google's end-of-speech (`silenceMs`, 500 ms) + first audio from the model (~300–600 ms) + India→Google round trip (~100–200 ms) + the in-cluster gateway hop (<5 ms) | about 0.9–1.3 s |

Neither figure has been measured; check them on a test call.

## Local smoke test (no phone call, no paid call)

- **Unit tests.** Gateway, SDK and voice-service tests all run against fakes: a fake Google Live server and a fake
  gateway.
  ```bash
  npm --prefix ai-gateway-service test
  ```
  ```bash
  python -m pytest voice-service
  ```
- **Gateway against itself.** Run the gateway with `AI_LIVE_UPSTREAM_URL` pointed at a fake Live server: any
  WebSocket server that answers `setupComplete` and echoes audio, e.g. `ai-gateway-service/gateway/test/fake-live.ts` (port
  9300, or `PORT`).
  ```bash
  npx tsx ai-gateway-service/gateway/test/fake-live.ts
  ```
  ```bash
  AI_LIVE_UPSTREAM_URL=ws://127.0.0.1:9300/ws GOOGLE_AI_API_KEY=test AI_GATEWAY_TOKEN=dev npm --prefix ai-gateway-service/gateway run dev
  ```
  Then connect with any WebSocket client, sending the header `Authorization: Bearer dev`, to
  `ws://localhost:8080/v1/ws/live?provider=google&model=gemini-live-1` and send `start`.
- **Handshake errors.** `?provider=nope` gives 409 `provider_inactive`, `&model=x` gives 400 `model_unknown`, and
  `&metered=1` with no price row gives 409 `model_unpriced`.
- **voice-service end to end.** Set `AI_GATEWAY_URL` to that gateway and start a call with a session whose
  `voiceEngine` is `gemini_live`, through `scripts/local_dev.py`, on a test number only. That is a real call, so the
  founder runs it.
