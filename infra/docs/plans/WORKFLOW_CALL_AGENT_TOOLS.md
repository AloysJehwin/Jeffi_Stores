# Workflow calls: Call, Agent and Tool nodes

Status: phase 1 in progress (December 2026). Research behind it: `reports/Voice agent node decomposition.md` (local, not committed).

## Why

`call.place` does three jobs in one box: it dials, it picks the agent (`skillId`), and the agent's script decides which tools the call may use. The canvas can't show or change any of that. The founder asked for the call to only make the call, an agent attached to it that runs the conversation, and each tool as its own node attached to the agent.

## The rule: bind before the dial, report at the end

The media socket opens when the callee picks up, and the voice-service has to speak at once. So the agent and its tools are known **before** dialling:

- **Before the dial:** attached nodes (agent, tools). They hang off the Call on design-time edges and are compiled into the call's job when `call.place` runs.
- **During the call:** events and tool calls, never ports.
- **At the end:** one exit port on the Call.

## Nodes

| Node | Where it sits | What it owns | Exits |
|---|---|---|---|
| `call.place` | main flow | recipient, gates (window, DND, caps, test numbers), dialling, voicemail, the exit port | `classic`: answered / no_answer / failed. `outcomes`: each declared outcome, then ended / no_answer / voicemail / busy / failed / timeout |
| `agent.voice` | under one Call, on an `agent` edge | persona and script (`skillId`), greeting, language, an instruction for this call, tool calls per turn | none |
| `tool.<name>` | under an Agent, on a `tool` edge | one built-in tool from the catalog (`TOOL_MANIFEST`): filler line, timeout, whether barge-in cancels it | none |
| `tool.http` | under an Agent | one server call through a workflow connection: method, URL, body; parameters the model fills | none |
| `tool.workflow` | under an Agent | one callable workflow (its declared inputs become the tool's parameters) | none |

- The Call keeps its own `skillId` for graphs with no agent attached. When an agent is attached, the agent's fields win.
- Outcomes live on the Call (`exits: outcomes`, `outcomes: [...]`), because ports are a function of the node's own config. The compile passes them to the agent, and `setOutcome` accepts only those.
- Mandatory tools (`optOut`, `handOff`, `askTeam`) are always on, attached or not.
- With an agent attached, only the tools attached to it are offered (plus the mandatory ones). Without one, the script's list applies, as today.

## Edges

`WorkflowEdge` gains `kind?: 'main' | 'agent' | 'tool'`; absent means `main`, so stored graphs are unchanged.

| Kind | From → to | `fromPort` | Rule |
|---|---|---|---|
| `main` | node port → node | the port | as today |
| `agent` | `agent.voice` → `call.place` | `agent` | at most one per Call; an agent sits under exactly one Call |
| `tool` | `tool.*` → `agent.voice` | `tool` | many; a tool sits under exactly one agent; tool names are unique per agent |

- The run never steps onto a sub-node. Only `main` edges are followed, reachability counts a sub-node as reached through its parent, and sub-nodes have no ports.
- `NodeSpec.subNode` names the edge kind a node attaches by. `NodeSpec.slots` lists the kinds a parent accepts.

## Compile (call.place, at dial time)

`compileCallAgent(graph, callNodeId, scope)` returns an `AgentAttachment`, or null when nothing is attached. It goes into the job's context (`JobContext.agent`):

```ts
interface AgentAttachment {
  nodeId: string                     // the agent.voice node
  skillId: string
  greeting?: string
  instruction?: string
  language?: string
  maxToolCallsPerTurn: number        // default 3
  tools: string[]                    // built-in names from attached tool.<name> nodes
  custom: CustomToolSpec[]           // tool.http / tool.workflow
  meta: Record<string, ToolMeta>     // per tool name: filler, timeoutS, cancelOnInterrupt
  outcomes?: string[]                // from the Call when exits = outcomes
}
interface CustomToolSpec { nodeId: string; kind: 'http' | 'workflow'; name: string; description: string; inputSchema: Record<string, unknown>; config: Record<string, unknown> }
interface ToolMeta { filler?: string; timeoutS?: number; cancelOnInterrupt?: boolean }
```

A ring-back copies the job, so it keeps the attachment.

## Runtime

- **Session** (`buildVoiceSession`):
  - tools = mandatory + `agent.tools` (voice channel only) + custom tool schemas;
  - each tool schema may carry `timeoutS`, `filler` and `cancelOnInterrupt`;
  - the greeting and instruction overrides apply.
- **Tool call** (`runTool`):
  - the allow-list is the attachment's when there is one;
  - a custom tool name runs `tool.http` (the connection's credentials stay server-side) or `tool.workflow` (a test run of the callable workflow when the call is a test, a live run otherwise);
  - the result is short text for the model.
- **Voice-service:**
  - runs each tool with its `timeoutS` and speaks its filler when the tool is slow;
  - caps tool calls at `maxToolCallsPerTurn` until the caller speaks again;
  - waits for every result by default. A controller write always finishes, even on barge-in. `cancelOnInterrupt: false` registers the tool as async (Pipecat injects the result later), so it is an explicit opt-in.
- **Exit:**
  - `classic` mode as today, with voicemail going to `no_answer` (fixed in this change: a carrier voicemail was reported as answered);
  - `outcomes` mode picks the first port that applies: failed, busy, no_answer, voicemail, then the job's recorded outcome when it is declared, else `ended`. A call that never reports back within `timeoutMinutes` takes `timeout`;
  - the output carries `callbackAt` when the lead booked a call-back, so the workflow (not a side task) waits for it.

## Editor

- The Call has an **Agent** slot under it; an Agent has a **Tools** slot under it. Sub-nodes connect from their top.
- Sub-node edges are dashed and carry no data. Connecting a sub-node into a main port, or a main port into a slot, is refused.
- The palette has an "Agents and tools" group. Built-in tools are listed by catalog area.

## Phases

1. **This change:**
   - edge kinds, `agent.voice`, `tool.<name>`, `tool.http`, `tool.workflow`;
   - compile into the job;
   - session and tool runtime;
   - outcome exits;
   - editor slots;
   - showcase template v3 (below);
   - voice-service tool timeouts and fillers;
   - the voicemail fix.
2. **Next:**
   - async tools that finish mid-call (site build injected into the live call, otherwise sent on WhatsApp);
   - a text-mode caller simulator for tests without a phone.
3. **Later:**
   - `handoff` edges between agents and phases inside an agent;
   - `tool.agent`, a silent helper;
   - `tool.mcp`;
   - tool nodes under `ai.agent` / `ai.tool_agent`;
   - transfer, once Exotel transfer is confirmed.

## Showcase template v3

`templates/showcase-call.json`. Every exit of both calls is wired; nothing ends silently.

- **Gate:** once per contact in 30 days (`flow.dedupe`), and only when the contact may be reached at all (`contact.check`).
- **Attempts:** `vars.attempt` counts every dial; more than 5 stops and tells the team.
- **First call** (outcomes: interested, published, callback, not_interested, wrong_number, no_consent):
  - interested / published → build the site; published ends there, interested sends the preview;
  - callback → wait until `callbackAt` (3 hours in calling hours when no time was given), then dial again;
  - ended (dropped) → 20 minutes, then again;
  - no_answer / busy / voicemail / timeout → 3 hours, then the next two days at 10:30, then `unreachable`;
  - failed, a failed build, an unsent preview → a staff alert, then their own end.
- **After the preview:** wait two days for `site.published` (done) or a WhatsApp reply (the team takes over). Otherwise a follow-up call with its own agent, at most twice; anything short of publishing hands a warm lead to the team.
- **Settings:** `alertOnFailure`, a 14-day run limit; node retries on the calls, the build and the link.
- `startPreview` and `publishSite` are idempotent and `link.send` skips a preview link already sent, so the agent's tools and the workflow's nodes never do the same thing twice.

## Inbound calls and workflow routing

One workflow takes every incoming call and hands it to the workflow it belongs to.

### Flow

1. **Provider → voice-service.** Twilio: `POST /telephony/twilio/incoming`, the number's Voice webhook, checked with `X-Twilio-Signature` (no auth token configured: refused). Exotel: a `/ws/exotel` stream for no call we placed.
2. **voice-service → controller.** `POST /api/internal/outreach/calls/inbound`, service token with `service: "voice"` and no `callId` claim, body `{ provider, providerCallId, from, to }`.
3. **Controller** (`lib/outreach/inbound-calls.ts`). Refuses an unsupported number, a program or contact that may not be reached (`mayReach`), a non-test number on Twilio (test-only) or while `twilio_test` is the provider, and a caller already on a call. Finds the contact (the one our last call reached, else any with the number, else a new one), inserts an `outreach_calls` row (`direction 'inbound'`, `ringing`), then emits `call.incoming`: a run of that contact waiting for it takes the call first. Otherwise it starts each active workflow whose `trigger.call` accepts the number called, oldest first, until one binds the call.
4. **Binding.** `call.answer` creates the job and agent run, then sets the call row's `workflow_run_id`. The route polls for that for up to 4 s (`BIND_WAIT_MS`).
5. **Answer.** `{ action: 'connect', callId, language }`, or `{ action: 'reject', reason, say, language, callId? }`; `language` is the contact's, and `say` is in it. A reject with a row closes it (`completed`, outcome `callback`), records `inbound_call_missed` and rings the staff bell (`outreach_inbound_missed`). A provider retry of the same call gets the same answer.
6. **voice-service.** Connect: the call is reserved as answered (no voicemail window), `answered` is posted and the session prefetched; Twilio gets `<Connect><Stream url="wss://…/ws/twilio/{callId}/{token}">`, Exotel runs the stream already open. Reject: Twilio `<Say>` (English) then `<Hangup/>`; Exotel says the line in that language's voice and closes. With no status callback on an incoming call, the stream closing ends it (`ended`). Session, tools and `call.ended` work as for a placed call.

### Nodes

- **`trigger.call` "Incoming call".** Field `number` (its last 10 digits; empty: any). Outputs `callId`, `from` and `to` (masked), `provider`, `contact` `{ id, known, name, business, language, kind }`, and `lastCall`: our latest outbound workflow call to them in 7 days, with the dialling node's `callbackWorkflowId`, else null.
- **`call.answer` "Answer call".** `callId` (default `{{trigger.data.callId}}`), then call.place's fields without To; one Agent slot; call.place's exits and outputs. Not a channel node: no gate and no phone lock, they rang us. Fails `no_inbound_call`, `caller_hung_up`, `call_taken`, `agent_not_found`, `contact_in_agent_run`. Its dry run parks like a call.
- **`call.place` "When they call back"** (`callbackWorkflowId`): the callable workflow that answers this lead when they call back.
- **`wait.event` / `wait.any`**: `call.incoming` ("They call in").

### Interconnection

A graph has exactly one trigger, so a call-back entry cannot sit in the same workflow. It is its own callable workflow instead:

- the dialling `call.place` names it in `callbackWorkflowId`;
- the router reads `{{trigger.data.lastCall.callbackWorkflowId}}` and hands the call over with `flow.subworkflow` (wait off, subject "same", input `callId`);
- the callee starts with `trigger.workflow` (input `callId`) and answers with `call.answer`.

`flow.subworkflow` with a `{{templated}}` workflow id checks at run time that it resolved to a UUID (`bad_workflow_id`) of a callable workflow (`not_callable`). A child it does not wait for now runs inline, so a hand-over binds inside the window. A templated id is no install requirement (`detectRequirements`, `fromPortable`). A reception agent reaches the other workflows through `tool.workflow`.

### Templates

Offered in the picker, never provisioned.

- **`inbound-call-router`**: trigger.call → returning a call that names a call-back workflow? → hand over (a failed hand-over goes to reception). Reception: `call.answer` with the `callback-booking` agent, whose tools are two placeholder workflows (slugs `inbound-sales-enquiry`, `inbound-support-request`; picked on import when no workflow has that slug), scheduleCallback and the lead tools. A failed answer alerts the team.
- **`showcase-callback`**: trigger.workflow (`callId`) → `call.answer` with the showcase agent and its tools; a failed answer alerts the team.
- To link them, `templates/showcase-call.json`'s `call` and `nudge` nodes get `"callbackWorkflowId": "showcase-callback"`, with the requirement `{ kind: 'workflow', name: 'showcase-callback' }` and `requires.workflows: ['showcase-callback']`. Not done yet: that template is being reworked.

**Schema:** `outreach_calls.direction text NOT NULL DEFAULT 'outbound'` and `outreach_calls_direction_check` (outbound | inbound).

### Not yet

- a reception agent setting for when no workflow answers (today: the line, and staff call back by hand);
- dialling a missed caller back automatically;
- the refusal line in the caller's language (the voice catalog);
- an expression mode in the editor's workflow picker (the router sets the id as an expression);
- stopping the original run's retry ladder once the lead has called back;
- Exotel: telling an incoming stream from a slow outbound placement by `CustomField` rather than the 3 s wait;
- `switchLanguage` on an incoming call (its ring-back dials out), so the inbound templates leave it off.

## Testing

- **Unit:** compile, validation, port choice, the session's tool list, and `runTool`'s allow-list and custom tools.
- **Local E2E:** the showcase v2 workflow, test mode, a live call to a test number, with the founder on the line. Nothing goes live until the founder approves that run.
- **Inbound E2E:** apply the `direction` DDL locally; publish and activate "Inbound call router" (and "Showcase callback"); run the controller with `LOCAL_WORKFLOW_WORKER=1` and voice-service through its tunnel; the founder points the Twilio test number's Voice webhook at `POST <PUBLIC_BASE_URL>/telephony/twilio/incoming` and calls it from a test number.
