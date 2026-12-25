# Workflow nodes, rebuilt the n8n way

Status: **proposed** (2026-12-09), waiting for the founder's go. Replaces the node library described in
`WORKFLOW_BUILDER_NODES.md` and `WORKFLOW_CALL_AGENT_TOOLS.md`. The engine core (`engine/`, `expr/`, runs, waits,
retries, versions) stays; this changes what a node is, which nodes exist, and how they connect.

## Why

The founder's words: a node is a service and an action, like n8n. "Send preview" is not a node. The preview goes out on
WhatsApp, so the node is **WhatsApp → Send template**, with a template picker and a field for each of the template's
parameters. The call is the same: **Phone Call** is one node, the **AI Agent** is another, and a block (a frame) holds
them. The nodes must be loosely coupled, so any node can be used in any workflow.

What we have today (182 node types) is the opposite:

- **Domain nodes.** `link.send` "Send preview", `showcase.facts`, `store.checkout_link` and others each do one job for one
  workflow. Nobody can reuse them.
- **55 tool-only nodes.** `tool.startPreview`, `tool.sendLink`, `tool.recordConsent`… duplicate the action nodes. They can
  only hang under an agent, and only do what their one handler does.
- **A Call node with 12 exits** (interested, published, callback, ended, no answer, busy, voicemail, timeout, not
  interested, wrong number, no consent, failed). The outcomes are baked into the node.
- **One node per operation** (`calendar.create`, `calendar.cancel`, …) instead of one node per service.

## License

n8n is under the Sustainable Use License: its code may be used only for internal business or non-commercial purposes.
Jeffi sells workflows to stores, and the controller is mirrored publicly (Jeffi-ERP). So we copy n8n's design (node
shape, parameter types, connection kinds, names, how tools and blocks behave) and write our own code. Never paste n8n
source into this repo. Agents read it for reference only.

## 1. What a node is

One node type per service or concept. Its parameters start with **Resource** and **Operation** where the service has
several, and the other fields show or hide by them (n8n `displayOptions`).

As built (WP0, `node-manifest/types.ts` and `node-manifest/ops.ts`), the existing `NodeSpec` gains:

```ts
interface NodeSpec {
  // existing: label, category, description, ports (array or (config) => string[]), fields, trigger, waits, channel,
  // needsContact, subNode, slots, builtinTool, outputs
  resources?: OptionSpec[]          // e.g. Message, Template
  operations?: OperationSpec[]      // { value, label, description?, resource?, ports?, outputs?, noTool?, waits? }
  usableAsTool?: boolean            // can hang under an AI Agent (edge kind `tool`, from this node to the agent)
  toolDescription?: string          // what the model is told when the node's own "Tool description" is empty
  app?: string; icon?: string       // palette app group, Tabler icon name
  deprecated?: { replacedBy: string } // retired type: hidden from the palette, upgraded by migrate/
}
interface FieldSpec {
  // existing: key, label, kind, required, help, options, default, showIf { key, in }, fillFromInputs
  displayOptions?: { show?: Record<string, unknown[]>; hide?: Record<string, unknown[]> } // keys: resource, operation, any field
  loadOptions?: string; dependsOn?: string[]  // options read from the server, re-read when a dependsOn field changes
  fromAI?: boolean                  // may be "Defined by the model" under an agent
  placeholder?: string
  fields?: FieldSpec[]              // children of a collection / fixed_collection
  toolOnly?: boolean                // shown only while the node is an agent's tool (TOOL_FIELDS: toolName, toolDescription, runtime, filler)
}
// new field kinds: 'json', 'collection', 'fixed_collection', 'params' (names from loadOptions), 'output_fields'
// sub-node kinds (SubNodeKind and EDGE_KINDS): agent, tool, stt, tts, model, memory, output
```

