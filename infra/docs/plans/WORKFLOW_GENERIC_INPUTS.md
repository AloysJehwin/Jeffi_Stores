# Generic workflow inputs: design and build plan

Status: approved design, 2026-12-04. Scope: `controller-service` workflows (outreach scope). All paths are relative to
`controller-service/` unless they start with `infra/shared/`, `infra/docs/` or `../`.

## 0. Goal and boundary

A workflow is a general engine like n8n:

- **Inputs:** the trigger declares the workflow's inputs. A test or an execution asks for exactly those fields, typed in freely.
- **Parameters:** each node has parameters. A parameter is a fixed value or an expression over the input and the outputs of earlier nodes.
- **The phone:** the number a node reaches is a parameter. The compliance guards (opt-out, suppression, consent, DND, quiet hours, test numbers, caps, the WhatsApp window and template rules) run against that number.
- **Store data:** nothing in the engine, the test form, executions or validation reads tenants, owners, store records or `workflows.audience`.
  - Lists, store events and platform events stay available as optional sources. Each produces plain input rows.
  - Store and owner tools stay available as nodes the author adds on purpose.

Root causes being fixed (audits, 2026-12-04):

- **Test fields are guessed from the audience.** `requiredRunInputs` (`src/lib/outreach/workflows/runs.ts:575-627`) builds them from it, and "Store owners" gives the tenant/owner pickers (`trigger-inputs.ts:56-61`, `executions/InputsGrid.tsx:44-55`).
- **A typed store name is refused.** It goes through `resolveTenantRef` (`src/lib/outreach/owners/contacts.ts:26-42`).
- **Extra fields never reach the voice agent.**
  - `agentInputs` keeps only the inputs the agent declares (`nodes/shared.ts:121-135`).
  - The prompt reads only contact columns (`agent/runtime.ts:144-161`).
  - The call node's `instruction` is never read (`nodes/voice.ts:112-166`).
- **`call.place` with `showcase-offer` cannot create a job.** The agent declares no `role: contact` input (`agent/jobs.ts:97-98`).
- **Tests and dry runs overwrite real leads.** `upsertWorkflowContact` runs during validation, and for dry runs too (`execution-rows.ts:49-61`, `runs.ts:128-150`).
- **The test-number gate never runs.** Executions start with `source: 'manual'` (`runs.ts:199-202`, `executions.ts:259`).
- **Repeating a test with the same phone is skipped** while the first run waits (`database/indexes.sql:41`).
- **Control heights are uneven:**
  - native `<select>` with `inputCls`, about 38px;
  - `!h-7` buttons, 28px;
  - pill groups, 20-26px;
  - `IconButton size="sm"`, 28px.

## 1. Data model

### 1.1 Input schema (on the trigger node, versioned with the graph)

The schema is stored in the trigger node's `config`, so it lives in `workflows.draft_graph` and `workflow_versions.graph`. **No new table and no new column.**

```ts
// src/lib/outreach/workflows/inputs.ts (browser-safe: no server imports)
export const INPUT_FIELD_TYPES = ['text', 'long_text', 'number', 'phone', 'email', 'url', 'select', 'boolean', 'date', 'json'] as const
export type InputFieldType = (typeof INPUT_FIELD_TYPES)[number]
export interface WorkflowInput {
  name: string                    // INPUT_NAME, unique in the schema; the key in the input item
  label?: string                  // shown in forms; falls back to a humanised name
  type: InputFieldType
  required?: boolean
  description?: string            // ≤ 200 chars, shown under the field
  example?: string                // placeholder; also prefills a new test row
  options?: string[]              // type 'select' only, 1..50 values
  default?: string | number | boolean
}
export const INPUT_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/
/** Triggers whose inputs the author edits. trigger.event has a fixed schema per event (eventInputs). */
export const SCHEMA_TRIGGERS = ['trigger.manual', 'trigger.webhook', 'trigger.workflow', 'trigger.list'] as const
export interface TriggerInputConfig { inputs?: WorkflowInput[]; subject?: string; sample?: Record<string, unknown>[] }
export function parseInputs(raw: unknown): WorkflowInput[]            // tolerant; legacy callable types text|number|boolean|json map 1:1
export function workflowInputs(graph: WorkflowGraph): WorkflowInput[] // trigger.config.inputs; trigger.event → eventInputs(event);
                                                                      // none declared → suggestInputs(graph) (legacy fallback, §7)
export function suggestInputs(graph: WorkflowGraph): WorkflowInput[]  // phone (required) when a channel node exists, plus every
                                                                      // {{input.x}} / {{trigger.data.x}} / {{contact.x}} path used (optional text)
export function subjectInput(graph: WorkflowGraph): string | null     // config.subject if it names a phone input, else the first phone input, else null
export interface FieldProblem { field: string; message: string }
export function coerceValue(input: WorkflowInput, v: unknown): { value?: unknown; error?: string }
export function coerceRow(inputs: WorkflowInput[], row: Record<string, unknown>): { data: Record<string, unknown>; problems: FieldProblem[] }
export function exampleRow(inputs: WorkflowInput[]): Record<string, unknown>
export const humanize = (name: string): string                        // 'google_rating' → 'Google rating'
```

How `coerceValue` treats each type:

| Type | Accepted / stored as | Error message |
|---|---|---|
| `text` | trimmed string | — |
| `long_text` | trimmed string | — |
| `number` | `Number(v)` | `"must be a number"` |
| `phone` | `normalizePhone` (`src/lib/outreach/phone.ts`), stored as the normalised `+91…` | `"not a valid Indian mobile number"` |
| `email` | `/^[^\s@]+@[^\s@]+\.[^\s@]+$/` | — |
| `url` | `new URL()` with http(s) | — |
| `select` | one of `options` | — |
| `boolean` | `true/false/yes/no/1/0`, any case | — |
| `date` | `YYYY-MM-DD` | — |
| `json` | an object or array, or a string that parses to one | — |

`coerceRow` behaves as follows:
- An empty value (`''`, null, undefined) on a required input is a problem: `"is required"`.
- An empty value on an optional input is left out of `data`. If the input has a `default`, the default is used instead.
- **Keys not in the schema are kept** (strings trimmed), so an input item is n8n's "accept all data" plus typed fields.

