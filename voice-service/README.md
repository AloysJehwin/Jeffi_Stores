# voice-service

Real-time AI calling for Outreach (plan §8): a Pipecat pipeline per call, driven by the controller.

```
 controller ──POST /calls──────────────▶ voice-service ──REST──▶ Exotel (prod) / Twilio (test only)
     ▲  ▲                                   │   ▲                     │ dials the lead
     │  │ GET  .../voice-config (60 s cache)│   │ status callbacks    ▼
     │  │ GET  .../calls/{id}/session ◀─────┤   └───────────── POST /telephony/{provider}/status/{callId}
     │  │ POST .../calls/{id}/tools/{tool} ◀┤
     │  └ POST .../calls/{id}/events ◀──────┤   media WebSocket (8 kHz PCM, both ways)
     │                                      ▼
     │        ┌──────────────── Pipecat pipeline (one per call) ─────────────────────────────┐
     │        │ WS in ─▶ Sarvam STT (saaras:v4, streaming) ─▶ user turn (Silero VAD +        │
     │        │ Smart Turn v3) ─▶ Claude (Haiku 5.5, streaming, tools, cached system prompt) │
     │        │ ─▶ Sarvam TTS (bulbul:v4, streaming) ─▶ WS out ─▶ recorder (consent-gated)   │
     │        └──────────────────────────────────────────────────────────────────────────────┘
     │                                      │ MP3
     └── outreach/recordings/{callId}.mp3 ◀─┘ S3
```

**Speech engines.** STT and TTS are chosen separately per call, Sarvam by default or Azure AI Speech (`speech.sttProvider` /
`speech.ttsProvider` in the voice-config, env `VOICE_STT_PROVIDER` / `VOICE_TTS_PROVIDER`). The chosen engine is tried
first; when it has no credentials or can't be built at call start, the other one is used and the call goes on
(`speech.py`, logged as `speech engines`). A failure after the call has started is the failure path below (apology, one
`error`). Azure voices are per language (`azureSpeech.voices`; defaults `hi-IN-SwaraNeural`, `ta-IN-PallaviNeural`,
`te-IN-ShrutiNeural`, `kn-IN-SapnaNeural`, `ml-IN-SobhanaNeural`, `mr-IN-AarohiNeural`, `bn-IN-TanishaaNeural`,
`gu-IN-DhwaniNeural`, `en-IN-NeerjaNeural`); a session `persona.voiceId` is used only when it is an Azure voice name for
Azure and only when it is not one for Sarvam. One usable engine (a Sarvam key or an Azure key) is enough to take calls.

The persona, script, greeting and tools all come from the controller's session (`GET .../session`); nothing about
what the agent says is hard-coded here, apart from a filler ("one moment") and the failure apology.

**Language.** The controller picks one per call (the contact's, else the workflow's, else English) and sends it as
`session.language`: STT and TTS run in it (`ta` is sent as `ta-IN`) and the prompt asks for it. The filler and apology
come from `infra/shared/i18n/messages/<locale>/voice.json`, shared with the controller, English where a line is missing
(`phrases.py`; the Dockerfile copies the catalogs in).

## Contract with the controller

| Direction | Call | Notes |
|---|---|---|
| controller → voice | `POST /calls {callId, to, from, language}` → `{providerCallId}` | service token. Same `callId` again returns the same call (`duplicate: true`), whichever pod it reaches. `429` at `MAX_CONCURRENT_CALLS` (per pod, once no peer has a free slot), `503` with `missing: [...]` when not configured, `403` for a non-test number on Twilio, `502` when the provider refuses. |
| controller → voice | `POST /calls/{callId}/hangup` | ends a live call now, or stops a ringing one. |
| voice → controller | `GET /api/internal/outreach/voice-config` | provider settings (below). |
| voice → controller | `GET /api/internal/outreach/calls/{callId}/session` | fetched while the phone rings, and the greeting is made from it then (How a call behaves). Optional extras read: `testNumbers`, `fillers`, `apology`, `consentWhatsApp`. |
| voice → controller | `POST .../calls/{callId}/tools/{tool} {args}` → `{ok, say, end?, redialLanguage?}` | |
| voice → controller | `POST .../calls/{callId}/events {type, at, data}` | below. |
| k8s → voice | `GET /healthz`, `GET /readyz` | liveness (always 200, with `ready` and `draining`); readiness: 503 until the call path and the Silero VAD and Smart Turn models are preloaded at startup, so the first call after a deploy doesn't greet late, and again while draining. |

Auth both ways is the repo's service token (`infra/shared/service-auth`, HMAC with `SERVICE_AUTH_SECRET`); outbound
tokens carry `{service: "voice", tenantId: <platform>, internal: true, callId}`.

**Events.** `ringing` (the provider took the call), `answered` (the call doesn't wait for it to arrive, the events after
it do), `transcript` (`{turns: [{role, text, at, interrupted?, fixed?}]}`, sent as each turn finishes; `fixed`: a filler or
the failure apology, no reply to them), `activity` (`{items:
[{kind, at, ...}]}` for the controller's call log: `silence`, `dead_air`, `llm_error`, `llm_timeout`, `stt_error`,
`tts_error`, `pipeline_error`, `tool_failed`, `failure`, `voicemail`, `max_duration`, `redial`), then exactly **one
terminal event**, with `data.terminal: true`.
Every terminal event also carries what is known of `providerStatus`, `providerCode`, `providerReason`, `hangupBy`
(`caller` | `agent` | `system` | `operator`) and `endReason`:

