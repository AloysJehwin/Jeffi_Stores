# Workflows: full n8n parity (items engine, JS expressions, core nodes, full-screen node view)

Started 2026-12-12. Supersedes the "Skip" rows of [WORKFLOWS_N8N_PARITY.md](WORKFLOWS_N8N_PARITY.md) (items model, item pairing, Form trigger, Code node).

## Licence

n8n is under the Sustainable Use License, which bars use inside a commercial product, and this repository is mirrored publicly (Jeffi-ERP OSS). **Nothing is copied from n8n's source.** Behaviour, parameter names and shapes follow n8n's public documentation so that workflows exported from n8n import and run here.

## Decisions

| Topic | Decision |
|---|---|
| Two engines | `graph.engine = 'items'` runs on the items engine (`items/engine.ts`); graphs without it keep the run engine (one subject, one cursor). New workflows are items workflows. The founder's existing drafts keep running unchanged. |
| Items | Every connection carries `Item[]` (`{ json, binary?, pairedItem? }`). A node runs once per execution with all its input items, n8n style. Output: `Item[][]`, one array per output slot. Empty slot: that branch stops (unless the node's "Always output data" is on). |
| Order | n8n v1 order: depth-first, a branch finishes before the next one starts; children of one output start top to bottom. Multi-input nodes (Merge, Compare Datasets) wait for every input; when nothing else can run they run with what they have. |
| Parameters | n8n shapes (`assignments`, `conditions`, `options`, `fixedCollection.values[]`). A string starting with `=` is an expression; `{{ … }}` segments are JavaScript. Legacy `{{path}}` / `{{= jsonata }}` still render in the old nodes. |
| Expressions | QuickJS (WASM) sandbox, no I/O, memory and time capped. `$json $binary $input $('Node') $node $items() $now $today DateTime Duration Interval $workflow $execution $runIndex $itemIndex $prevNode $vars $jmespath $if $ifEmpty $min $max` plus n8n's data-transformation functions on strings, numbers, arrays, objects and dates. Luxon runs on the host; the sandbox holds handles. |
| Code node | JavaScript in the same sandbox, "Run once for all items" / "Run once for each item", `console.log` captured, `await` allowed (no network: use HTTP Request). Python is not offered. |
| Old nodes | Every existing node type also works in items workflows through an adapter: it runs once per item with `$json` = that item; its exit picks the output slot; its output becomes the item. Waiting nodes park the run per item; what such a node has started (its call, its agents, its approvals so far) stays with the run until it goes on, and each item of a list, and each pass of a loop, gets its own. Recipient = the node's `to`, else the item's `phone`, else the run's subject. Compliance guards (opt-out, consent, DLT, quiet hours, test numbers, dry runs) are unchanged. |
| Credentials | No secret is typed in the UI. HTTP Request, Crypto HMAC/sign, JWT read a **connection** or a **platform secret by name**. |
| Not offered | Execute Command, SSH, FTP, Read/Write Files from Disk, database nodes, n8n API node, Python Code: unsafe on a shared platform. The HTTP Request node covers SaaS APIs without a dedicated node. |

## Contracts (code)

- `items/types.ts`: `Item`, `NodeRun`, `RunData`, `ItemsContext`, `ItemsResult`, `ItemsNodeExecutor`.
- `items/util.ts`: dotted paths (`getPath`, `setPath`, `deletePath`), `toItems`, `derive`, `fieldList`, `sameValue`, `deepMerge`.
- `items/params.ts`: `rawParam`, `specDefault`, `isExpression`.
- Node specs: `node-manifest/core-*.ts`, entries with `items: true`, `n8nType`, `group`, `inputs` (multi-input), `ports` (outputs).
- Executors: `items/nodes/*.ts`, each exporting `Record<string, ItemsNodeExecutor>`; `items/nodes/index.ts` joins them.
- `ctx.param(name, itemIndex, fallback)` evaluates expressions for that item; `ctx.inputs[slot]` are the items; return `{ kind: 'output', outputs }`.
- Errors: throw `new NodeError(message, { description, itemIndex })` (`items/errors.ts`); the engine applies the node's `onError` setting (stop / continue / error output) and retries.

## Core nodes (type → n8n type)

Triggers: `core.manualTrigger`, `core.scheduleTrigger`, `core.webhook`, `core.formTrigger`, `core.executeWorkflowTrigger`, `core.errorTrigger`. The app triggers (message, call, event, list, calendar, Gmail) run through the adapter; a graph may hold several triggers, and each run starts at the one that fired.

Flow: `core.if`, `core.filter`, `core.switch`, `core.merge`, `core.splitInBatches` (Loop Over Items), `core.wait`, `core.stopAndError`, `core.noOp`, `core.executeWorkflow`, `core.respondToWebhook`, `core.executionData`, `core.compareDatasets`, `core.form` (Next Form Page / Form Ending after "On form submission"; the browser follows the run from page to page).

Forms: `/form/<path>` and `/form-test/<path>` serve a Form Trigger; `/form-waiting/<token>` (`$execution.resumeFormUrl`) serves a Wait on form submitted or a Form page, once per token.

Data: `core.set` (Edit Fields), `core.renameKeys`, `core.splitOut`, `core.aggregate`, `core.summarize`, `core.sort`, `core.limit`, `core.removeDuplicates`, `core.dateTime`, `core.crypto`, `core.html`, `core.xml`, `core.markdown`, `core.jwt`.

Files: `core.convertToFile`, `core.extractFromFile`, `core.compression`, `core.editImage`.

Core: `core.code`, `core.httpRequest`, `core.graphql`, `core.rssFeedRead`, `core.emailSend`, `core.debugHelper`.

App nodes: everything in the existing manifest (WhatsApp, SMS, email, calls, AI agent and chains, Showcase, store, calendar, Gmail, Sheets, Slack, Discord, Teams, Telegram, contacts, lists, human tasks, support) through the adapter, plus items-native wrappers where per-item semantics matter (send to each item's phone).

## Editor

- **Node view (NDV)**: full screen over the canvas. Left: input (parent picker, Schema / Table / JSON, drag a field into a parameter → `{{ $json.field }}`). Centre: node header, Parameters | Settings tabs, "Execute step". Right: output (output slot picker, run picker, Schema / Table / JSON / Binary, item count, pin, edit). Esc or "Back to canvas" closes.
- **Expressions**: fixed / expression toggle per parameter, inline result preview for the current item, full expression editor with variable picker.
- **Canvas**: item counts on connections after a run, Merge input handles, error output handle, "Execute workflow", per-node "Execute step", pinned-data badge, disabled nodes.
- **Executions**: run data per node and run; re-run from a node; debug in editor (load an execution's data into the canvas).
- **Import**: paste or upload n8n workflow JSON → mapped to core nodes (by `n8nType`), unknown nodes kept as disabled No-Ops with a note.

## Phases

1. Foundations: types, util, expression engine, items engine, adapter, executors for every core node, API (execute workflow / step, expression preview), tests.
2. Editor: full-screen NDV, expression editor, canvas changes, n8n import.
3. App nodes per item: recipient per item, Showcase build, calls, messages end to end in dry and test runs.
4. Hardening: repeated browser runs of real workflows, performance (10k items), limits, docs.

## Test plan

- Unit: every core node (options included), expression functions, engine order (branches, merge wait, loop, errors, retries, always-output, execute-once, pinned data, partial run).
- DB tier: an items run parks on Wait and resumes; webhook → respond; sub-workflow; error workflow.
- Browser: build each sample workflow in the editor, execute, inspect the node view, change parameters, run again.

## Status (2026-12-12)

Phases 1 and 2 are built and tested. Phase 3 covers WhatsApp, SMS and Showcase in dry and test runs, with recipients per item. Phase 4 is in progress.

- Unit: workflow suites pass, 263 files and 5,469 tests; the controller DB tier passes (22 files, 828 tests).
- API scenarios (local, dry):
  - webhook test/production;
  - form trigger, multi-page form and form ending;
  - Wait on webhook and on form;
  - sub-workflow and error workflow;
  - Merge and static data;
  - pinned data, n8n import/export and publish validation;
  - app nodes per item.
- Browser: node view layout, execute step, settings, If branches, palette groups, n8n file import; Duplicate Item on the
  Settings tab, TOTP errors, RSS Feed Trigger poll times.

Also built: RSS Feed Trigger (poll times in `workflow_schedules` with `spec.poll = 'rss'`; the first poll only notes the time,
later polls start one run with the entries since, kept in node static data), TOTP (RFC 6238; the key is a platform secret named
on the node), and node settings shown on the Settings tab (`FieldSpec.nodeSetting`, n8n `isNodeSetting`).

Chat Trigger (`core.chatTrigger`, n8n `@n8n/n8n-nodes-langchain.chatTrigger`): the editor's chat panel runs the draft from it
(Execute workflow opens the chat when it is the only trigger); when public and active, `/chat/<workflowId>/<nodeId>` serves the
hosted page (one nonce script, its own CSP) and takes `{ action, sessionId, chatInput }` from embedded widgets, answering with
the last node's first item or a Respond to Webhook node. API (17) and browser (18) scenarios pass.