### 1.2 The input item a run carries

A run's input is the coerced row, `run.context.trigger.data`, stored as-is. The audit-era stripping of contact fields (`executions.ts:75, 293-294`) is removed. Example run for the Showcase call:

```json
{ "trigger": { "kind": "trigger.manual", "data": {
  "business_name": "Sri Ganesh Sweets", "phone": "+919000000012", "category": "Sweet shop", "source": "google_maps",
  "google_rating": 4.6, "review_count": 312, "years_running": 12, "city": "Madurai" } },
  "vars": {}, "nodes": {}, "prev": null }
```

### 1.3 Expressions (one syntax, two forms; already implemented by `template.ts` + `expr/`)

There are two forms:
- `{{path}}` is a plain lookup.
- `{{= jsonata }}` is JSONata. A whole-field expression keeps its type.

The scope (`engine/state.ts` `scopeOf`; JSONata `SCOPE_NAMES` in `expr/index.ts`) is:

| Name | `{{…}}` | JSONata | Value |
|---|---|---|---|
| `input` | `{{input.business_name}}` | `$input.business_name` | the run's input item (= `trigger.data`). **The documented name.** |
| `json` | `{{json.answered}}` | `$json.answered` | output of the node whose exit led here (`run.context.prev`) |
| `nodes` | `{{nodes.call.outcome}}` | `$nodes.call.outcome` | any earlier node's output by node id (unchanged) |
| `trigger` | `{{trigger.data.x}}` | `$trigger.data.x` | kept for old graphs |
| `vars`, `env`, `run` | unchanged | | |
| `recipient` | `{{recipient.phone}}` | `$recipient.phone` | the run's subject number: `{ phone, language }`, or `{}` when there is no subject |
| `lead` | `{{lead.city}}` | `$lead.city` | the lead's effective facts (§1.6), else the input's: `business_name, owner_name, category, what_they_do, city, address, hours, language, audience, highlights, notes` |
| `contact` | deprecated alias | | `{ ...input, phone: recipient.phone }`. Validation warns `"contact.* is deprecated: use input.*"`. |

`RunContext` gains `prev?: string | null`. `drive.ts` sets it to the id of the node whose port was just followed.

### 1.4 Subject and recipient (explicit mapping, no lookup)

- The trigger config `subject` names the phone input the run is about. The editor shows it as "Run is about (phone)".
  - Default: the first `phone` input.
  - With no phone input, the run's subject is `none`.
- **Recipient ledger.** A phone becomes a row in `outreach_contacts` through `upsertRecipient` (`src/lib/outreach/workflows/recipient.ts`):
  - program `SHOWCASE_PROGRAM` (`'showcase-offer'`), kind `'lead'`, source `'workflow'`, status `'new'`.
  - It exists only because calls, messages, jobs, waits and consent are keyed on `contact_id` (`outreach_calls/messages/jobs.contact_id NOT NULL`, `workflow_runs.subject_id`).
  - It is **never read as input data**.
  - Display columns (`owner_name`, `business_name`, `category`, `city`, `language`) are a cache for in-call tools:
    - they are overwritten only for a non-dry test (the number is then a program test number);
    - otherwise only blanks are filled;
    - a value the person gave is never overwritten (§1.6).
  - `extra`, `status`, consent, opt-out and `list_id` are never written.
- **Per-node recipient.** Every channel node has a `to` parameter (§2.4).
  - Empty means the run's subject.
  - When it renders to another valid number, the engine upserts that recipient and uses it for that node: the gate, the phone lock and the sends.
- **Guards (kept, keyed on the phone):**

  | Guard | Where |
  |---|---|
  | `recipientRefusal(phone)` | `outreach_suppressions`, or **any** `outreach_contacts` row with that phone opted out or suppressed (cross-program) |
  | engine gate | `engine/execute.ts`: handoff, `mayReach` (kill switch and test numbers) |
  | per-phone lock | |
  | dialler | `agent/runtime.ts dialFor`: window, DND, caps, concurrency, live call, `twilio_test` |
  | WhatsApp | consent, 24h window, Site Controls, wallet (`nodes/wa-send.ts`, `whatsapp.ts`) |
  | DLT templates | |

  Program settings come from `settingsProgram(contact)`. For workflow recipients that is `showcase-offer` (Workflows › Executions › Settings).
- **Test runs.**
  - A non-dry test (`isTest && !dry`) must target a program test number. This is checked at `createExecution` (400, per row) and again in `startRun`.
  - A new test on a number that has an open **test** run of the same workflow cancels the older one (`reason: 'replaced_by_new_test'`). Non-test runs keep `already_running`.
- **Optional sources keep their own subject.**
  - The owner-event source (`owners/triggers.ts`) still makes the owner contact (`upsertOwnerContact`), so owner agent tools keep their store reference. It passes `{ type: 'contact', id }` and **plain fields** as input (`phone, owner_name, store_name, store_slug, tenant_id, days_left…`).
  - The store-event source (`engine/cron.ts`) calls `upsertRecipient(phone, { kind: 'shopper' })`, program `'store'`, so the shopper-consent lookup in `contact-check` still applies.

### 1.5 What happens to outreach_contacts / audience / owner resolution

| Item | Outcome |
|---|---|
| `workflows.audience` | Removed from code: types, store, portable, templates, UI, runs, executions, cron, message trigger, fan-out, failure, `standInJob`, the Inspector agent and event filters. The column stays one release (its default `'lead'` satisfies `workflows_outreach_audience_check`). A follow-up dated migration drops the constraints and the column once this release is live everywhere (§6.3). |
| `upsertWorkflowContact` | Deleted. Replaced by `upsertRecipient` (phone only), plus the owner-event source's own `upsertOwnerContact`. |
| `validateRow` | No longer runs on the workflow path. It stays for the Showcase list import. Workflow rows are checked by `coerceRow` and `recipientRefusal`; DND is enforced per channel by the dialler and `contact.check`. |
| `resolveOwnerContact` | Workflows no longer call it: not `upsertWorkflowContact`, not `createJob` when the node passes `phone`. It stays for the agent-jobs page and the owner event source. |
| CRM nodes (`contact.*`, `list.add`, `data.lookup kind=contact`) | Remain as explicit optional nodes acting on the recipient row. The `list.add` program/audience check is dropped. |
| Lists | An optional row source for production executions and `trigger.list`. List columns map to input names (§4.3). |

