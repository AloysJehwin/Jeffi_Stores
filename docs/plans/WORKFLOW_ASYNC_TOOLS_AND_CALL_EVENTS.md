# Workflow calls: background tools, call events and atomic Showcase nodes

Status: built December 2026 on `claude/call-decompose-235b88`. Follows `WORKFLOW_CALL_AGENT_TOOLS.md` (phase 2 "async tools").

## Why

Showcase-on-call v3 does everything inside one long call: the agent builds, previews, edits and publishes while the caller waits. The founder wants the same journey from small n8n-style nodes, with short calls: call 1 only asks, the run builds and sends the link, call 2 confirms and collects changes. Two engine pieces were missing: work that runs while the call goes on, and a way for the agent to start main-graph nodes mid-call.

## 1. Background tools (runtime class)

A tool sub-node (`tool.<builtin>`, `tool.http`, `tool.workflow`) gets `runtime`: `wait` (default, today's behaviour) or `background`.

- Compile: `metaOf` sets `ToolMeta.background = true`; the session schema carries `background: true` to voice-service (`ToolMeta.background` in `tools.py`).
- Voice-service: the dispatcher posts the tool with `{args, background: true, toolCallId}` and a short timeout. The controller answers at once; the model gets `{ok, status: 'started', note}` and carries on talking. No filler.
- Controller (`lib/outreach/agent/background.ts`): the tools route accepts `background` only when the attached agent marks that tool background. It answers `{ok, data: {started: true}}`, then runs the tool in the pod (builtin, http, or the sub-workflow with a 10-minute deadline instead of the call timeout). One start per `callId:toolCallId`.
- Result: a call-log line, a turn in the contact's memory (key `call`, so `memory.read` with that key sees it; see `memory.ts`), and `POST /calls/{id}/inject` on voice-service with the result text. Voice-service queues it on the live pipeline and, at the next quiet moment (nobody speaking, no tool running; at most ~15 s later), appends it as a developer message and runs the LLM, so the agent tells the caller.
- Call already ended (inject answers 404, or no live pipeline): the result stays on the call log and in memory; nothing is spoken.
- Not offered for tools that must finish inside the turn (`SYNC_ONLY_TOOLS` in `node-manifest/attach.ts`: `endCall`, `switchLanguage`, `scheduleCallback`, `recordConsent`, the outcome tools, `getJob`), nor for `tool.event`: their result changes how the call goes on.
- A pod restart loses an unfinished background tool (no durable queue). The log line "started" without a "finished" shows it.

## 2. Call events: start main-graph nodes mid-call

- `tool.event` (sub-node under an agent): a tool the model calls to raise a named event, with parameters it fills (same schema field as `tool.http`). It returns at once. The controller emits `call.event` `{callId, runId, name, data}` on the contact.
- `wait.call_event` (main graph, "When the call raises an event"): parks on `{event: 'call.event', events: ['call.ended'], match: {runId}}`. Exits `event` (name matched; output `{name, data, callId}`), `ended` (the run's call ended first), `timeout`. Another name keeps waiting. Re-entered in a loop after the call it watched has ended, it exits `ended` at once: it reads the `call.ended` the inbox kept, so a call that is rung back, or one with somebody else, is no end.
- Canvas pattern, reusing the parallel machinery (no second scheduler):

  ```
  flow.parallel ─ call ─▶ call.place ─▶ … End
                └ live ─▶ wait.call_event ─event▶ showcase.change ─▶ (back to the wait)
                                           └ended▶ End
  ```

  The call node's own exit fires once, at the end, as before. With no Merge the run ends when both branches have.
- `call.ended` now carries `runId`. `deliverEvent` fans `call.event` and `call.ended` out to every waiting frame (root and branches) that matches, so the call node and the wait both hear the end; any other kind still reaches one wait. When the run is leased, nothing is delivered and the inbox retries.

## 3. Atomic Showcase nodes

| Step | Node | Notes |
|---|---|---|
| Build | `showcase.build` | exists |
| Preview link | `showcase.preview` (new) | starts the draft when there is none and mints a fresh preview link: `previewUrl`, `siteId` |
| Send link | `link.send` (preview) | exists; `{{nodes.<preview>.previewUrl}}` also works in `message.send` |
| Apply changes | `showcase.change` (new) | `build.requestChange` with an instruction; `done` / `failed` |
| Call-back time | `call.callback` (new) | waits until the time the lead asked for (an expression, e.g. `{{nodes.call1.callbackAt}}`), else N minutes; inside calling hours |
| Last call | `call.last` (new) | the contact's latest call (this run or any): outcome, summary, `callbackAt`, transcript; `found` / `none` |

Call 2 gets call 1's outcome and summary through its `context` (`{{nodes.call1.summary}}`) in the same run, or through `call.last` from another run.

## 4. Template "Showcase, short calls" (`showcase-short-calls`)

- Start (the v3 inputs) → once per lead → reachable → count (gives up after 4 calls) → **call 1**. Its agent only asks whether they would like a free website and gets the WhatsApp consent; outcomes `yes` / `later` / `no` / `wrong_number` / `no_consent`.
- `later` or a call that ends with no outcome → `call.callback` at `{{nodes.call1.callbackAt}}` (else 2 h, inside calling hours) → count → call 1 again.
- A call never blocks the WhatsApp side: no answer, busy, voicemail and timeout go straight to the build; `failed` (including a hold longer than the node's `maxBlockedMinutes`, 30, e.g. the phone provider not set up) tells the team and goes to the build too. Call 2 is the next try. The send still needs WhatsApp consent on the contact (`whatsapp.ts` refuses `no_consent`), so a lead the call never reached gets the link only when consent was given before.
- `yes` (or not reached) → `showcase.build` → `showcase.preview` → `link.send` (preview) → delay 10 min (calling hours) → **Do at once**:
  - `call`: **call 2**, context `call1_outcome`, `call1_summary`, `preview_link`; its agent confirms the link, raises `change_requested` (`tool.event`, param `changes`) for each change, and runs `publishSite` in the background. Outcomes `published` / `happy` / `later` / `no`. Every exit goes to the Merge.
  - `live`: `wait.call_event` `change_requested` → `showcase.change` `{{nodes.on_change.data.changes}}` → back to the wait; `ended` / `timeout` → the Merge.
- Merge (all) → Switch on `{{nodes.call2.outcome}}`: `published` ends as published; `happy`, `later` and anything else tell the team; `no` ends as not interested. A Merge (not two Ends) keeps the run outcome call 2's, whichever branch finishes last.
- Build and link failures alert the team. A failed or timed-out full design still exits `ready` with the sketch (`design: 'sketch'`, `warning`), and a site with no pictures exits `ready` with `warning: 'no_pictures'` and a run-log line: missing images never stop the link. Showcase-on-call v3 is unchanged.

## 5. Honest holds

- voice-service answers 503 with `missing` (the settings it lacks) when the phone provider is not set up. `dialFor` turns that into the hold reason `provider_not_configured: <missing>` (was `dial_failed`, "the phone provider refused the call"). The run log (`hold-text.ts`) and the run page (`runPage.why.providerNotConfigured`, with the list) name the settings; a call node that gave up after `maxBlockedMinutes` shows the same words.

## Checks

- Dry run: `showcase.preview`, `showcase.change` are side effects (recorded, not run); `call.callback` and `wait.call_event` park like any wait.
- Validation: `tool.event` name follows the tool-name rule and is unique per agent; a `wait.call_event` with no matching `tool.event` (and the reverse) warns; `call.callback` errors on an `at` that is neither an ISO time nor an expression.
- Tests: node fixtures for the five new main-graph nodes (conformance + DB e2e), the tools route background case, voice-service dispatcher, inject endpoint and result flush.