| Terminal | When | `data` |
|---|---|---|
| `no_answer` | not picked up within 35 s, or cancelled | `reason` |
| `busy` | the provider says busy | `reason` |
| `voicemail` | voicemail/IVR detected; no message is left | `durationS`, `transcript`, `recordingKey` |
| `ended` | a normal call | `durationS`, `durationSource`, `transcript`, `recordingKey`, `redialLanguage?` |
| `error` | the provider failed the call, or STT/TTS/LLM broke mid-call, or a restart | `reason` (+ the above when answered) |

The provider's record decides that a call ended: an answered call's terminal event waits for the provider's terminal
callback (its duration wins) *and* for the pipeline (transcript, recording). If one of the two never arrives, the
event goes out 30 s later with what is known (`durationSource: "local"`, `providerStatus: "missing"`).
`redialLanguage` on `ended` asks the controller to ring back in that language (the `switchLanguage` tool).

A terminal event also carries `usage`, what the call spent on AI (`llm` tokens, `stt` seconds, `tts` characters, or
`live`); a call nobody answered has it once a provider was asked for its greeting. An answered call's `metrics`
(`talk_metrics.py`) time the conversation in ms: `agentTalkMs`, `callerTalkMs`, `longestMonologueMs`, `replyCount`,
`replyP50Ms`, `replyP90Ms`, `overTalks`, and for its start `greetingDelayMs` (from the pick-up to the greeting's first
audio) and `helloReplyMs` (from the end of their hello to the same, null when they said nothing before it).

## How a call behaves