### 1.6 Which value wins

What the person says beats what the run was started with, everywhere downstream. One rule in
`src/lib/outreach/lead-facts.ts` (`planFacts`, written by `writeFacts` / `setFacts`):

| Source | Written by | Priority |
|---|---|---|
| `staff` | a person editing in the controller (an `admin:` actor) | 2 |
| `call` | the voice agent's tools | 1 |
| `chat` | the WhatsApp agent's tools; against `call`, the later one wins | 1 |
| `input` | list import, execution inputs, node parameters, workflow tool nodes | 0 |

- A lower source only fills an empty fact; it never replaces a higher one. List and run upserts keep a person's value in
  SQL (`unlessSaid`).
- Facts: business name, owner name, what they do (the `category` column is its short form), city or area, address, hours,
  language, site language, audience, highlights, style, contact. Who set each is in
  `outreach_contacts.extra.provenance` (`{ source, at, was? }`); no record means `input`.
- `addDetails` takes corrections to `business_name`, `owner_name`, `city` and `what_they_do`, which update the columns,
  so later nodes, calls and WhatsApp template variables see them.
- Once a person says the trade or the place is another one, the input's highlights, audience, notes and address of the
  old one are dropped, and so are the sketch's photos.
- Another spelling of the business name ("Annapoorna", "Annapurna Hotel"), a short name one letter off ("Ravi", "Rani"),
  a city's other name ("Trichy" for Tiruchirappalli: `city-names.ts`) or an area the listed address names is not another
  one: everything stays. A road called after a town is not in it: "Salem Main Road, Karur" is in Karur. The word both names
  end in is the trade, so "Selvam Medicals" is another business than "Kumar Medicals". After a really different name the
  input's trade no longer counts until they say what they do.
- Downstream nodes read lead facts as `{{lead.*}}`. The call's own context keeps the inputs, marked "from the lead list,
  not confirmed" until the person has said what they do and where they are.
- On a test number a person's facts outlive the run: reset the number before testing with different inputs.

## 2. Node library separation

### 2.1 Layout

```
src/lib/outreach/workflows/
  engine/            drive, state, execute, events, cron, failure: no node-type string literals; nodes come from library/registry
  inputs.ts          input schema (1.1), shared by engine, executions, editor
  recipient.ts       phone → ledger row + guards (1.4)
  validate.ts        generic graph checks; per-node checks via library/checks
  dry-run.ts         generic dry/test-step; per-node "would send" via library/dry
  graph.ts           generic graph helpers; tool/agent fields via library/hooks
  library/           ← THE NODE LIBRARY BOUNDARY
    contract.ts      NodeModule, DryFn, CheckFn, NodeHooks (types only)
    hooks.ts         browser-safe per-type facts that used to be literals in the engine (tool, agent fields, joins, secrets)
    catalog.ts       browser-safe: spec + summary per type (editor imports only this)
    summaries.ts     browser-safe: nodeSummary cases (moved from graph-utils.ts)
    checks.ts        per-type validation rules (moved from validate.ts checkNode switch)
    dry.ts           per-type wouldSend / side-effect description (moved from dry-run.ts)
    registry.ts      server: NODE_LIBRARY = spec + executor + dry + check per type; the only import the engine uses
  node-manifest/*.ts specs (definition + param schema), unchanged location
  nodes/*.ts         executors, unchanged location
src/components/outreach/workflows/
  Inspector.tsx      the shell only: header, settings, pins; fields via params/ParamField
  params/            one file per param kind (generic editor rendering)
```

The 94 specs and 37 executor files keep their paths this round. Moving them would rewrite about 100 test imports for no behaviour gain. The separation is enforced by contract and by a ratchet test instead (§8 P3):
- the engine and editor see nodes only through `library/registry.ts` (server) or `library/catalog.ts` (browser);
- the files listed in that test contain no node-type literal.

### 2.2 Contract every node implements

```ts
// library/contract.ts
import type { NodeSpec } from '../node-manifest/types'
import type { NodeContext, NodeExecutor } from '../nodes/types'
import type { NodeResult, WorkflowGraph, WorkflowNode } from '../types'
export type DryFn = (ctx: NodeContext) => Record<string, unknown>               // what it would send/do; must not do I/O except pure reads
export type CheckFn = (node: WorkflowNode, graph: WorkflowGraph) => { level: 'error' | 'warning'; message: string; field?: string }[]
export interface NodeHooks {
  tool?: string                 // the TOOL_MANIFEST tool the node runs (was graph.ts NODE_TOOL)
  agentFields?: string[]        // config keys holding agent slugs/ids (was graphAgentIds literals)
  join?: boolean                // flow.merge / flow.parallel: the engine waits for branches (was drive.ts literals)
  agent?: boolean               // ai.agent / agent.* (was execute.ts AGENT_NODES)
  keepSecrets?: boolean         // http.request: {{secrets.*}} left unrendered (was state.ts literal)
  sideEffect?: boolean          // listed in DRY_SIDE_EFFECTS
  sendsWithoutPhone?: boolean   // email.send etc. (dry-run SENDS_WITHOUT_PHONE)
  testAlone?: false             // was dry-run NOT_ALONE
}
export interface NodeModule { type: string; spec: NodeSpec; executor: NodeExecutor; hooks: NodeHooks; dry?: DryFn; check?: CheckFn }
// library/hooks.ts  (browser-safe)
export const NODE_HOOKS: Record<string, NodeHooks>
export const hooksOf = (type: string): NodeHooks => NODE_HOOKS[type] ?? {}
export const isJoinNode = (type: string) => !!hooksOf(type).join
export const isAgentNode = (type: string) => !!hooksOf(type).agent
export const keepsSecrets = (type: string) => !!hooksOf(type).keepSecrets
// library/registry.ts (server)
export const NODE_LIBRARY: Record<string, NodeModule>
export const nodeModule = (type: string): NodeModule | null
export const executorOf = (type: string): NodeExecutor | null
// library/catalog.ts (browser)
export { NODE_MANIFEST, nodeSpec } ; export { nodeSummary } from './summaries'
```

