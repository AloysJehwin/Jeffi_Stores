# Call agent architecture

How a workflow that places a phone call runs, from the trigger to the last node. Code lives under `controller-service/src/lib/outreach/`; the voice side is `voice-service`.

## 1. End to end

1. A trigger starts a run. Builders (`graph.groups`) are layout only: `expandBuilders` drops them, the engine runs the nodes and edges.
2. `call.place` (or `call.answer` for inbound) is telephony only. It reads the sub-nodes attached to it by edges of kind `agent`, `stt`, `tts` and `tool`.
3. `compileCallAgent` / `compileCallSpeech` (`workflows/attach.ts`) turn those nodes into an `AgentAttachment` and a `CallSpeech`; `bindCall` (`nodes/voice.ts`) stores them in the job context.
4. The node posts `POST /calls` to voice-service through `voice-client.ts` and parks (`wait` with a timeout).
5. voice-service dials, then fetches `GET /calls/{id}/session`. `buildVoiceSession` (`agent/runtime.ts`) answers with prompt, greeting, language, tools, speech, llm and persona.
6. During the call voice-service runs the model loop. Each tool call is `POST /calls/{id}/tools/{tool}`; call lifecycle goes to `POST /calls/{id}/events`.
7. `handleCallEvent` -> `settleContact` -> `onCallEnded` -> `emitWorkflowEvent('call.ended')`. The parked `call.place` resumes and takes an exit port: `answered` / `no_answer` / `failed`, or one port per declared outcome plus `ended`, `unreachable`, `no_outcome`, `timeout` in `outcomes` mode.
8. Next nodes read `call.last`, `{{nodes.call.outcome}}` and the other outputs.

## 2. Node catalogue

| Node | Role |
|---|---|
| `call.place`, `call.answer` | Telephony. Outputs callId, callbackAt, answered, status, outcome, duration, transcript, transcriptText, transcriptTruncated, backgroundResults. |
| `agent.voice` (sub-node) | skillId, instruction, greeting, language, context, inputs, model, effort, maxTokens, memory (contact / workflow / none), memoryKey, maxToolCallsPerTurn. |
| `voice.stt`, `voice.tts` (sub-nodes) | Speech overrides (provider, mode, speed, voice -> `persona.voiceId`). |
| `tool.*`, `tool.http`, `tool.event`, `tool.workflow` (sub-nodes) | Tools offered to the agent. `runtime: background` makes a tool background. |
| `call.callback` | Schedules a ring-back. |
| `call.last` | Reads the latest call of the run (agent outcome first, then the call row outcome). |
| `wait.call_event` | Parks until a named `call.event` of this run arrives. |

## 3. Connection kinds

- `main`: control flow between steps.
- `agent`: agent.voice -> call. Carries the compiled attachment.
- `tool`: tool.* -> agent.voice. Each becomes a session tool.
- `stt` / `tts`: speech overrides -> call.

## 4. Controller <-> voice-service contract

- `POST /calls` `{callId (uuid), to (E.164), from, language}`; 503 `{missing: [...]}` when unconfigured; repeated callId returns `duplicate`.
- `GET /calls/{id}/session` -> `CallSession` (systemPrompt, greeting, language, persona.voiceId, tools[{name, description, input_schema, background?, timeoutS?}], llm{model, maxTokens}, speech{stt, tts}, maxToolCallsPerTurn).
- `POST /calls/{id}/tools/{tool}` `{args, background?, toolCallId?}` -> `{ok, say?, end?, data?, error?, redialLanguage?}`.
- `POST /calls/{id}/events` `{type, at, data}`: ringing, answered, transcript, ended, no_answer, busy, voicemail, error.
- `POST /calls/{id}/hangup`, `POST /calls/{id}/inject` `{tool, toolCallId, text}`.

`simulate/contract.ts` encodes what voice-service requires of the dial body and the session, and the fake reports violations as `call.problems`.

`setOutcome` closes the job, but the call goes on when they speak over the goodbye. So a call finds its job by the call itself (`jobOfCall`; a ring-back by the call it replaces), open or closed, and opens no run beside it. An outcome set again, or a call back booked then, replaces the first one; outside a workflow that call back goes to the team.

## 5. Wait vs background tools, latency budget

A wait tool must answer inside the turn: voice-service plays a filler after ~1.8 s and the whole turn should stay under ~4 s. A background tool is acknowledged at once (`data.started`), runs in the controller pod (`agent/background.ts`), then (a) records a `tool_background` event, (b) writes the contact memory key `call`, (c) injects the result into the live call. If the call is over, the result stays on the run and surfaces as `backgroundResults` on the call outputs. `SYNC_ONLY_TOOLS` (setOutcome, endCall and similar) can never be background; `tool.event` is never background.

## 6. Events and waits

`deliverEvent` fans `call.event` and `call.ended` out to every matching wait (root and branch). An event with no parked wait goes to the inbox as `unmatched`; `wait.call_event` consumes a buffered event with the same run id (and name) that arrived after the node started, so events emitted mid-loop are not lost.

## 7. Fixes made in this pass

- A voice run for a workflow job no longer spawns a hidden second dial or follow-up tasks (`onCallEnded`).
- `call.ended` carries the final outcome, re-read from the call row.
- An `opted_out` call leaves as a no (`not_interested`, `no`, else `no_consent`) instead of re-calling, also when the agent had recorded a yes before it, whatever its name. A no, a wrong number or what has happened (a live site, an order, a reported problem) stands. A site step that meets someone who opted out ends the run.
- `call.last` includes the agent's outcome (job outcome) before the call row's.
- `wait.call_event` finds events delivered while the run was not parked.
- Background results reach the run (`backgroundResults`).

## 8. Not decomposed / not wired

- Showcase templates still depend on `nodes/showcase.ts`.
- `showcase-short-calls`: call2's `callback` outcome falls to the `missed` default; the `apply:failed -> on_change` loop and `call1:ended -> wait_cb` re-call until the attempt cap.
- Dry runs park `call.place` on a synthetic `dry:` id; "Simulate" takes the exit by hand. The simulator hooks test and local runs only.
- The five call templates are not yet run end to end through the simulator; only a hand-built call workflow is.

## 9. Call simulator

`workflows/simulate/`: `FakeVoiceService` implements dial, hangup and inject, then plays a `CallScript` (ring result, caller turns, scripted tool calls, outcome, hangup side) through the real session builder, tools route and events handler. Tests point `placeCall` / `hangupCall` / `injectToolResult` at it (see `integration-tests/api-db/workflow-call-simulator.test.ts`). Local runs set `OUTREACH_CALL_SIMULATOR=1`; `voice-client.ts` then routes to `localSimulator()`. Never active in production.
