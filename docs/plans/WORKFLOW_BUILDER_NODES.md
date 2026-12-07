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

A builder is a box around nodes that make one thing, drawn as one composite node with its inner nodes inside.

- Stored like sticky notes: `graph.groups?: NodeGroup[]`, each `{ id, label?, nodes: string[] }`. Layout only. `store.ts` cleans it (unknown members dropped, empty groups dropped, a node in one group at most). The zod schema bounds it.
- The box is not stored. The canvas draws it around its members' bounding box.
- Run time: the engine, validator and dry run never read `groups`. The inner nodes are ordinary nodes joined by ordinary edges, so a builder "expands" by doing nothing. It is one engine path with no special case. `expandBuilders` (builders.ts) is the explicit form: it returns the graph without groups.
- Palette, section "Builders":
  - "AI call" builds Call + Speech-to-text + AI Agent + Text-to-speech, wired, in a new builder.
  - "AI answer" does the same around Answer call.
  - The recipes live in `BUILDERS` (builders.ts), which the editor and Ask AI share.
- Editing in place: clicking an inner node opens its Inspector as usual. Dropping a palette item inside a box adds it to that builder. A dropped sub-node with a free matching slot on the builder's call or agent is attached to it.
- Group: select nodes and press Ctrl/Cmd+G (or the toolbar Group button).
  - If a selected node is already in a builder, the others join that builder.
  - Otherwise a new builder is created.
  - A selected sub-node brings its parent's attached sub-nodes with it, so a call is never split from its agent.
- Ungroup: Ctrl/Cmd+Shift+G, or the box's Ungroup button. The box goes and the nodes stay where they are.
- Remove one node: the Inspector's "Take out" (a main node leaves with what is attached to it).
- Delete: deleting the box deletes the builder and its inner nodes, like any node. Undo brings them back.
- Moving: only the box's header takes the pointer; dragging it moves every inner node, and clicks on the body reach the nodes and the canvas. Dragging an inner node outside the box grows the box, and the node stays a member.
- Copy and paste keep a builder when all of its nodes are copied. Export and import keep builders too.
- Ask AI: the `group` op (`{op:'group', nodes, label?}`), `ungroup` (`{op:'ungroup', group}`) and `addBuilder` (`{op:'addBuilder', builder, after?}`); the prompt lists the builders and the graph's current ones. Sub-node attach kinds now include `stt` and `tts`.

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
