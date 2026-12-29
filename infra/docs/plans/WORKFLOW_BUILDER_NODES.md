# Workflow calls: Call, AI Agent, speech nodes and builders

Status: built December 2026 on `claude/call-decompose-235b88`. Follows `WORKFLOW_ASYNC_TOOLS_AND_CALL_EVENTS.md` and `WORKFLOW_CALL_AGENT_TOOLS.md`.

## Why

A workflow call was one node that did everything: it dialled, held the agent's prompt, context and language, and voice-service picked the speech engines from Settings › Providers. The founder wants full decomposition: telephony, the agent loop, speech-to-text and text-to-speech as separate nodes. Each should be usable on its own and shown together as one box. The Showcase templates also looked like they had loose nodes. That was a canvas bug: the compact agent card never drew its tool slot, so every tool → agent edge was invisible.

## 1. The nodes

| Type | Name | Kind | Holds |
| --- | --- | --- | --- |
| `call.place` | Call | main node | Telephony only: `to`, exits (classic or outcomes), `timeoutMinutes`, `callbackWorkflowId`. Slots: `agent` 1, `stt` 1, `tts` 1. |
| `call.answer` | Answer call | main node | The same telephony for an inbound call (`callId`). Same slots. |
| `agent.voice` | AI Agent | sub-node `agent` → a call | The listen → think → act loop: agent (skill), instruction (prompt), greeting, language, what it knows (`context`), agent inputs, model, effort, reply length, memory, tool calls per turn. Slot: `tool` (any number). |
| `voice.stt` | Speech-to-text | sub-node `stt` → a call | Provider (auto, Sarvam, Azure), language, model, mode. |
| `voice.tts` | Text-to-speech | sub-node `tts` → a call | Provider, voice, language, model, speed. |
| `tool.*` | Tools | sub-node `tool` → an agent | Unchanged. |

- Edge kinds are `main`, `agent`, `tool`, `stt` and `tts` (`EDGE_KINDS`). A sub-node edge runs from the sub-node to its parent, with `fromPort` set to the kind.
- Every part is in the palette on its own. A Call with no AI Agent attached is refused by validation ("Attach an AI Agent"), unless it still holds a legacy `skillId`.
- STT and TTS are optional. Without them, voice-service uses Settings › Providers as before. With them, their non-empty fields override the settings for that call only.
- Older graphs keep working. A call's legacy `skillId`, `context`, `language`, `instruction` and `inputs` are still read when no attached agent sets them (`bindCall` in `nodes/voice.ts`). The editor stops showing those fields on the call.

### Memory

On the AI Agent, `memory` takes one of three values:
- `contact` (default): today's behaviour. The prompt carries what earlier calls learnt (the `addDetails` brief, "continuing").
- `none`: every call starts fresh.
- `workflow`: also reads the workflow memory named in `memoryKey`, the same store as Read memory and Write memory, and appends the call summary to it when the call ends.

## 2. From node to call

1. `compileCallAgent` (attach.ts) compiles the agent into an `AgentAttachment`. Added to it: `llm {model, effort, maxTokens}`, `memory`, `memoryKey`, and the rendered `context` and `inputs`.
2. `compileCallSpeech` compiles the call's `stt` and `tts` sub-nodes into `CallSpeech {stt?, tts?}`.
3. `bindCall` (nodes/voice.ts, shared by call.place and call.answer) lays the agent's fields over the call's legacy fields, then reads the workflow memory. The job context gets `agent` (minus `context` and `inputs`, which go into facts and job inputs) and `speech`.
4. `buildVoiceSession` adds `speech` and `llm` to the `CallSession`. A TTS voice replaces `persona.voiceId`. Memory `none` empties the known brief and the continuing flag.
5. voice-service (`pipeline.py`, `speech.py`) reads `session.extra('speech')` and `session.extra('llm')`:
   - `build_stt`/`build_tts` take the overrides (provider first in the engine order, model, mode, voice, pace, language). The other engine is still the fallback.
   - The LLM model is taken only from an allowlist (`LLM_MODELS` in `config.py`), else the default. Effort must be low, medium or high. Max tokens is clamped to 100–1000.
   - The call still goes through the AI gateway client (`build_llm_client`).

## 3. Builders

A builder is a group of nodes that make one thing: separate nodes, connected by their own edges, inside one frame that can be grouped and ungrouped.

### Stored

`graph.groups?: NodeGroup[]`, like sticky notes: layout and editing only.

| Field | Meaning |
| --- | --- |
| `id`, `nodes` | The group and its member node ids. |
| `label?` | Its name (80 characters). |
| `description?` | What it is for (300 characters). |
| `color?` | `violet` (default), `blue`, `emerald`, `amber`, `rose` or `slate`. |
| `preset?` | The recipe it was made from (a key of `BUILDERS`). |
| `exposed?` | At most 12 `{ node, field, label? }`: the builder's own settings. Each reads and writes that member's parameter; nothing is copied. |