A new node is added in exactly four places:
1. its spec in `node-manifest/<category>.ts`;
2. its executor in `nodes/<file>.ts`;
3. its row in `NODE_HOOKS` (and `dry.ts` / `checks.ts` / `summaries.ts` cases if needed);
4. its fixture in `tests/lib/outreach/workflows/node-fixtures.ts`.

`conformance.test.ts` fails if any of these is missing.

`NodeSpec` changes in `node-manifest/types.ts`:
- **Field kinds.**
  - `FieldKind` gains `'phone'`: a text field rendered with a phone hint, expression-capable.
  - `'inputs'` now holds a `WorkflowInput[]` schema.
  - `'args'` stays the key → value/expression map, and is used for the call context.
- **`needsContact`** keeps its name. It now means "needs a recipient phone". The publish check counts it as satisfied when the node's `to` is set.
- **Field visibility.** `FieldSpec` gains `showIf?: { key: string; in: unknown[] }`.

### 2.3 Generic parameter editor

- **`params/ParamField.tsx`** renders any `FieldSpec` by `kind`. It is the old `FieldInput` switch, moved out of `Inspector.tsx:295-380`.
  - Text, textarea, number, phone, select, boolean and datetime are wrapped in `ndv/ExpressionInput.tsx`: a Fixed/Expression toggle with a live preview against the picked run or the pinned sample.
- **The `{ }` picker** in `ExpressionInput` (new prop `paths: { label: string; path: string }[]`) lists:
  - the declared inputs, `{{input.<name>}}`, labelled with each input's label;
  - `json` keys from the previous node's `outputs` spec;
  - `nodes.<id>.<key>` for every upstream node.

  `graph-utils.ts` `inputPaths(graph, nodeId)` builds the list (it replaces `TEMPLATE_PATHS`). Choosing an entry inserts it at the cursor and switches to Expression.
- **One file per complex kind:**

  | Kind | File |
  |---|---|
  | `inputs` | `params/InputsSchemaField.tsx` |
  | `args` | `params/ArgsField.tsx` |
  | `labels` | `params/LabelsField.tsx` |
  | `agents` | `params/AgentsField.tsx` |
  | `multiselect`, `workflows` | `params/MultiSelectField.tsx` (`MultiSelect` from `infra/shared/store-core/src/components/ui/Select.tsx`) |
  | `datetime` | `params/DateTimeField.tsx` |
  | `workflow_inputs` | `params/WorkflowInputsField.tsx` |
  | picker kinds `skill`, `list`, `workflow`, `template`, `sms_template`, `tool`, `connection` | `params/SearchPicker.tsx` |
  | `conditions` | stays in `fields/ConditionsField.tsx` |

- **`InputsSchemaField`** has one row per input: name, label, type, required, a "⋯" disclosure (description, example, options for select, default), plus remove and reorder controls. Under the rows:
  - "Run is about (phone)": an `AdminSelect` of the phone inputs, writing `config.subject`.
  - "Add input".
  - "Add inputs this workflow uses", which calls `suggestInputs(graph)` for the inputs not yet declared.
- **Node-specific editor logic** goes away or into the node's spec:
  - the `trigger.event` options are no longer filtered by audience: `select` options are grouped "Store events" / "Platform events";
  - the agent pickers are no longer filtered by audience.
- **"Fill from inputs"** appears on `args` fields with `fillFromInputs: true` in the spec (the call context). It adds a `name → {{input.name}}` row for each declared input.

### 2.4 Channel nodes take the phone as a parameter

These channel specs gain `{ key: 'to', label: 'To (phone)', kind: 'phone', help: 'Empty: the number the run is about.' }` as their first field:
- `call.place`
- `whatsapp.text`, `whatsapp.template`, `whatsapp.media`, `whatsapp.buttons`
- `sms.template`
- `link.send`
- `ai.respond`
- `contact.check`

`email.send` keeps its `to` field, whose default becomes `''` (it was the broken `{{contact.email}}`). The WhatsApp nodes also gain `from`, a select `auto|platform|store` with default `auto`, which is today's rule.

## 3. Call / voice node

`call.place` parameters (`node-manifest/voice.ts`):

| key | kind | default | meaning |
|---|---|---|---|
| `to` | phone | `''` | number to call; empty = run's subject |
| `skillId` | skill | — (required) | the agent |
| `context` | args, `fillFromInputs` | `{}` | what the agent knows: `name → value/expression`. **Empty = the whole input item.** |
| `language` | text | `''` | call language override (`{{input.language}}` works) |
| `instruction` | textarea | `''` | added to the prompt for this call (now actually used) |
| `inputs` | args | `{}` | values for the agent's *declared* inputs (unchanged) |
| `timeoutMinutes` | minutes | 60 | |

`ai.agent` and `agent.team` (`node-manifest/ai.ts`) gain `context` and `instruction` the same way. They have no `to`, because they are not channel nodes.

Flow (`nodes/voice.ts` callPlace → `agent/jobs.ts` → `agent/runtime.ts`):

1. The engine has already resolved the recipient (`to` or the subject), gated it and locked it.
2. **Build the context.** `callContext(ctx)`, exported from `nodes/shared.ts`, returns `JobContext`. `facts` are the rendered `context`, or `{...input}` when that is empty, with:
   - keys trimmed;
   - values made scalar (objects JSON-stringified to 300 chars);
   - phone-typed values masked except the recipient's own;
   - at most 40 keys.
3. **Create the job.** `createJob({ skillId, phone: ctx.contact.phone, context, inputs: agentInputs(...), source, sourceRef, dueAt, actor })`:
   - When `phone` is given, the `role: contact` requirement is skipped (this fixes Defect 1), as is the owner-resolution branch.
   - The contact is `ctx.contact` (passed as `contactId`).
   - `coerceInputs` still validates declared inputs.
   - `context` is stored in the new `outreach_jobs.context jsonb NOT NULL DEFAULT '{}'`, added in `database/platform-only/tables/outreach.sql` with no migration.