- **Greeting first.** The session `greeting` is made while the phone rings (`greeting.py`): its audio, in the voice, model
  and settings the call will speak with, and the call's own VAD and Smart Turn models. On pick-up it waits for no model, no
  speech provider and no controller: Sarvam's connections open in the background (`speech_services.py`).
  - *When it starts.* 0.4 s after the media stream opens if the person is silent; 0.3 s after their hello is over (0.2 s
    of quiet) if they are speaking by then; at once if it was over long before; never later than 2 s
    (`conversation.GreetingCue`; the `VOICE_GREETING_*` knobs below). It listens to each window the VAD judges, not to the
    VAD's events, which can't come in the first 0.7 s of a line.
  - *Not ready.* Audio that isn't there at that moment gets 0.3 s more, then the greeting is spoken live, as soon as
    Sarvam's connection is open; the same when making it failed. It is always exactly one of the two.
  - *Their hello.* A greeting that asks them something is itself the reply to a hello, before it or over it, and to the other
    ways people pick up ("yes", "tell me", "who is this", in all nine languages) before it: the model makes none of its own,
    which would play right behind it. Any other words reach the model, and its answer waits behind the greeting. Someone who
    says "don't call me again" and hangs up before that is taken at their word all the same (*Last words* below).
  - *No sound.* When no audio has come for it 3.5 s after its turn, or 6 s when the voice's connection isn't open yet
    (Azure's opens with the line itself), the call ends (`tts_error`): whatever played next would open the recording without
    the notice.
  - *Broken off.* Spoken live, it counts as heard only when the voice itself finished it. When that fails or goes quiet in the
    middle, Claude says in a few words who is calling and carries on, and the call isn't recorded.
  - It is not interruptible, because it carries the recording notice, and nothing is said before it is heard: a reply to
    something they said before it waits.
- **Recording consent.** Nothing is recorded until the greeting has played to the end (`recording.py`,
  `RecordingGate`), so nothing at all on a call that fails before that or whose greeting broke off; then both sides are
  recorded, mixed to mono, encoded to MP3 and stored at `[S3_KEY_PREFIX/]outreach/recordings/{callId}.mp3`.
- **Incoming calls.** A media stream for no call placed here is someone calling one of our numbers, and the controller
  says whether a workflow answers. If none does, they hear its line in their own language and the call ends. The stream
  waits (up to 3 s) only while a call is being placed, whose answer may not be back yet. No phone rings here, so only the
  turn-taking models are loaded ahead and the greeting is spoken live.
- **Barge-in.** The user turn starts on Silero VAD speech after `VOICE_VAD_START_S` (0.2 s) and interrupts the bot.
- **Turn-taking.** End of turn is semantic (Smart Turn v3, `turn_taking.py`): after `VOICE_TURN_SILENCE_S` (0.2 s) of
  silence the model judges whether the sentence is finished, and again at 0.35, 0.5 and 0.7 s if it said no. A question
  and a short whole answer ("yes", "no, not interested", "okay, bye") end the turn as soon as they are transcribed, whatever
  the model says; "my shop is called… um" is held for up to `VOICE_TURN_MAX_WAIT_S` (0.6 s) more. When they go on after all, they have heard a
  short word at most: the answer comes a second later, and is dropped.
- **Answering fast.** `answer` in the call's activity says for each answer how long they waited and where it went: hearing
  that they had finished, thinking of the first sentence, speaking it.
  - *A short word at once.* The moment they have finished they hear "சரிங்க…" or, after a question, "அது வந்து…" in the call's
    voice (`reactions.py`), made while the phone rang, and the answer behind it: a first sound after 0.4 to 0.7 s, the answer
    after 1.2 to 1.5 s (a whole call over the real services, 2026-12-27). `soundMs` in the activity is that first sound.
  - *Read ahead.* While the phone rings, Claude reads the prompt and the tools into its cache (`model.read_ahead`), and the
    call talks over the same connection.
  - *Sentence by sentence.* Sarvam makes each sentence as soon as Claude has written it (`speech_services.py`). Before, a
    short first sentence waited in its buffer until the reply was complete.
  - *Quiet tools.* The result of a tool with `quiet` in its schema decides nothing for the talk: Claude hears "noted" at once
    and isn't asked again when it spoke in the same reply. What came of it arrives as a silent note when the tool has `news`
    or fails (`tools.py`).
  - *No empty `required`.* Pipecat adds one to a tool without required arguments, and Claude's first word then came 0.5 s
    later, every time. `model.py` takes it out.
- **Last words.** When they hang up on something not transcribed yet, the call closes up to 1.8 s later: a moment of silence
  ends the sentence for the speech-to-text, so it is in the transcript. A reply that hadn't begun to sound isn't in it. The
  controller reads what the agent never answered (a `fixed` line is no answer) for a "don't call me again" and opts them out
  (its `last-words.ts`).
- **Going on after a goodbye.** The call never ends over what they are saying (10 s at most). When they say something over the
  agent's goodbye, or right after it, the end is off and they get their answer; the result of the tool that ended the call has
  told the model to end it again when they are done. For the controller the call then still has the job its outcome closed,
  and an outcome set again replaces the first. This happens three times in a call at most. An "ok, thank you, bye"
  (`BYES` in `greeting.py`) only answers the goodbye, so the call ends unless they go on within 0.8 s; after a goodbye for
  silence any word counts. A call that fails, has reached its time limit or is to be rung back ends whatever they say.
- **Fillers.** A tool call that takes longer than 1.8 s plays a filler ("one moment" in the call's language). One set on
  the tool, or for the session (`fillers`), is said only on a call in the language it is written in, which its letters
  show. If the reply to a turn hasn't started 3 s after the person stopped, a filler plays too. Fillers and the failure
  apology go straight to TTS, so an LLM that is stuck can't hold them up, and a filler never counts as the reply. A turn
  in which nothing was transcribed (a cough, noise) owes no reply.
- **Tools.** The controller's `say` is spoken verbatim and the LLM isn't asked again. `end` hangs up after the speech, also
  after a goodbye the model has just written. `redialLanguage` ends the call and is reported in `ended`. **No false
  success:** when the controller errors or times out, Claude sees `ok: false` with an instruction not to claim it worked.
- **Silence.** After `silenceS` (session, 14 s) of silence Claude checks in ("are you still there?"); after a second
  silence it says a short goodbye and hangs up. It mentions WhatsApp only to someone who agreed to messages there.
- **Voicemail / IVR.** In the first 8 s after answer: a beep (a sustained pure tone), a monologue longer than 6.5 s,
  or voicemail/operator/IVR phrases (English and Indian languages) end the call at once with `voicemail`, leaving no
  message (`voicemail.py`). Whichever signal decides, the call ends once, even if it was already saying goodbye.
- **Failure.** The agent apologises in the call's language and ends with one `error` (its `reason` says what broke) when:
  - STT breaks: a processor stops being usable, 3 STT errors with no transcript between them, or a turn of 1.5 s or
    more of speech (or any speech after an STT error) that never gets a transcript (`stt_error` / `stt_timeout`);
  - the LLM breaks: any LLM error (the SDK has already retried), a completion timeout, or no first token within 8 s
    (`llm_error` / `llm_timeout`);
  - no reply has started 9 s after the person's turn (`no_reply`). An answer without a word (it happens after a tool's
    result) is asked for again at once, twice at most, and shows in the trace as `empty_reply`.

  The apology is the session's `apology` if given, else "sorry, the line's breaking up, we'll call you back later";
  it promises a WhatsApp message only when the session says `consentWhatsApp: true`. If TTS is what broke, it hangs
  up straight away (`tts_error`); two lines in a row without any audio count as that. A speech connection refused as the
  call starts is tried once more, and only a second refusal counts as an error.
- **Limits.** `maxDurationS` from the session (a polite goodbye), a hard `TimeLimit` at the provider
  (`VOICE_MAX_CALL_S`, 900 s), a 35 s ring timeout, and `MAX_CONCURRENT_CALLS`.
- **Restarts.** In-flight call ids are kept in `VOICE_STATE_DIR` (an emptyDir in k8s). On SIGTERM `/readyz` turns 503
  and `POST /calls` answers 503, live calls get `VOICE_DRAIN_S` seconds (default `SHUTDOWN_GRACE_MS`, 20 s) to end, and
  what is left is ended and reported as `error` (`reason: "restart"`), with what was said until then. A second signal
  stops at once. After a crash, the next process reports the ones it finds.
- **Logs.** JSON lines, phone numbers masked (`+91******3210`). Transcripts appear only at `LOG_LEVEL=DEBUG`. The
  voice-config response is never logged. Each answered call logs one `greeting timing`, in ms from the media stream
  opening: `pickedUpMs`, `pipelineStartedMs`, `helloEndedMs`, `dueMs`, `greetingStartedMs`, then `audio` (`ready` or
  `live`) and `madeMs`, how long the audio took to make.

## Engines

A call runs one of two engines, picked at call start from the session's `voiceEngine` (`live_engine.py`, `run_call`):

- **Pipeline** (absent, or `kind: "pipeline"`): STT → user turn → Claude → TTS, as above.
- **Gemini Live** (`kind: "gemini_live"`, optional `provider` (default `google`), `model` (`VOICE_LIVE_MODEL`), `voice`
  (`VOICE_LIVE_VOICE`)): one speech-to-speech model reached only through the AI gateway's `/v1/ws/live` socket
  (`gateway_live.py`, infra/docs/plans/AI_GATEWAY_REALTIME.md §2), never the provider directly. Caller audio goes up at
  16 kHz, the model's 24 kHz comes down resampled to 8 kHz; Live's server VAD (`VOICE_LIVE_*`) drives turn-taking.
  `gemini-4-live` begins its real answer 0.7 to 0.8 s after they stop (a made-up Tamil call, 2026-12-27). A quiet tool runs
  beside the talk (`NON_BLOCKING`): the model reads the result in silence, or is asked for its words when the reply had none.

The Live session, too, is opened while the phone rings and asked for the greeting then. What the model says is held until
it is the greeting's turn, by the same rules. If nobody answers, the session is closed and what it spent is reported. If
the gateway refuses it, or loses it while the phone still rings, or the model says nothing within 3 s of being asked, the
pipeline takes the call, with a greeting made ahead in the same way (what that session spent stays in the call's `usage`);
with no usable pipeline, Live is tried once more at the pick-up. A call picked up sooner waits until the model has begun
to speak or those 3 s are over.

What Live keeps from the pipeline: the greeting first and in full (the model is asked to say the session `greeting`
word for word; caller audio is held until it has played, then the recording gate opens, or until the model has been quiet
for 3 s in the middle of it, which keeps the gate shut), barge-in (the gateway's
`interrupted` flushes queued audio and marks the agent turn cut off), the persona (`systemPrompt` as the model's
instructions, unchanged), the session language (`hi`, `ta`… bare, English as `en-IN`), tools through the same
dispatcher (a controller `say` goes back in the result for the model to speak verbatim; `end` and `redialLanguage` as
above; the per-turn cap), silence check-in and goodbye, the time limit, dead air (a filler line, then `no_reply`),
voicemail (beep and monologue on the caller's audio; phrases once the greeting is over, since Live hears nothing before),
background results, transcript events and the trace. A slow tool plays no filler under Live. Usage goes in the terminal
event as `usage.live` (`provider`, `model`, `units`, `costInr`, `tokens`, `audioSeconds`, as the gateway metered it),
with no STT or LLM part, and `tts` only for characters another voice was asked for (the apology, a greeting made ahead).

When Live is asked for but `AI_GATEWAY_URL` / `AI_GATEWAY_TOKEN` are unset, or the gateway refuses (`401`, `404`,
`409 provider_inactive`, `503 session_limit`…) or doesn't answer `ready` within 5 s, the call runs the pipeline instead
(logged once as `live engine unavailable`), or, with no usable pipeline, ends with one `error` (`live_<code>`) after
the apology. A Live session the gateway closes with anything but `1000` fails the call (`live_upstream_error`,
`live_provider_inactive`, `live_budget_exhausted`, `live_session_time_limit`…): the apology is said by Sarvam or Azure
when one is set up (loaded with the call for that alone), else the call hangs up.

Expected reply latency (end of the caller's speech to first audio): pipeline ~1.3–1.8 s, Live ~0.9–1.3 s. Neither is
measured on a real call yet.

## Scaling past one pod

A call lives in the process that placed it: its provider transport, pipeline and watchdogs. The controller reaches the
pods through the Service and the provider through `voice.jeffistores.in` (Traefik), each landing on any pod, so with
more than one replica a stream or a callback can reach a pod that doesn't hold the call. Exotel's stream URL is fixed
in the flow and can't name the call: the stream says which call it is only in its `start` message (the provider's call
id).

With `REDIS_URL` and `POD_IP` set (the manifest sets both), `routing.py` keeps a call→pod map in the namespace Redis:

| Key (prefix `voice-route:`) | Value | Written |
|---|---|---|
| `call:{callId}` | owner `<pod ip>:8080`, 2 h TTL | `SET NX` once `POST /calls` has a slot: the cross-pod idempotency check |
| `pcid:{providerCallId}` | owner, 2 h TTL | when the provider accepts the call |
| `pods` (hash) | `{active, max, at}` per pod | every 5 s and on each change; `max` is 0 while warming up or stopping |

A pod asked about a call it doesn't hold looks up the owner and forwards the request to it, pod to pod
(`x-voice-forwarded` counts hops, at most 2; a pod never forwards a call it holds):

- **Media stream** (`/ws/exotel`, `/ws/twilio/...`): the pod reads the handshake (pipecat's parser; Exotel names the
  call only in `start`), finds the owner by provider call id (by callId too for Twilio), opens the same path on the owner,
  replays the handshake and pipes both ways. Whichever side closes first closes the other, so the agent hanging up still
  ends an Exotel call. Like a fast answer on one pod, it waits up to 3 s for the owner to record the provider call id.
- **Status callback, hangup, duplicate `POST /calls`**: forwarded as received (body, `authorization`,
  `x-twilio-signature`). The owner checks the callback token, service token and Twilio signature itself, so forwarding
  grants nothing.
- **A full pod** forwards a new `POST /calls` to the live peer with the most free slots instead of answering 429 (429
  when none has one), so N pods act as one pool of N × `MAX_CONCURRENT_CALLS`.

The pipeline runs on the owner; the forwarding pod only copies 8 kHz audio frames. `MAX_CONCURRENT_CALLS` stays per pod.
Tests: `tests/test_routing.py` runs two servers on one fake Redis.

**One replica is unchanged.** A pod looks for a call locally first, so it never forwards one it holds. Without
`REDIS_URL` or `POD_IP`, no Redis is used at all.

**Redis down.** Lookups answer "not known" (calls on the pod they reached still work). Placing needs the `SET NX`: a
pod that has never seen a live peer places anyway (one replica), and one that has answers 503 rather than ring a lead
whose stream could land where it can't be found. The controller treats 503 as refused and retries on a later run.

**Scaling rule.** replicas = ceil(the programs' summed `concurrency` / `MAX_CONCURRENT_CALLS`), set in
`48-voice-service.yaml` and released (a run stops at its first 429, so keep the summed concurrency at or below
replicas × `MAX_CONCURRENT_CALLS`). Size `MAX_CONCURRENT_CALLS` to the pod's CPU (2-core limit; VAD and Smart Turn run per
call). There is no HPA yet: load is set by the controller's concurrency, not by CPU, and per-call CPU hasn't been measured; add one with a per-pod
call metric. Removing a pod drains first (SIGTERM, `VOICE_DRAIN_S`; the manifest gives it a matching grace period): the pod
stops taking calls, advertises 0 slots so peers stop spilling to it, hands a new `POST /calls` to a peer with a free slot (else 503),
and keeps serving its own calls and the streams it forwards until they end or the drain time runs out.

## Configuration

**Settings: admin Settings → Providers; credentials: this service's env only.** The controller serves the
non-secret config at `/api/internal/outreach/voice-config`; it is fetched when a call starts, cached for 60 s in memory
only, and each field falls back to its env var below when the endpoint is unreachable or leaves the field empty.
Credentials (`EXOTEL_API_KEY`, `EXOTEL_API_TOKEN`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `SARVAM_API_KEY`,
`AZURE_SPEECH_KEY`, optional `ANTHROPIC_API_KEY`) are read from env only (the voice-service Secret); the endpoint carries
none, and any it sent would be ignored. With a setting or credential missing, `/calls` refuses with `503` and lists
what is missing.

| Env | Default | Purpose |
|---|---|---|
| `SERVICE_AUTH_SECRET` | (required) | the shared service-token secret (alias: `SERVICE_TOKEN_SECRET`) |
| `CONTROLLER_URL` | (required) | e.g. `http://jeffi-stores-controller-service.jeffi.svc.cluster.local:3000` |
| `PUBLIC_BASE_URL` | (required) | `https://voice.jeffistores.in`: status callbacks and Twilio's stream URL are built from it |
| `TELEPHONY_PROVIDER` | `exotel` | fallback for `voice_provider` (`exotel`, or `twilio` = test only) |
| `MAX_CONCURRENT_CALLS` | `2` | per pod |
| `REDIS_URL`, `POD_IP` | | both set: calls are routed between replicas (Scaling past one pod); the manifest sets them |
| `TEST_NUMBERS` | | comma-separated E.164; joined with the Providers tab's test numbers (Twilio allowlist) |
| `EXOTEL_API_KEY`, `EXOTEL_API_TOKEN` | | Exotel credentials (env only) |
| `EXOTEL_SID`, `EXOTEL_SUBDOMAIN` (`api.in.exotel.com`), `EXOTEL_APP_ID`, `EXOTEL_CALLER_ID` | | Exotel fallbacks |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | | Twilio credentials (env only; test calls only) |
| `TWILIO_VOICE_FROM` | | fallback for `twilioTest.from` |
| `ANTHROPIC_ORGANIZATION_ID`, `ANTHROPIC_WORKSPACE_ID`, `ANTHROPIC_SERVICE_ACCOUNT_ID`, `ANTHROPIC_FEDERATION_RULE_ID`, `ANTHROPIC_IDENTITY_TOKEN_FILE` | | Claude via workload identity federation (preferred); the first four override the controller's `anthropicIdentity` field by field, the token file is always local |
| `AZURE_SPEECH_KEY` | | Azure AI Speech key (env only) |
| `AZURE_SPEECH_REGION` | `centralindia` | fallback for `azureSpeech.region` |
| `VOICE_STT_PROVIDER` / `VOICE_TTS_PROVIDER` | `sarvam` | fallbacks for `speech.sttProvider` / `.ttsProvider` (`sarvam` or `azure`) |
| `SARVAM_API_KEY`, `ANTHROPIC_API_KEY` | | keys (env only; the Anthropic key only if federation isn't set up) |
| `VOICE_LLM_MODEL` | `claude-haiku-5-5` | fallback for `llmModel` |
| `VOICE_STT_MODEL` / `VOICE_TTS_MODEL` | `saaras:v4` / `bulbul:v4-flash` | fallbacks for the Sarvam models; a name Sarvam doesn't have (`speech.py`, `STT_MODELS`, `TTS_MODELS`), here, in the Providers setting or on a node, is passed over and logged |
| `VOICE_STT_NAME_HINT` | false | `true`: saaras:v4 is told to listen for our name (`keyterms`, `our_name.py`). Off until a test call shows Sarvam takes the parameter; without it the name is only respelled in what the speech-to-text writes |
| `S3_BUCKET` (or `S3_BUCKET_NAME`), `S3_KEY_PREFIX`, `AWS_REGION` | | recordings; unset bucket = no recording |
| `VOICE_WS_KEY` | | if set, `/ws/exotel` requires `?k=<key>` |
| `VOICE_STATE_DIR` | `/tmp/voice-service` | in-flight call ids, for restart reporting |
| `VOICE_DRAIN_S` | `20` | on SIGTERM, how long live calls may run on (`0` = stop at once); unset, `SHUTDOWN_GRACE_MS` / 1000 |
| `SM_SECRET_ID` | | optional: fill unset env keys from a JSON secret, like the Node services (`SM_SECRET_FALLBACK_ID` when it is missing) |
| `SECRETS_BACKEND` | `aws` | where `SM_SECRET_ID` lives: `aws` (Secrets Manager) or `keyvault` (Azure Key Vault, `AZURE_KEY_VAULT_NAME`, dash name `jeffi-voice-production`; workload identity or the VM identity) |
| `VOICE_LLM_FIRST_TOKEN_S` | `8` | no first token from the LLM by then: apologise and end (`llm_timeout`) |
| `VOICE_STT_MISS_SPEECH_S` | `1.5` | a turn with this much speech and no transcript means STT isn't answering (`stt_timeout`) |
| `AI_GATEWAY_URL`, `AI_GATEWAY_TOKEN` | | the AI gateway (`http(s)://…`, its `/v1/ws/live` socket) and its token, for Gemini Live calls (Engines); unset, those calls use the pipeline |
| `VOICE_LIVE_MODEL` | `gemini-4-live` | Live model when the session's `voiceEngine` names none |
| `VOICE_LIVE_VOICE` | `Sulafat` | Live voice when the session's `voiceEngine` names none (empty: the model's default) |
| `VOICE_LIVE_SILENCE_MS` / `VOICE_LIVE_PREFIX_MS` | `200` / `100` | Live's server VAD: silence that ends the caller's turn, speech kept from before it started |
| `VOICE_LIVE_START_SENSITIVITY` / `VOICE_LIVE_END_SENSITIVITY` | / `high` | `high` or `low`; empty: the provider's default |
| `VOICE_LIVE_GREETING_TIMEOUT_S` | `8` | no greeting audio from Live by then: the call fails (`live_no_greeting`) |
| `LOG_LEVEL` | `INFO` | `DEBUG` logs transcripts |

Voice per call: the session's `persona.voiceId`, else the Providers tab's `sarvam.voices[language]`, else the language's
default (`speech.py`). The voice names the model: `nila_ta_customer` (name, language, manner) is a `bulbul:v4-flash` voice,
`ishita` one of `bulbul:v3`. One the call can't have is passed over, and logged: v2's, and a v4 voice of another language.

## Founder setup checklist

1. **Exotel (production).** In admin Settings → Providers:
   - account SID and the subdomain (`api.in.exotel.com` for the Mumbai cluster); the API key and token go in the platform
     secrets (`EXOTEL_API_KEY`, `EXOTEL_API_TOKEN`), not the page;
   - the virtual number: a **140-series ExoPhone**, as `callerId`;
   - an **App Bazaar flow** (its app ID as `appId`): `[Voicebot applet] → [Hangup applet]`. Set the Voicebot (AgentStream)
     applet's stream URL to `wss://voice.jeffistores.in/ws/exotel?k=<VOICE_WS_KEY>`, bidirectional, 8 kHz.
     Exotel has no API to end a live call: the agent hangs up by closing that socket, so the flow must continue to
     a Hangup applet;
   - status callbacks need nothing in Exotel's dashboard: each call passes its own
     `https://voice.jeffistores.in/telephony/exotel/status/{callId}?t=<token>` (events `answered` and `terminal`, JSON).
   - DLT: Jeffi as Principal Entity on DLT, with AI/automated calls declared (plan §7).
2. **Twilio (test calls only).** Twilio can't place compliant promotional calls in India (foreign caller ID, no
   140-series), so with `twilio_test` selected `/calls` refuses every number that isn't on the test allowlist (the
   Providers tab's test numbers, `TEST_NUMBERS`, or the session's `testNumbers`), and an empty allowlist refuses
   everything. Set a Twilio voice number as `from` on the page; the account SID and auth token are the platform's
   `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` secrets.
3. **Sarvam** (`SARVAM_API_KEY`) and optionally **Azure Speech** (`AZURE_SPEECH_KEY`), with a voice per language on the
   page. **Claude** through federation (next section); `ANTHROPIC_API_KEY` is only a fallback.
4. **Secret.** `kubectl -n jeffi create secret generic voice-service --from-literal=SERVICE_AUTH_SECRET=<the shared
   secret> --from-literal=VOICE_WS_KEY=<random>` plus the provider credentials (`EXOTEL_API_KEY`, `EXOTEL_API_TOKEN`,
   `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `SARVAM_API_KEY`, `AZURE_SPEECH_KEY`, optionally `ANTHROPIC_API_KEY`).
5. **DNS.** An A record `voice.jeffistores.in` → the cluster IP, as `infra/deploy/k8s/bootstrap/doc-hosts-dns.sh` does for the
   document hosts. Keep it off any CDN: the media WebSockets must reach Traefik directly. Keep `voice` reserved as a
   store slug.
6. **Turn it on.** Set `replicas` in `infra/deploy/k8s/platform/48-voice-service.yaml` (1, or more by the scaling rule
   below) and release. Until then the
   Deployment is applied at 0 replicas (a `kubectl scale` would be undone by the next release).

## Claude through federation

Calls reach Claude with Anthropic workload identity federation, not a key. The client is built with explicit
`WorkloadIdentityCredentials` (`llm_client.py`), so a stray `ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN` in the
environment cannot shadow it. The key is used only when no identity is configured. The identity ids come from the
controller's voice-config (`anthropicIdentity`: the platform's `ai_provider_identities` row plus its
`ANTHROPIC_ORGANIZATION_ID`), and the `ANTHROPIC_*` env vars override them field by field. `/calls` answers 503 and names what is
missing (`anthropic.identity.*`, `anthropic.identityTokenFile`, or `anthropic.identity-or-apiKey`).

The platform k3s's service-account tokens are not trusted by the existing federation rules, so the pod has a
`wif-minter` sidecar (`infra/deploy/k8s/platform/48-voice-service.yaml`) that signs its own token: issuer
`https://wif-voice.jeffistores.in`, subject `jeffi-voice-service`, audience `https://api.anthropic.com`. It renews
`/wif/token` every 30 minutes (1 h lifetime), and the app reads it through `ANTHROPIC_IDENTITY_TOKEN_FILE`.

Founder steps:

1. **Keypair, off the repo.** `JEFFI_WIF_DIR=$HOME/.jeffi/wif-voice node ai-gateway-service/scripts/local-wif-token.mjs jwk`
   creates `~/.jeffi/wif-voice/local-issuer.pem` and prints the public JWK (kid `jeffi-local-1`; the sidecar signs with
   that kid). Keep the PEM private.
2. **Issuer.** Anthropic Console, then Settings, Workload identity federation: add an issuer with URL
   `https://wif-voice.jeffistores.in`, an inline JWKS of `{"keys":[<the JWK from step 1>]}`.
3. **Federation rule.** Add a rule for that issuer: subject exactly `jeffi-voice-service`, audience
   `https://api.anthropic.com`, target the **flagship workspace's service account** (the platform row in
   `ai_provider_identities`, tenant `00000000-0000-0000-0000-000000000000`). The rule must be enabled for that
   workspace. The service account must already have API access there.
4. **Ids.** The controller serves the platform row of `ai_provider_identities` (the gateway's rule, which trusts the
   Razer and local issuers, not this one), so give voice-service its own ids in the `voice-service` Secret:
   `ANTHROPIC_FEDERATION_RULE_ID` (the rule from step 3) and, if they differ from the platform row,
   `ANTHROPIC_SERVICE_ACCOUNT_ID` and `ANTHROPIC_WORKSPACE_ID`. Env wins over the controller's ids; do not edit the
   platform row, the gateway uses it. Set `ANTHROPIC_ORGANIZATION_ID` there too (and on the controller, for the
   admin readiness check).
5. **Secret.** `JEFFI_CLOUD=azure bash infra/deploy/k8s/bootstrap/voice-secret.sh --wif-key ~/.jeffi/wif-voice/local-issuer.pem --rule <fdrl_…>`
   builds it from `jeffi/production` (SERVICE_AUTH_SECRET, the provider keys, ANTHROPIC_ORGANIZATION_ID) and keeps its
   `VOICE_WS_KEY`; `--switch-url` then points the controller's `VOICE_SERVICE_URL` at the in-cluster service.
6. Set `replicas: 1` and release. The sidecar log line `wif token renewed` confirms the key is mounted.

## Local development

```bash
cd voice-service
python3.12 -m venv .venv
.venv/bin/pip install -r requirements.txt -r requirements-dev.txt
.venv/bin/python -m pytest            # or, from the repo root: python -m pytest voice-service
```

A real test call (your own phone only):

1. Every key lives in the local secret, `jeffi/local` (`npm run dev` writes it to the repo's `.env.local`), including
   `VOICE_SERVICE_URL=http://localhost:8091` for the controller. Add a missing one with
   `infra/scripts/set-secret.sh KEY --only local`.
2. In Controller → Settings → Providers, pick the Twilio test line, its *from* number and your phone as a test number.
3. Start: `voice-service/.venv/bin/python voice-service/scripts/local_dev.py` (the `voice` entry in
   `.claude/launch.json`). It reads the keys from `.env.local`, opens a tunnel (a cloudflared quick tunnel, else ngrok;
   `VOICE_TUNNEL` picks one) as `PUBLIC_BASE_URL`, renews the local WIF token for Claude and listens on `PORT` (8091).
   For Exotel, point a *test* flow's Voicebot applet at `wss://<tunnel>/ws/exotel?k=<VOICE_WS_KEY>`.
4. Place the call through the controller's test-call mode (only `test_numbers`), or by hand with a service token
   (`voice_service.auth.sign_service_token`). With `TELEPHONY_PROVIDER=twilio`, only allowlisted numbers ring.

Claude answers through the `jeffi-local` workspace: when it reaches its monthly limit, calls connect and greet but
cannot reply.

Gemini Live without a phone call: `tests/test_live.py` runs the client and the call bridge against a fake gateway
socket in-process (no network, no keys). To try the gateway itself, run it with `AI_LIVE_UPSTREAM_URL` pointed at its
fake Live server (`ai-gateway-service/gateway/test/fake-live.ts`) and connect to
`ws://localhost:8080/v1/ws/live?provider=google&model=gemini-live-1` with `Authorization: Bearer dev`. A real Live call
(`AI_GATEWAY_URL` / `AI_GATEWAY_TOKEN` in `.env.local`, a workflow call node set to Gemini Live) is the founder's to run.

## Cost model (per connected minute, estimates: check current price sheets)

| Part | Basis | ≈ ₹/min |
|---|---|---|
| Exotel | outbound per-minute + AgentStream streaming (plan-dependent) | 0.6–1.2 |
| Sarvam STT (saaras) | ~₹30 per audio hour, the caller's side streamed | ~0.5 |
| Sarvam TTS (bulbul:v4-flash) | ₹2 per 1,000 characters (v3: ₹3); ~350 spoken characters a minute | ~0.7 |
| Claude Haiku 5.5 | ~6 turns/min; the system prompt is cached, so mostly small uncached deltas + ~60 output tokens a turn | <0.05 |
| **All-in** | | **~2.2–2.8** (plan target ₹1.7–2.4) |

An unanswered call costs its greeting, made while the phone rings (about 150 characters, ≈ ₹0.45; on Gemini Live the
tokens of that one line). A voicemail call adds the answer seconds: it is cut within 8 s.

## Latency tuning knobs

| Env | Default | Effect |
|---|---|---|
| `VOICE_VAD_START_S` | 0.2 | speech needed to start a user turn / barge in; lower = snappier interruptions, more false barge-ins on noise |
| `VOICE_TURN_SILENCE_S` | 0.2 | silence before the end-of-turn model runs first, which is what it is trained on (was 0.48) |
| `VOICE_TURN_MAX_WAIT_S` | 0.6 | longest wait after that when the sentence sounds unfinished (was 1.2, without the short words) |
| `VOICE_GREETING_DELAY_S` | 0.4 | how long after the media stream opens the greeting starts when nobody speaks. A hello that begins later than about 0.1 s before that is talked over: raise it if people get cut off |
| `VOICE_GREETING_PAUSE_S` | 0.3 | pause after their hello, which is over once they are quiet for `VOICE_TURN_SILENCE_S` |
| `VOICE_GREETING_MAX_WAIT_S` | 2.0 | latest start, however long they keep speaking |
| `VOICE_REACTIONS` | true | a short word ("சரிங்க…") the moment they have finished, in front of the answer (`reactions.py`) |
| `VOICE_GREETING_GRACE_S` | 0.3 | how much longer to wait for greeting audio that isn't ready, before speaking it live |
| `VOICE_FILLER_AFTER_S` | 1.8 | tool wait before "one moment" |
| `VOICE_DEAD_AIR_S` | 3.0 | late reply before a filler |
| `VOICE_LLM_EFFORT` | `low` | Haiku 5.5 effort (no extended thinking; `low` is the documented fastest setting for it — disabling thinking makes it narrate tool decisions aloud) |
| `VOICE_LLM_MAX_TOKENS` | 400 | caps a runaway turn |
| `VOICE_STT_MODE` | `codemix` | English words in Latin letters and numbers in digits, everyday words as they are said; `transcribe` writes pure Tamil and spells numbers out |
| `VOICE_TTS_MODEL` | `bulbul:v4-flash` | for a call that names no voice: a voice names its model. First sound after 0.1 s against 0.26 s with `bulbul:v3`; no Malayalam voice, so those calls stay on v3 |

First words, worked out from these and not yet measured on a real call: 0.4 s after the media stream opens when the person
is silent, about 0.5 s after their hello otherwise. `greetingDelayMs` and `helloReplyMs` say what each call got.

The audio path runs at 16 kHz in, 8 kHz out (telephony). Keep the pod near the providers (ap-south-1 for Sarvam and
Exotel's Mumbai cluster) to save round trips.

## Compliance (plan §0)

- The persona has a human name, never claims to be human, and answers truthfully if sincerely asked; that lives in the
  controller's prompt.
- Recording is announced in the greeting and nothing is recorded before it has played.
- The controller enforces the calling window (09:30–20:30 IST), DND/NCPR, the suppression list, 3 attempts, the lead
  `source`, and consent before WhatsApp. This service adds: no message on voicemail, STOP/opt-out via the `optOut`
  tool (with `end`), and Twilio never reaching a real lead.
- Every call reaches the controller's audit log through its events.

## Deploy and CI

- Image: `voice-service/Dockerfile` (python:3.12 slim, arm64), built from the repo root by
  `infra/deploy/k8s/bootstrap/build-push-ecr.sh voice <tag>`, in CI's `build` (PR, not pushed) and `images` (release) jobs,
  and in `release.sh`.
- k8s: `infra/deploy/k8s/platform/48-voice-service.yaml` (Deployment at 0 replicas, sized by the scaling rule; Service; IngressRoute for
  `voice.jeffistores.in`), in the platform kustomization; the rollout pins its image to the release tag.
- CI: the `voice` job runs `python -m pytest voice-service` when `voice-service/` changes (and on every release);
  `pip-audit` checks `requirements.txt` in the Security job.
- Dependencies: `requirements.in` → `requirements.txt` (uv, pinned, resolved two weeks back):
  `uv pip compile voice-service/requirements.in --universal --python-version 3.12 --exclude-newer <date> --annotation-style line -o voice-service/requirements.txt`
  (not `--only-binary :all:`: pipecat's num2words needs docopt, which ships as an sdist only)
  (and the same for `requirements-dev.in`).