- `store.ts` cleans it (`cleanGroups`): unknown members and empty groups dropped, a node in one group at most, unknown colours and presets dropped, and a setting kept only when its node is a member and the field is in that node type's spec. The route's zod schema bounds the list.
- A node that leaves a builder takes its settings with it. Undo, export and import keep every field. Copy and paste (when all of its nodes are copied) do too, with the settings pointing at the pasted nodes.
- Run time: the engine, validator and dry run never read `groups`. The inner nodes are ordinary nodes joined by ordinary edges, so a builder "expands" by doing nothing. `expandBuilders` (builders.ts) is the explicit form: it returns the graph without groups.

### On the canvas

- The frame is not stored: it is drawn around the members' bounding box. Expanded, it has a dashed border, a light fill in its colour and a header bar; the node cards inside stay separate, with their agent, tool and speech edges visible. Collapsed (a view choice, not saved) it is one card with the node count and run status.
- A card with more than six exits (a Call with outcomes) shows five, wired ones first, and one "+N more exits" row (`foldPorts`, canvas/layout.ts). Folded exits keep their edges on that row; opening it shows every exit and lets one be connected. Not stored, and not specific to builders.
- Only the header takes the pointer, so the canvas still drags from inside a frame. Dragging the header moves every inner node. Dragging an inner node out grows the frame, and the node stays a member.

### Selecting

- A builder (its header, a click inside its frame, or its collapsed card) opens the Builder panel (`BuilderPanel.tsx`): name, description, colour; its settings, each drawn with the Inspector's field control and the node's name beside it; "Add setting" (a node, then one of its fields) and remove; the list of its nodes (a click selects one); Collapse or Expand, Ungroup, Delete.
- A node inside a builder opens its own Inspector, with an "In builder" chip that selects the builder, and "Take out".

### Palette

Section "Builders"; the recipes live in `BUILDERS` (builders.ts), which the editor and Ask AI share. Each sets `label`, `preset` and its default `exposed` settings.

| Recipe | Nodes | Settings shown |
| --- | --- | --- |
| `builder.call` AI call | Call, Speech-to-text, AI Agent, Text-to-speech | To; agent, instruction, greeting, language; voice |
| `builder.answer` AI answer | The same around Answer call | Agent, instruction, greeting, language; voice |
| `builder.showcase` Showcase site | The five site steps (section 7) | Business name, what they do, city, language; style, time limit |
| `builder.showcase_agent` Showcase agent | Call with outcome exits (`interested`, `published`, `callback`, `not_interested`, `wrong_number`, `no_consent`), Speech-to-text, AI Agent with the `showcase-offer` skill, Text-to-speech, and a `tool.<name>` sub-node each for `recordConsent`, `startPreview`, `addDetails`, `setAccountEmail`, `requestChange`, `getSiteStatus`, `publishSite`, `scheduleCallback`, `markOutcome`, `switchLanguage` | To; greeting, instruction, language; voice |

A recipe names the skill by slug; the editor and Ask AI put in this install's id, or leave it empty (the validator then asks for an agent).

### Editing

- Dropping a palette item inside a frame adds it to that builder. A dropped sub-node with a free matching slot on the builder's call or agent is attached to it.
- Group: select nodes and press Ctrl/Cmd+G (or the toolbar Group button).
  - If a selected node is already in a builder, the others join that builder.
  - Otherwise a new builder is created.
  - A selected sub-node brings its parent's attached sub-nodes with it, so a call is never split from its agent.
- Group call parts: for graphs drawn before builders. The toolbar button, or the suggestion under the issues, frames every call that has parts attached and nothing of it in a builder, one builder each, as one undo step (`groupCallParts`). The preset is `builder.showcase_agent` when the agent has the `showcase-offer` skill, else `builder.call` or `builder.answer`; the label is the call's name; the settings are the recipe's. Nothing is grouped on load.
- Ungroup: Ctrl/Cmd+Shift+G, the header's button or the panel's. The frame goes and the nodes stay where they are.
- Remove one node: the Inspector's "Take out" (a main node leaves with what is attached to it).
- Delete: asks whether to keep the nodes or delete them with the builder. Undo brings them back.
- Ask AI: the `group` op (`{op:'group', nodes, label?, description?}`), `ungroup` (`{op:'ungroup', group}`) and `addBuilder` (`{op:'addBuilder', builder, after?}`); the prompt lists the builders and the graph's current ones. Sub-node attach kinds include `stt` and `tts`.

## 4. Validation

- New error, "This node is not connected to anything", for any node with no edge at all, the trigger included. Exception: a graph with a single node (a fresh workflow with only its trigger).
- New error on a call with neither an attached AI Agent nor a legacy agent: "Attach an AI Agent".
- `stt` and `tts` sub-nodes follow the existing sub-node rules: kind must match, one per call, one parent each, "Attach this to a call".