4. **Build the session.** `buildVoiceSession` reads `job.context`:
   - **Prompt slots:** `business` = `facts.business_name ?? facts.store_name ?? facts.business ?? contact.business_name`; `owner` = `facts.owner_name ?? facts.name ?? contact.owner_name`; `category` = `facts.category ?? facts.business_type ?? contact.category`; `city` = `facts.city ?? contact.city`. A contact value the person gave comes before the fact (§1.6). The greeting uses the same values.
   - **Facts block:** `renderSystemPrompt` gets `facts` and `instruction`:
     - `facts` renders as a `## What we know about them` block, one `- <Humanized key>: <value>` line for every key not used as a slot;
     - `instruction` renders as a `## For this call` block.
   - This applies to the lead prompt (`prompt.ts`) and the task prompt (`skill/render.ts`).
   - **Language:** `language` overrides the call language when it is one of `LANGUAGES`.
5. **The Showcase tools** (`startDraft`, etc.) read the recipient row's display columns. Step 3 of 1.4 keeps them current for tests. `showcase.build` gets explicit params instead (below).

`showcase.build` parameters (`node-manifest/showcase.ts`):
- `businessName` (default `{{input.business_name}}`)
- `whatTheyDo` (default `{{input.category}}`)
- `city`
- `address`
- `hours`
- `highlights`
- `language`
- `timeoutMinutes`

`nodes/showcase.ts` passes them as `seed` to `build.mergeBrief(contactId, seed)` / `startDraft`. They are inputs: they only fill what the lead does not have (§1.6).

Dry run of `call.place` (`library/dry.ts`) gives `wouldSend = { channel: 'voice', to: masked, agent: skillId, context: callContext(ctx).facts, instruction, language }`.

## 4. Test runs and executions

### 4.1 Test form

- **Fields.** Built from the trigger schema only:
  - `GET /api/admin/ecom/outreach/executions/inputs?workflowId=&draft=1` → `{ inputs: WorkflowInput[]; subject: string | null; sample: Record<string, unknown>[] }`;
  - `draft=1` reads `draft_graph`; without it, the published graph is read.
- **Typed controls.** Each row is a card with a 2-column `FormGrid`. Each field renders through `executions/TypedInput.tsx`:

  | Type | Control |
  |---|---|
  | text, email, url | `TextInput` |
  | long_text | `TextArea rows=2` |
  | number | `NumberInput` |
  | phone | `TextInput type=tel` |
  | select | `AdminSelect` |
  | boolean | `Toggle` in a `flex h-control items-center` row |
  | date | `DatePicker` |
  | json | `TextArea` |

  Labels show `*` when required, and the description sits below.
- **No store picker, no lookups.** `ResourceField` and `/executions/lookup` are deleted.
- **Rows.** 1-5 rows. The form is prefilled from `sample`, else from `exampleRow(inputs)`.
- **"Save as test data"** pins the rows into the draft trigger's `config.sample`. It goes through the editor's `onSaveSample`, which patches the draft graph and saves it.
- **Dry run.** A dry-run `Toggle` is on by default.
  - Dry: sends nothing; any number is allowed; waiting nodes park, and Simulate takes an exit.
  - Non-dry: each row's subject phone must be a program test number (400 `"Row 2: +91… is not a test number (Settings › Test numbers)"`).
- **Runs the draft.** `POST /executions { mode: 'test', draft: true, … }` snapshots the current draft:
  - `test-version.ts` `snapshotDraftForTest(workflowId, actor)` inserts a `workflow_versions` row with a **negative** `version` (`MIN(version) FILTER (WHERE version < 0) - 1`, starting at -1).
  - The draft must validate with no errors (else 409 with the issues).
  - No publish is needed to test. Version lists and the publish numbering ignore `version < 0` (store.ts).

### 4.2 Validation (no writes)

`createExecution` does the following, in order:
1. Read the schema (`workflowInputs` of the snapshot or the published graph).
2. Run `coerceRow` on each row and collect `FieldProblem`s.
3. Check the subject phone:
   - it must normalise;
   - `recipientRefusal` refuses opted-out numbers for a non-dry run;
   - a non-dry test must be a test number.

It answers 400 `{ error, missing: string[], rows: { row: number; missing: string[]; problems: FieldProblem[]; error?: string }[] }`. **No `outreach_contacts` writes happen before the execution exists.** `startBatch` then calls `startRun({ subject: { type: 'phone', phone, display }, triggerData: data, … })` per row, where `display` is taken from the input's `business_name`/`owner_name`/`category`/`city`/`language` when present.

### 4.3 Production sources

- **Typed rows / CSV** (`NewExecution.tsx`):
  - CSV headers map to inputs by normalised name (lower-case, spaces and dashes to `_`).
  - `executions/ColumnMapping.tsx` shows one `AdminSelect` of headers per input, auto-matched and editable.
  - Required inputs without a column block the start.
- **Optional list:** `source: { kind: 'list', listId, mapping?: Record<inputName, column> }`.
  - List rows are read as `{ phone, business_name, owner_name, category, city, address, source, language, ...extra }`.
  - `mapping` defaults to the identity.
  - Required inputs with no mapped column give 400 `{ missing }`.
  - Each row goes through `coerceRow`. Rows with problems are recorded in `workflow_executions.skipped` with the reason.
- **`trigger.list`:** the cron start (`engine/cron.ts`) reads the trigger's `config.mapping` the same way.
- **Legacy start:** `POST /workflows/[id]/runs` with `contactIds` is removed. `{ rows }` is kept as an alias of a production execution.

### 4.4 Pinned data and step test

- Pinned node outputs still apply only to `is_test` runs.
- Test step (`dry-run.ts testStep`, route `workflows/[id]/nodes/[nodeId]/test`) accepts `{ input?: Record<string, unknown> }`. Without a run it uses `sample[0]`, else `exampleRow`.
- Channel nodes no longer need a stored contact: `to`, or the input's subject phone, is rendered and masked, and the step is always dry.

## 5. UI control-size rule

**One height for every form control on workflow screens: `h-control` (32px, `infra/shared/store-core/tailwind.preset.ts:48-50`).**