- **Helpers** (`node-manifest/ops.ts`, re-exported from `node-manifest.ts`): `serviceFields({ resources, operations })` builds
  the Resource select and one Operation select per resource; `forOps(['send'])` is the common `displayOptions`;
  `fieldVisible`, `visibleFields`, `currentOperation`, `specPorts` (an operation's own `ports` win), `toolable`,
  `operationTitle` ("WhatsApp: Send template"), `TOOL_FIELDS` (spread into every usableAsTool node's fields).
- **Defaults** (`graph.ts withDefaults`): resource and operation first, then the fields that show.
- **Validation** checks only the fields that show for the chosen resource and operation.
- **Exits.** A service node has `ports: ['out']`; "On error: error output" (node settings) adds `error`. Routing is If/Switch.

- **Fields** keep today's kinds and add `resourceLocator` (pick from a list, by id, or by expression), `fixedCollection`
  (rows of named groups) and `collection` ("Add option").
- **Every field** has the n8n Fixed / Expression switch (`{{= … }}`), as today.
- **Outputs.** A node has one main output and puts out one item (JSON). Routing happens in If / Switch, not in exits
  baked into the node. `$json` is the previous node's item, `$('Node name').item.json` any earlier node's. Today's
  `$nodes.<id>` keeps working.
- **Errors.** A node either fails the run or, with "Continue on error", sends the error item down its error output.

## 2. Any node is a tool

Mark a node `usableAsTool` and it can hang under an AI Agent on the `ai_tool` connection: WhatsApp, SMS, Email, Showcase,
Contacts, Jeffi Stores, Google Calendar, Gmail, Sheets, HTTP Request, Slack… and **Call Workflow** (another workflow as a
tool).

- **Let the model fill a field.** Any field of a tool node can be "Defined by the model" (✨). That stores
  `{{= $fromAI('city', 'The city the caller named', 'string') }}`. The model fills those values when it calls the tool;
  every other field stays fixed or an expression.
- **What the model sees.** The tool's name is the node name and its description is the node's "Tool description"
  (default: the operation's). Its arguments are the `$fromAI` keys; one the model puts inside an object of its own
  (`contact.phone`) counts as that key, and everything else it sends is dropped.
- **Running it.** The engine runs the node's own executor with those arguments, so a tool gets the node's guards
  (consent, opt-out, DLT, quiet hours, wallet) and nothing else.
- **On a live call.** The call's tool request (`/internal/outreach/calls/[callId]/tools/[tool]`, `runTool`) runs the node
  the same way: a new custom-tool kind `node`, next to today's `http` and `workflow`. "Run in background" stays a
  per-tool switch (the agent says a filler line, and the result is spoken later).
- **Retired.** The 55 `tool.*` types: each becomes an operation of an app node (table in §4).

## 3. The call: Phone Call + AI Agent in a block

| Node | Kind | Holds |
| --- | --- | --- |
| **Phone Call** | main node | Telephony only. Operation Place call (to, caller ID, time limit) or Answer call (in a Phone Call Trigger flow). Sub-inputs: AI Agent (1, required), Speech-to-text (0–1), Text-to-speech (0–1). One output: `{ status: answered / no_answer / busy / voicemail / failed / timeout, durationSec, transcript, summary, output }`. As a **tool** (operations End call, Transfer, Switch language) it controls the live call it is under. |
| **AI Agent** | main node, or sub-node of a Phone Call | Instructions, greeting, language, what it knows (an expression, usually `$('Manual Trigger').item.json`), max tool calls per turn. Sub-inputs: Chat Model (1), Memory (0–1), Tools (any), Structured Output (0–1). On its own it runs on the item (chat, WhatsApp replies); under a Phone Call it is the call's brain. |
| **Chat Model** | sub-node `ai_model` | Model through the AI gateway, effort, reply length. |
| **Memory** | sub-node `ai_memory` | What the agent remembers about this contact across calls and chats. |
| **Structured Output** | sub-node `ai_output` | The fields the conversation must return (name, type, description, allowed values). On a call, these become the Phone Call's `output` (e.g. `outcome`, `callbackAt`, `businessName`, `city`). This replaces outcome exits and the markOutcome / setOutcome tools. |
| **Speech-to-text**, **Text-to-speech** | sub-nodes of a Phone Call | Provider, model, voice, language, speed. Empty fields fall back to Settings › Providers. |

- **Blocks.** A block is a frame on the canvas around nodes. Selecting the frame opens the block's settings (name,
  colour, the fields it pulls up from its nodes); selecting a node inside opens that node's settings. Ungroup removes
  the frame and keeps the nodes. Blocks change nothing at run time. **Showcase call agent** is a saved block in the
  palette: Phone Call + AI Agent + Chat Model + Memory + Structured Output + STT + TTS + its tools.

### Flags

A flag is a fixed choice about the person: any Structured Output field of type text with allowed values, other than
`outcome`. Five are ready-made (`lib/outreach/flags.ts`) and one click in the node: `interest`, `mood`,
`decision_maker`, `objection`, `follow_up`. The Showcase call templates ask for all five.

- **Filled** after an answered call, in the same single gateway request that reads the other fields. A value outside the
  list is dropped.
- **Kept** by `saveCallFlags` on the call (`outreach_calls.flags`) and, as the latest of each, on its contact
  (`outreach_contacts.flags`: value, when, which call), with a `call_flagged` event. A later call replaces only the flags
  it settled. Nothing is kept for a dry run or an unanswered call, and a flag never changes a contact's status, opt-out,
  DND, consent or suppression.
- **Used** in the same run as `{{nodes.<call>.output.interest}}`, and in this or any later run about the contact as
  `{{lead.flags.interest}}` (empty when no call settled it), for example in a Switch.
- **Shown** on the call, the contact and the contacts list, which filters by them.
- **Erased** with the contact ("Delete data").

## 4. The node catalog (about 45 types)

Names follow n8n where n8n has the node.

**Triggers.** Manual Trigger (with its input fields) · Schedule Trigger · Webhook · When Called by Another Workflow ·
Error Trigger · WhatsApp Trigger (message, button reply) · Phone Call Trigger (incoming call) · Jeffi Stores Trigger
(store events) · Lead Trigger (new lead on a list) · Gmail Trigger · Google Calendar Trigger.

**Messaging apps** (all usable as tools):

- **WhatsApp:** Send message (text, image, document, video, audio, buttons), Send template, Send and wait for reply.
  - **Send template** picks from the store's approved **utility** templates. Choosing one shows a field per body
    parameter (`{{1}}`, `{{2}}`…), the header media and the button URL suffix, each fixed, expression or ✨ model.
- **SMS:** Send (DLT template picker, its variables).
- **Send Email.**
- **Slack, Telegram, Discord, Microsoft Teams:** Send message.

**Voice and AI.** Phone Call · AI Agent · Chat Model · Memory · Structured Output · Speech-to-text · Text-to-speech ·
Call Workflow Tool · Basic LLM Chain (write, translate, answer) · Text Classifier (classify, decide yes/no, route to
agent) · Information Extractor (extract, score) · Sentiment Analysis · Summarize · Guardrails (check a message).

**Our apps** (usable as tools):

- **Showcase.**
  - **Site:** Create (from facts: business name, what they do, city, highlights, language; options to write copy, find
    pictures and run the design check), Get (status, preview link), Update (a change request), Publish.
  - Advanced: Write copy, Find pictures, Compose, Design check.
- **Contacts:** Get, Update (details, email), Tag, Add note, Record consent, Opt out, Check reachability (opt-out, DLT,
  quiet hours), Hand to a person, Add to list.
- **Jeffi Stores.**
  - **Order:** Get, Search, Track shipment, Confirm COD.
  - **Product:** Get, Search, Send link.
  - **Checkout:** Get abandoned, Send link.
  - **Payment link:** Create.
  - **Review:** Request, Get status.
  - **Support ticket:** Create.
  - **Store:** Get status (KYB, wallet, setup checklist, plan options); Create owner ticket.
- **Team:** Notify staff, Create task, Send and wait for approval.
- **Google Calendar:** Event (Create, Get, Update, Delete, List); Availability (Find free slots).
- **Gmail:** Message (Send, Reply, Get, Search, Mark read); Label (Add, Remove).
- **Google Sheets:** Append row.
- **HTTP Request.**

**Flow and data** (n8n core names):

- **Flow:** If · Switch · Merge · Loop Over Items · Wait · Execute Workflow · Respond to Webhook · Stop and Error ·
  No Operation / End.
- **Data:** Edit Fields (Set) · Filter · Split Out · Aggregate · Sort · Limit · Remove Duplicates (also across runs:
  "once per contact") · Compare Datasets · Date & Time · Execution Data · Emit Event.
- **Wait:** resume after an interval, at a time, on a webhook call, or on events (WhatsApp reply, incoming call, site
  published, call event). It has one output, whose item says what woke it (`resumedBy`); route on it with a Switch.

**Old type → new node** (the migration map; every old type has exactly one row in code):

| Old | New |
| --- | --- |
| `whatsapp.text`, `whatsapp.media`, `whatsapp.buttons`, `whatsapp.template`, `link.send`, `wait.reply`, `tool.sendWhatsAppTemplate`, `tool.sendLink`, `tool.sendOwnerLink` | WhatsApp |
| `sms.template`, `tool.sendSms`; `email.send`; `message.send` | SMS; Send Email; Switch over channels |
| `call.place`, `call.answer`, `call.last`, `tool.endCall`, `tool.switchLanguage`, `tool.event`, `call.callback`, `wait.call_event` | Phone Call (+ Wait) |
| `agent.voice`, `ai.agent`, `ai.tool_agent`, `ai.respond`, `agent.team` | AI Agent |
| `agent.router`, `ai.classify`, `ai.decide` | Text Classifier |
| `ai.extract`, `ai.score` | Information Extractor |
| `ai.generate`, `ai.translate`, `ai.answer` | Basic LLM Chain |
| `ai.sentiment`, `ai.summarize`, `ai.moderate` | Sentiment Analysis, Summarize, Guardrails |
| `memory.read`, `memory.write` | Memory |
| `tool.markOutcome`, `tool.setOutcome`, `tool.logOutcome`, `tool.scheduleCallback` | Structured Output fields |
| `showcase.*`, `tool.startPreview`, `tool.publishSite`, `tool.getSiteStatus`, `tool.requestChange` | Showcase |
| `contact.*`, `list.add`, `tool.getLead`, `tool.updateLead`, `tool.addDetails`, `tool.setAccountEmail`, `tool.recordConsent` | Contacts |
| `store.*`, `support.ticket`, the store and owner `tool.*` | Jeffi Stores |
| `notify.staff`, `human.task`, `human.approval`, `tool.createStaffTask` | Team |
| `calendar.*`, `tool.calendar.*`; `gmail.*`, `tool.gmail.send`; `sheets.append` | Google Calendar; Gmail; Google Sheets |
| `http.request`, `tool.http`; `tool.workflow`; `tool` | HTTP Request; Call Workflow Tool; the app node of that tool |
| `logic.if`, `logic.switch`, `set`, `data.math`, `data.random`, `data.json`, `data.transform`, `data.validate`, `data.lookup` | If, Switch, Edit Fields (+ expressions), Filter |
| `list.*`, `flow.merge`, `flow.loop`, `flow.dedupe` | Merge, Loop Over Items, Remove Duplicates, Filter, Sort, Limit, Split Out, Aggregate, Compare Datasets |
| `delay`, `flow.wait_until`, `flow.business_hours`, `wait.event`, `wait.any`, `wait.webhook` | Wait |
| `flow.subworkflow`, `flow.for_each_run`, `workflow.return`, `flow.stop`, `end`, `event.emit`, `run.meta`, `webhook.respond` | Execute Workflow, Stop and Error, End, Emit Event, Execution Data, Respond to Webhook |
| `flow.parallel`, `flow.split` | Connect one output to several nodes (runs in parallel); Switch (random) |

**Migration.**

- **Saved graphs.** A saved graph is upgraded when it is loaded and when it is published (old type and config → new type,
  resource, operation and fields).
- **Old executors.** The engine keeps the old executors as aliases until every live workflow is upgraded. A run already
  parked on an old node finishes on it.
- **Templates.** The JSON templates are rewritten in the new nodes.

## 5. Showcase reach-on-call, rebuilt from generic nodes

```
Manual Trigger (business name, phone, category, city, lead source, rating, reviews, years)
 → Remove Duplicates (across runs, key: phone)
 → Contacts: Check reachability → If reachable
 → [Block: Showcase call agent]
      Phone Call: Place call (to {{ $json.phone }})
        ├ AI Agent (instructions, greeting, language, knows {{ $('Manual Trigger').item.json }})
        │   ├ Chat Model · Memory
        │   ├ Structured Output: outcome (interested / not_interested / callback / wrong_number / no_consent),
        │   │   callbackAt, businessName, whatTheyDo, city, email
        │   └ Tools: Contacts: Record consent · Call Workflow Tool "Showcase preview" (background)
        │            · Showcase: Get site · Showcase: Update site · Showcase: Publish site
        │            · Phone Call: End call · Phone Call: Switch language
        ├ Speech-to-text
        └ Text-to-speech
 → Switch on status / output.outcome
     interested     → Execute Workflow "Showcase preview" (skipped if the call already started it)
                    → Wait (WhatsApp reply / site published / 2 days) → Switch → Team: Notify, or retry
     callback       → Wait until {{ $json.output.callbackAt }} → back to the Phone Call
     no answer, busy, voicemail → Edit Fields (count) → If tries left → Wait 3 h → back to the Phone Call
     not interested, wrong number, no consent → End
     failed         → Team: Notify → End

Workflow "Showcase preview" (When Called by Another Workflow: businessName, whatTheyDo, city, phone, name)
 → Showcase: Create site → Showcase: Get site (preview link)
 → WhatsApp: Send template "outreach/preview_ready" ({{1}} = name, {{2}} = business, button = preview link)
```

The call's facts win over the run inputs: the Structured Output carries what the caller said, and the site is built
from `$json.output`, falling back to the trigger's fields only where the call said nothing.

## 5a. Editor

- **Palette, as n8n.** Search, then category (AI, App actions, Data transformation, Flow, Core, Human in the loop,
  Triggers), then app, then its actions.
- **Node panel.** Input | parameters | output, as today's NDV. Parameters start with Resource and Operation; every field
  has the Fixed / Expression switch, and under an agent the ✨ "Defined by the model" switch.
- **Template picker.** Lists the approved utility templates, then shows their parameters.
- **Canvas.** Sub-nodes sit under their parent with labelled connectors (Chat Model, Memory, Tool, Output, STT, TTS), as
  n8n draws them. Blocks are frames.

## 6. Work packages

WP0 lands first; WP1 to WP5 then run in parallel; WP6 and WP7 come last.

| WP | Scope | Files (each session owns only these) |
| --- | --- | --- |
| **WP0** (done) | The node model above; `$fromAI()` (`expr/from-ai.ts`) and `$('Name')` in `expr/`; the node-as-tool runner (`node-tool-spec.ts` builds the agent-side spec, `node-tool.ts` runs the node's executor with the model's arguments; custom kind `node` in `agent/custom-tools.ts`, listed by `attach.ts compileCallAgent`); `migrate/index.ts` (`upgradeGraph`, run when the editor loads a draft and on publish) with one empty table per family; per-family executor tables `nodes/registry-<family>.ts` and fixture tables `tests/lib/outreach/workflows/fixtures/<family>.ts`; validation of tool attachments. | done |
| **WP1** | Messaging apps: WhatsApp (with the template picker's options endpoint and the variable fields), SMS, Send Email, Slack, Telegram, Discord, Teams; their migrations and fixtures. | `node-manifest/messages.ts`, `node-manifest/integration.ts`, `nodes/wa-send.ts`, `nodes/messages.ts`, `nodes/channels.ts`, `migrate/messaging.ts`, `nodes/registry-messaging.ts`, `fixtures/messaging.ts` |
| **WP2** | Voice and AI: Phone Call (output item, call-control tool operations), AI Agent (standalone and under a call), Chat Model, Memory, Structured Output, STT, TTS, Call Workflow Tool, the LLM chain nodes; the call's outcome from Structured Output. | `node-manifest/{voice,ai,memory,attach}.ts`, `nodes/{voice,agents,ai*,call-steps,memory,classify}.ts`, `migrate/ai-voice.ts`, `nodes/registry-ai-voice.ts`, `fixtures/ai-voice.ts` |
| **WP3** | Our apps: Showcase, Contacts, Jeffi Stores, Team. | `node-manifest/{showcase,contact,store,people,lists}.ts`, `nodes/{showcase,contact*,store-*,people,human-task,consent*}.ts`, `migrate/apps.ts`, `nodes/registry-apps.ts`, `fixtures/apps.ts` |
| **WP4** | Core: triggers (per-app), If, Switch, Merge, Edit Fields, Filter, Loop, Split Out, Aggregate, Sort, Limit, Remove Duplicates, Compare, Date & Time, Wait (single output with `resumedBy`), Execute Workflow, Respond to Webhook, Stop and Error, End, Execution Data, Emit Event, HTTP Request; Google Calendar, Gmail, Sheets as resource/operation nodes. | `node-manifest/{triggers,logic,flow,data,wait,webhook,parallel,run-meta,google,callable,connectors,inbound}.ts` and their `nodes/` files, `migrate/core.ts`, `nodes/registry-core.ts`, `fixtures/core.ts` |
| **WP5** | Editor: palette (app → actions), parameter form from resources/operations/`showIf`, Fixed / Expression / ✨ model switches, resource locator, the template picker, sub-node connectors drawn as n8n, blocks as frames. | `components/outreach/workflows/**` |
| **WP6** | Templates: Showcase reach-on-call, callback, short calls, Showcase WhatsApp and the "Showcase preview" sub-workflow first; then the other 29. | `lib/outreach/workflows/templates/**`, `template-setup.ts`, `templates.ts` |
| **WP7** | End to end on `jeffi_test` with the call simulator and captured WhatsApp: the Showcase run (caller says Whitefield → site and template say Whitefield), the editor in the browser, the conformance suite, then push. | main session |

Rules for every session:

- **Branch and git.** Own worktree, commit to its own branch, no push or PR; the main session merges.
- **No checks.** No builds, tests, tsc or lint (the main session runs every check once at the end); no prettier; no
  `graphify update`.
- **Agents.** At most one subagent.
- **n8n.** Read its source for design only; write our own code.
- **Shared files.** Register executors only in your `nodes/registry-<family>.ts`, fixtures only in your
  `tests/lib/outreach/workflows/fixtures/<family>.ts`, upgrades only in your `migrate/<family>.ts`; put new node types in
  your own `node-manifest/` files. Don't edit `nodes/index.ts`, `node-manifest.ts`, `node-fixtures.ts`, the WP0 files or
  the translation catalogs (labels fall back to the manifest). The workflows options route
  (`app/api/(admin)/admin/ecom/outreach/workflows/options/route.ts`) belongs to WP1.
- **Old types** stay in the manifest with `deprecated: { replacedBy }` and keep their executors; their upgrade goes in
  `migrate/<family>.ts`.
- **Style.** No emoji in code or UI copy; terse comments; the repo is unformatted (no formatter).

## 7. Next stage (not in this plan)

A team communication hub in the controller for developers and staff, planned after this lands:

- chat with media;
- a Google account connection;
- scheduling and linking meetings;
- tasks and to-dos.