## 5. Templates

The four Showcase call templates (`showcase-call`, `showcase-short-calls`, `showcase-callback`, `inbound-call-router`) and `hot-lead-routing` are rebuilt on these nodes:
- each call is a builder holding Call, Speech-to-text, AI Agent, Text-to-speech and the agent's tools;
- the call's conversation fields moved to its agent;
- STT and TTS are left on auto, so the program's Providers settings still apply;
- every node is connected.

`npm test` checks all templates against the validator, which includes the new orphan rule.

## 6. Canvas fix

`WfNode` now draws slot handles on sub-node cards that take sub-nodes, so the AI Agent shows its Tools slot. Tool → agent edges were stored but never drawn. They now show on the editor and on the run page.

## 7. Showcase site builder

`showcase.build` was one node that did the whole site build. It is now five step nodes, grouped by the `builder.showcase` ("Showcase site") builder; the palette's Builders section drops them wired in a row.

| Type | Name | Exits | Reads | Saves / puts out |
| --- | --- | --- | --- | --- |
| `showcase.facts` | Business facts | `ok`, `failed` | Business details (default the trigger's inputs), listing numbers from the trigger, else the contact | Draft site, brief and facts on the contact. Output `siteId`, `kind`, `whatTheyDo`, `language`, `ready`, `missing`. `failed` (`brief_incomplete`) when the brief does not say what they do. Does not start the design. |
| `showcase.copy` | Write copy | `ok`, `failed` | The saved brief; `whatTheyDo` and `language` default to the previous step's output (`{{json.kind}}`, `{{json.language}}`) | Tagline, story, services, numbers on the site (photos left to the next step). Output `siteId`, `tagline`, `about`, `services`. `failed` with `no_site` when there is no draft. |
| `showcase.pictures` | Find pictures | `ok`, `failed` | The brief and the contact's category and city | Stock photos, all places at once, awaited for 6 s at most; a place left empty gets a made picture (40 s at most, side by side), else another stock photo, in the background. Every picture is saved as it lands, and an open preview shows it. Output `siteId`, `pictures` (so far), `warning`. **No pictures never stops the link**: exit `ok` with `warning: no_pictures` and a warning in the run log when none is coming either. `failed` only without a site. |
| `showcase.compose` | Compose site | `ok`, `failed` | The brief; optional `style` (look) and `timeoutMinutes` | Starts the studio's design (planning, sections, generation: `build/run.ts`) and waits for `site.ready`. A design that fails or times out still exits `ok` with `design: sketch` and a `warning`; `failed` only for `brief_incomplete`, `not_started` or no site. |
| `showcase.qa` | Design QA | `ok`, `failed` | The built page | The no-AI design checks (`checkPage`): safe fixes go onto the site. Output `checked`, `found`, `fixed`, `left`. No built page is `checked: false`, not an error. |

`showcase.preview`, `showcase.publish` and `showcase.change` stay as separate steps.

- Each step reads from the contact (the brief and facts the earlier steps saved) and records its result in `outreach_contacts.extra.steps.<step>` (`{at, ok, ...}`, `build/steps.ts`), so one step can run again alone. Defaults of the form `{{json.*}}` read the previous node's output.
- The design itself stays one background run (`build/run.ts`), as before; Compose is the step that starts it and waits. The run still does the deterministic QA at its end (call-driven builds have no QA node), and the Design QA step runs the same checks again alone, which finds nothing when the page is already clean.
- Build code added: `mergeBrief` takes `hold` (save the brief, never start a run) and `sketch: false`; `fillSketch` takes `photos: false`; `findPhotos` awaits what `fillSketch` starts in the background; `checkPage` is the QA block lifted out of `runOnce`.

### Old `showcase.build`: kept as an alias

Chosen over migrating on load: saved and published workflows keep running with no rewrite, and nothing has to touch graph versions. The node's executor is unchanged (one `mergeBrief` call, which already does the facts, the sketch copy, the background photos, the design and the QA); it only shares its helpers with the steps. It stays in the palette and the Ask AI catalogue, and its ports (`ready`, `failed`) are unchanged. New graphs should use the builder.

### Templates

`showcase-call`, `showcase-short-calls` and `showcase-whatsapp` replace their Build node with the builder (`site_facts` → `site_copy` → `site_pictures` → `site_compose` → `site_qa`): what fed the old node feeds Business facts, Design QA's `ok` feeds what followed it, and every step's `failed` goes to the old node's failure path. The retry setting moved onto Business facts and Compose. `showcase-callback` keeps no builder: the lead already has a site by then, and rerunning Facts and Copy would overwrite it. Nodes right of the builder moved to make room; no box covers a node outside it.