Screens covered:
- `src/components/outreach/**`
- `src/app/(controller)/controller/workflows/**`

| Control | Use | Never |
|---|---|---|
| text, number, phone, email, url, date-as-text | `TextInput` / `NumberInput` or `fieldInputCls` (`infra/shared/store-core/src/components/admin/kit/form.tsx:16`) | `inputCls` (unpinned select/file, paler border) |
| dropdown | `AdminSelect` default/`md`/`sm` (all 32px) | native `<select>`, `AdminSelect size="xs"` / `compact` |
| multi-value | `MultiSelect` (`ui/Select.tsx:283`) | pill rows `py-0.5` |
| date / datetime | `DatePicker` / `DateTimePicker`; native `datetime-local` only inside the expression-capable `DateTimeField`, with `fieldInputCls` | |
| boolean | `Toggle` inside `flex h-control items-center` | bare `type="checkbox"` |
| buttons | `btnPrimary` / `btnGhost` / `FormButton` | `!h-7`, `!h-6`, `!py-0`, `text-xs` overrides |
| icon buttons | `IconButton` (md) | `size="sm"` |
| tabs / chips / radios | `SegmentedControl` or `h-control rounded-lg px-3 text-sm` buttons | `px-2 py-0.5` / `py-1` pills |
| file | kit `FileButton` | `<input type="file">` |

**Width:** in a form stack every control is `w-full` inside its grid column (`FormGrid`). In an inline row (input type + name), columns are set by the grid, never by `!w-auto`.

**Guard:** `tests/components/outreach/control-heights.test.ts` (static scan) fails on any of these in the covered paths:
- `!h-[5-7]`, `!py-0`, `<select`, `inputCls` (as an identifier, not `fieldInputCls`);
- `type="file"`, `type="checkbox"`, `IconButton[^>]*size="sm"`, `size="xs"`, `size="compact"`.

## 6. Removals

### 6.1 Files / routes / components

| Remove | Why |
|---|---|
| `src/components/outreach/executions/ResourceField.tsx` | store/owner picker |
| `src/app/api/(admin)/admin/ecom/outreach/executions/lookup/route.ts` | tenant search for the picker |
| `src/app/api/(admin)/admin/ecom/outreach/workflows/[id]/runs/inputs/route.ts` | duplicate of `/executions/inputs` |
| `tests/components/outreach/workflows/exec-resource-field.test.tsx`, `tests/api/admin/ecom/outreach/executions/lookup/route.test.ts`, `tests/lib/outreach/workflows/executions-owner.test.ts`, `tests/lib/outreach/workflows/runs-owner.test.ts`, the `workflows/[id]/runs/inputs` route test | pin removed coupling |

### 6.2 Functions / code paths

- **`runs.ts`:**
  - `upsertWorkflowContact`, `WorkflowContactInput`, `requiredRunInputs`, `RunInputField`, `CONTACT_LABELS/CONTACT_FIELDS`;
  - the `wrong_audience` check and the dead `source === 'test'` gate (replaced by the `isTest && !dry` gate);
  - `contactIds` starts.
- **`trigger-inputs.ts`:** `OWNER_FIELDS`, `ownerSubjectFields`, `EVENT_FIELDS`, `eventFieldList`, `eventFamily`. These are replaced by `eventInputs(event): WorkflowInput[]`; `EVENT_INPUTS` and `EVENT_POLL` stay for the cron.
- **`executions.ts` / `execution-rows.ts`:** `listCoverage` with tenant/owner, owner-list tenant injection, `rowContact`, `flatten`'s prefix stripping, and `checkTestRows`'s contact upserts.
- **`owners/contacts.ts`:** `listStoreOwners`, which only the lookup route used.
- **Audience:**
  - `WORKFLOW_AUDIENCES` / `WorkflowAudience` and `workflow.audience` in `NodeContext`;
  - its use in `store.ts`, `portable.ts`, `templates.ts`, `template-setup.ts`, `engine/cron.ts`, `engine/failure.ts`, `nodes/fanout.ts`, `nodes/triggers.ts`, `nodes/shared.ts standInJob`;
  - the editor and create-dialog selects, `shared.ts` audience options, and the Inspector audience filters.
- **`agentInputs`'s contact-column fallbacks:** declared inputs now fill from `given`, then `input`, then `vars`.

### 6.3 Database

- **New column:** `outreach_jobs.context jsonb NOT NULL DEFAULT '{}'::jsonb` in `database/platform-only/tables/outreach.sql`. No migration (repo rule).
- **No other DDL this release:**
  - test snapshots use negative versions in the existing `workflow_versions`;
  - the input schema lives in the graph JSON;
  - the recipient reuses `outreach_contacts`.
- **`database/tables/workflows.sql`:** comment the `audience` line as `-- deprecated: unused since 2026-12; dropped by a later migration`.
- **Follow-up (not this release):** `database/migrations/<date>_workflows_drop_audience.sql`, made safe to re-run with `IF EXISTS`:
  1. drop `workflows_audience_check` and `workflows_outreach_audience_check`;
  2. drop the column;
  3. remove the lines from `tables/workflows.sql` and `constraints.sql`.

## 7. Migration of existing workflows and templates

- **No SQL data migration.** Old graphs keep working:
  - with no declared inputs, `workflowInputs` falls back to `suggestInputs(graph)`;
  - `{{contact.*}}` resolves through the alias (input over recipient phone);
  - `{{trigger.data.*}}` is unchanged.
- **Banner.** The editor shows "This workflow has no declared inputs: review the suggested ones and save" on such triggers. One click writes them into `config.inputs`.
- **All 14 `templates/*.json`:**
  - drop `audience`;
  - declare `inputs` + `subject` on the trigger;
  - replace `{{contact.x}}` with `{{input.x}}`;
  - set `to: "{{input.phone}}"` on channel nodes;
  - owner templates use the event trigger's fixed schema and `from: "platform"`.
- **`showcase-call.json`** (name "Showcase reach on call"; id stays `showcase-call`):

  The trigger is `trigger.manual` with `config`:
  ```json
  { "subject": "phone", "inputs": [
    { "name": "business_name", "label": "Business name", "type": "text", "required": true, "example": "Sri Ganesh Sweets" },
    { "name": "phone", "label": "Phone", "type": "phone", "required": true, "example": "+91 90000 00012" },
    { "name": "category", "label": "What the business does", "type": "text", "required": true, "example": "Sweet shop" },
    { "name": "source", "label": "Where the lead came from", "type": "select", "required": true, "options": ["google_maps", "justdial", "indiamart", "instagram", "referral", "walk_in", "other"] },
    { "name": "google_rating", "label": "Google rating", "type": "number", "description": "0 to 5", "example": "4.6" },
    { "name": "review_count", "label": "Google reviews", "type": "number", "example": "312" },
    { "name": "years_running", "label": "Years running", "type": "number", "example": "12" },
    { "name": "city", "label": "City", "type": "text", "example": "Madurai" },
    { "name": "address", "label": "Address", "type": "text", "example": "12 West Masi Street, Madurai" },
    { "name": "hours", "label": "Opening hours", "type": "text", "example": "9 am to 9 pm, closed on Sundays" },
    { "name": "google_maps_url", "label": "Google Maps link", "type": "url" },
    { "name": "owner_name", "label": "Owner name", "type": "text" },
    { "name": "language", "label": "Language", "type": "select", "options": ["en", "hi", "ta", "te", "kn", "ml", "mr", "bn", "gu"] },
    { "name": "notes", "label": "Notes for the caller", "type": "long_text" } ] }
  ```

  Both `call.place` nodes get:
  - `to: "{{input.phone}}"`;
  - `context: {}`, meaning the whole input;
  - `language: "{{input.language}}"`;
  - `instruction: "Mention their {{input.google_rating}}★ rating from {{input.review_count}} Google reviews and {{input.years_running}} years in business when it helps."`

  `showcase.build` gets `businessName: "{{input.business_name}}"`, `whatTheyDo: "{{input.category}}"` and `city: "{{input.city}}"`.

- **Language codes:** `LANGUAGES` in the template must equal the codes of `src/lib/outreach/types.ts LANGUAGES`. The coder copies them; the list above is illustrative.
- **Import:** `portable.ts` ignores `audience` in imported JSON, and the export omits it.

## 8. Build packages

Eight packages. File sets are disjoint, tests included. P1-P7 are coded in parallel against the contracts below; P8 runs after them.

Every brief carries these rules:
- no formatter (the repo is unformatted);
- no running tests, tsc, lint or builds;
- no commits;
- terse comments;
- touch only the listed files.

### Shared contracts (C1-C8)

- **C1:** `inputs.ts` as in §1.1. Owned by P1.
- **C2 (scope).** Owned by P2:
  - the §1.3 scope;
  - `RunContext.prev?: string | null`;
  - `SCOPE_NAMES = ['input','json','trigger','vars','nodes','env','run','recipient','contact']`;
  - `NodeContext` loses `workflow.audience`; `NodeContext.contact` stays and now means "the recipient row for this node" (`NO_CONTACT` when none).
- **C3 (recipient).** Owned by P2:
  ```ts
  // recipient.ts
  export interface RecipientDisplay { name?: string | null; business_name?: string | null; category?: string | null; city?: string | null; language?: string | null }
  export async function upsertRecipient(phone: string, opts?: { display?: RecipientDisplay; overwrite?: boolean; kind?: 'lead' | 'shopper' }): Promise<OutreachContact> // throws WorkflowError on a bad number
  export async function recipientRefusal(phone: string): Promise<'opted_out' | 'suppressed' | null>
  export async function isTestNumber(phone: string): Promise<boolean> // getProgramState(SHOWCASE_PROGRAM).test_numbers
  ```
- **C4 (startRun).** Owned by P1:
  ```ts
  export type RunSubjectInput = { type: 'phone'; phone: string; display?: RecipientDisplay } | { type: 'contact'; id: string } | { type: 'none' }
  // StartRunInput.subject: RunSubjectInput (rest of StartRunInput unchanged). Skips: 'opted_out' | 'not_test_number' | 'bad_phone' | 'not_found' | 'not_published' | 'not_active' | 'no_trigger' | 'node_missing' | 'already_running' | 'duplicate_or_open'
  ```
- **C5 (library).** `library/contract.ts`, `hooks.ts`, `registry.ts` and `catalog.ts` as in §2.2. Owned by P3. P2 imports `executorOf`, `isJoinNode`, `isAgentNode` and `keepsSecrets`. P6 imports `nodeSummary` and `NODE_MANIFEST` from `graph-utils.ts` / `catalog.ts`.
- **C6 (call).** Owned by P4:
  ```ts
  // nodes/shared.ts
  export interface JobContext { facts: Record<string, string | number | boolean>; instruction?: string; language?: string }
  export function callContext(ctx: NodeContext): JobContext
  // agent/jobs.ts CreateJobInput gains: phone?: string; contactId?: string; context?: JobContext
  ```
- **C7 (HTTP).** Owned by P1:
  ```
  GET  /api/admin/ecom/outreach/executions/inputs?workflowId&draft=1 → { inputs: WorkflowInput[]; subject: string|null; sample: Record<string,unknown>[] }
  POST /api/admin/ecom/outreach/executions { workflowId, mode, dry?, draft?, source: {kind:'rows',rows} | {kind:'list',listId,mapping?}, schedule? } → 201 ExecutionRow
       400 { error, missing?: string[], rows?: { row, missing, problems: {field,message}[], error? }[] }   409 { error, issues } when draft invalid
  POST /api/admin/ecom/outreach/workflows/[id]/nodes/[nodeId]/test { runId?, input?, scope? }   (owned by P3)
  ```
- **C8 (UI).** P7 owns the components; P6 calls them:
  ```tsx
  // components/outreach/workflows/TestRunForm.tsx (P7)
  export default function TestRunForm(p: { workflowId: string; inputs: WorkflowInput[]; subject: string | null; sample?: Record<string, unknown>[];
    onSaveSample?: (rows: Record<string, unknown>[]) => void; disabled?: boolean; onStarted?: (executionId: string) => void })
  // components/outreach/executions/TypedInput.tsx (P7)
  export default function TypedInput(p: { input: WorkflowInput; value: unknown; onChange: (v: unknown) => void; error?: string; disabled?: boolean })
  // graph-utils.ts (P3): export function inputPaths(graph: WorkflowGraph, nodeId?: string): { label: string; path: string }[]
  // ndv/ExpressionInput.tsx (P6) gains prop paths?: { label: string; path: string }[]
  ```

### Packages

The package briefs (goal, files, contracts, tests) are in the orchestrator output and mirror this list:

| Package | Scope | Depends on |
|---|---|---|
| **P1** inputs-executions | `inputs.ts`, `test-version.ts`, `runs.ts`, `executions.ts`, `execution-rows.ts`, `trigger-inputs.ts`, trigger/callable specs, owner event source, webhook + executions routes; deletes lookup + runs/inputs routes | contracts only |
| **P2** engine-recipient | `recipient.ts`, `types.ts`, `engine/*`, `nodes/types.ts`, `expr/index.ts`, `schedules.ts` | contracts only |
| **P3** node-library | `library/*`, `dry-run.ts`, `validate.ts`, `graph.ts`, `node-manifest.ts`, `node-manifest/types.ts`, `nodes/index.ts`, `graph-utils.ts`, step-test route | contracts only |
| **P4** call-agent-context | voice/ai/showcase specs and executors, `nodes/shared.ts`, `agent/jobs.ts`, `runtime.ts`, `render.ts`, `prompt.ts`, `build.ts`, `outreach.sql` | contracts only |
| **P5** channel-flow-nodes | messages/people/flow specs, channel/flow/trigger/callable/contact-check/http executors, `whatsapp.ts` | contracts only |
| **P6** editor-ui | `components/outreach/workflows/**` (except `TestRunForm.tsx` and `graph-utils.ts`), new `params/`, app `workflows/shared.ts` | contracts only |
| **P7** executions-ui-heights | `TestRunForm`, `executions/**` (deletes `ResourceField`), `runs/**`, `insights/**`, `settings/**`, app `workflows/*.tsx`, control-height guard | contracts only |
| **P8** templates-store-e2e | 14 templates, `templates.ts`, `template-setup.ts`, `portable.ts`, `store.ts`, workflows create/options routes, `workflows.sql` comment, docs, DB e2e + Playwright + outreach-e2e fix | P1-P7 |

## 9. End-to-end verification (main session, after all packages land)

Order and rules: run the checks one at a time; agents never build; no local `next build` (CI builds); one dev server only.

1. **Static checks:**
   - root `npx tsc -p controller-service`;
   - `npm run lint`;
   - `npm run check:conventions`;
   - `npm run cli:check`.
2. **Unit and component tests:** `npx vitest run controller-service/tests/lib/outreach controller-service/tests/components/outreach controller-service/tests/api/admin/ecom/outreach controller-service/tests/api/webhooks`, then the full controller suite.
3. **DB tests** (`jeffi_test`):
   - run `bash infra/scripts/setup-test-db.sh`;
   - then `API_DB=1 DATABASE_URL=postgresql://$USER@localhost:5432/jeffi_test CONTROL_PLANE_DATABASE_URL=postgresql://$USER@localhost:5432/jeffi_test npx vitest run -c infra/vitest.db.config.ts controller-service/integration-tests/api-db/workflow-typed-inputs-e2e.test.ts controller-service/integration-tests/api-db/workflow-nodes-e2e.test.ts controller-service/integration-tests/api-db/workflow-branches.test.ts`.

   The typed-inputs suite must prove:
   - (a) `/executions/inputs` lists exactly the 14 declared fields;
   - (b) a dry test with typed values gives `trigger.data` equal to the coerced row, and the call step's `wouldSend.context` holds the rating, reviews, years and source;
   - (c) no tenants/owners/owner_tenants SQL ran (spy);
   - (d) no `outreach_contacts` business columns changed for a pre-existing lead with the same phone (dry);
   - (e) a non-dry test to a non-test number gets 400 per row;
   - (f) a non-dry test to a test number with `placeCall` mocked stores `outreach_jobs.context`, and `buildVoiceSession(callId).systemPrompt` contains "Sri Ganesh Sweets", "4.6", "312", "12", "google_maps" and the instruction;
   - (g) a second test on the same number replaces the first;
   - (h) a production CSV/rows execution of 3 rows plus a list execution with a mapping start 3 runs each, and a tick twice does not double them;
   - (i) the opt-out, suppression and outside-window guards hold;
   - (j) a draft (unpublished) test runs from a negative-version snapshot.
4. **Local DB:**
   - Apply `outreach_jobs.context` to the local DB on port 5432 through the repo's schema scripts. Never touch the live RDS.
   - The local DB has real customer data: use only program test numbers and mask PII in any screenshot.
5. **Browser** on `npm run dev` (controller on `controller.localhost:3000`):
   - Log in with a minted `controller_users` + `controller_sessions` row and the `controller_sid` cookie, then delete both afterwards.
   - Create "Showcase reach on call" from the template, then open the trigger and check that the 14 inputs and the "Run is about: phone" mapping show.
   - Test: confirm there is no store/owner picker; type a new business; keep Dry run on; start. Open the run and check that the call step shows `context` with the typed values. Simulate `answered` and see the run finish.
   - Pin test data and reload: the form is prefilled.
   - Toggle a call parameter to Expression and insert `{{input.google_rating}}` from the `{ }` picker: the preview shows 4.6.
   - Height check, in the browser console on the test form, the Inspector params, the NDV header and the new-execution form: `[...document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]),select,[role=combobox],button.h-control')].map(e=>e.getBoundingClientRect().height)` gives only 32 (±0.5).
   - Optional real call: point `VOICE_SERVICE_URL` at the voice simulator (`python3 infra/tests/voice-e2e/run.py serve`, port 8095). Start a non-dry test to a test number and read the simulator's session prompt.
6. **Playwright:** `UI_APP=controller npx playwright test controller-service/ui-tests/workflows/typed-test-run.spec.ts` on `jeffi_test`.
7. **Graph:** `npm run graphify:update -- controller`.
