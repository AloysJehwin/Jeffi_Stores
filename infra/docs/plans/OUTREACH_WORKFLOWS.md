# Outreach workflows (n8n-style)

Status: building, 2026-12-02. Contracts live in `controller-service/src/lib/outreach/workflows/types.ts` and
`node-manifest.ts`. Treat both files as the spec; change them only together with this doc.

## Why our own engine, not n8n
- **License.** n8n is under the Sustainable Use License, which allows use "only for your own internal business
  purposes" and providing it to others only free of charge. Letting paying stores build workflows in an embedded n8n
  needs a separate commercial (Embed) agreement.
- **Fit.** n8n is a second runtime with its own DB, users and credential store. Its AI nodes call providers directly,
  which breaks the AI-gateway rule and per-store billing. It can't see our compliance gates: the calling window, DND,
  suppression, consent, attempt caps and the AI-disclosure rule. Every tool would have to be rebuilt as an n8n node.
- **Interop is kept.** `trigger.webhook` lets n8n or Zapier start a run, and `http.request` calls out to them.

## Concepts
- **Workflow:** a graph of typed nodes (`NODE_MANIFEST`) with exactly one trigger node.
  - The draft graph is editable. Publishing freezes it as an immutable version.
  - Activating needs a published version that validates.
  - Any number of workflows can be active at once.
  - A workflow has no audience since 2026-12. The recipient is the number the run is about; see below.
- **Run:** one contact going through one workflow version.
  - At most one open run per (workflow, contact).
  - Different workflows may run on the same contact at the same time. Their channel steps are serialised by the
    per-phone lock, and the per-contact outreach guards and quotas still apply.
- **Step:** one node execution, kept as the run's log for the run viewer.
- **Wait:** a node can park the run on an event for this contact (`WorkflowEventKind`) with a timeout, or on a time
  (`delay`).
  - Events resume the run at once, in process.
  - Timeouts and delays are picked up by the outreach cron (every 2 minutes).
- **Templates:** `{{input.*}}` (`{{contact.*}}` is a deprecated alias), `{{trigger.data.*}}`, `{{vars.*}}` and `{{nodes.<nodeId>.<key>}}`, from
  `RunContext` plus the fresh contact row.
  - Rendering is plain path lookup. There is no expression evaluation.

## Inputs and parameters (2026-12)

The trigger declares the workflow's inputs (`config.inputs`, `config.subject`, optional `config.sample`). A test or an
execution asks for exactly those fields, typed in freely. Nodes take their values as parameters: a fixed value, or
`{{input.x}}` / `{{= $input.x }}` over the input and earlier outputs. Channel nodes have a `to` parameter; empty means
the run's subject. Nothing in the engine reads tenants, owners or `workflows.audience` (the column stays one release,
unused). The design, contracts and test plan are in [WORKFLOW_GENERIC_INPUTS.md](WORKFLOW_GENERIC_INPUTS.md).

## Data model (general from day one; no migration, they are new tables)
The founder decided on 2026-12-02 to generalise the schema before it ships
([WORKFLOWS_BEYOND_OUTREACH.md](WORKFLOWS_BEYOND_OUTREACH.md) §5).
- **Placement:** the tables are in the **tenant set**, so every store DB gets them and so does the flagship DB, which
  outreach uses. They live in `controller-service/database/tables/workflows.sql`, with their objects in that folder's
  `constraints.sql`, `foreign-keys.sql` and `indexes.sql`.
- **Subjects:** a run belongs to a subject (`subject_type`, `subject_id`). Outreach runs are subject `contact`. Store
  automations (phase 2) use `order`, `customer`, `product` or `store`; schedules with nothing to act on use `none`.
- **`workflows`:**
  - `id` uuid PK, `tenant_id` uuid null.
  - `scope` (outreach, store, platform; default outreach).
  - `slug`, `name`, `description`.
  - `audience` (lead, shopper; outreach only, otherwise null).
  - `status` (draft, active, paused), `draft_graph` jsonb, `current_version_id`.
  - `webhook_token_hash`, `created_by`, `created_at`, `updated_at`, `archived_at`.
  - Unique (`scope`, `slug`).
- **`workflow_versions`:** `id`, `workflow_id`, `version` int, `graph` jsonb, `validation` jsonb, `created_by`,
  `created_at`. Unique (`workflow_id`, `version`).
- **`workflow_runs`:**
  - The `WorkflowRunRow` columns, with `subject_type` CHECK (contact, customer, order, product, store, none) and
    `subject_id` text. There is no FK to `outreach_contacts`, which is platform-only.
  - `lease_until` timestamptz null.
  - Partial unique (`workflow_id`, `subject_type`, `subject_id`) where `status in ('running','waiting')`.
  - Partial unique (`workflow_id`, `source_ref`) where `source_ref is not null`.
  - Index (`status`, `wake_at`) on open runs, and (`subject_type`, `subject_id`) on waiting ones.
- **`workflow_steps`:** the `WorkflowStepRow` columns, with `id` bigserial. Index (`run_id`, `id`).
- **Attribution:** `outreach_messages` and `outreach_calls` (platform-only) get `workflow_run_id uuid null`. Its FK
  (set null) is declared in `platform-only/foreign-keys.sql`; the flagship DB loads both sets, and FKs load last.
- **Events:** `WorkflowEvent` is `{ kind, subjectType, subjectId, data }`. `startRun` takes
  `subject: { type, id }`. `getRun` returns `subject` plus a masked `contact` for contact subjects.
- **Scope today:** the engine code stays in `lib/outreach/workflows` and acts on scope `outreach` only. Phase 2 moves
  the core to shared code and adds store scope.

## Engine (`lib/outreach/workflows/`)
- **`validate.ts`:** `validateGraph(graph, opts?: { toolNames?: string[] }): GraphValidation`. Import-free (types and
  manifest only), because the canvas validates live. It checks:
  - exactly one trigger;
  - known node types and required fields;
  - every edge's ports exist and every node is reachable from the trigger;
  - no two edges leave the same port;
  - `end` nodes have no exits;
  - an unconnected `error` or `timeout` port is a warning;
  - a cycle is allowed only if it passes a waiting node (otherwise it is an error).
- **`template.ts`:** `resolvePath(scope, 'a.b.c')` and `renderTemplate(value, scope)`. It renders strings deeply in
  objects and arrays, never evaluates code, and turns a missing path into an empty string. Import-free.
- **`store.ts`:**
  - Reads: `listWorkflows()` (with per-status run counts) and `getWorkflow(id)` (with versions, plus the validation of
    its draft).
  - Create: `createWorkflow({ name, description?, audience?, templateKey? }, actor)`.
  - Draft: `updateDraft(id, { name?, description?, audience?, graph? }, actor)`.
  - Publish and status: `publishWorkflow(id, actor)` refuses an invalid graph. `setWorkflowStatus(id, status, actor)`:
    `active` needs a valid published version, and every agent the graph uses must be active.
  - `archiveWorkflow(id, actor)`.
  - Webhook token: `rotateWebhookToken(id, actor) -> { token }` returns the token once and stores only its sha256.
    `verifyWebhookToken(id, token)` compares in constant time.
- **`runs.ts`:**
  - `startRun({ workflowId, contactId, source, sourceRef?, triggerData? }) -> { run } | { skipped: reason }`. It needs
    an active workflow, unless `source = 'test'` is used on a published draft.
  - `startRunsForContacts(workflowId, contactIds, actor)` and `startRunsForList(workflowId, listId, actor)`.
  - `upsertWorkflowContact(audience, { phone, name?, businessName?, extra? })` creates or reuses the contact through
    the existing outreach contact helpers.
  - `listRuns(workflowId, { status?, limit?, before? })`, `getRun(runId) -> { run, steps, contact }` (phone masked),
    and `cancelRun(runId, actor)`, which also ends the agent jobs the run waits on: all of a team's, and those in its
    parallel branches.
- **`engine.ts`:**
  - `advanceRun(runId, resume?: { port, output })`.
    1. Claim the lease.
    2. Loop, up to `MAX_STEPS_PER_ADVANCE`: render the node config, check the gate for channel nodes, execute, record
       the step, then follow the edge from the node and port. No edge means the run completes with outcome `done`.
    3. On `wait`, set `waiting`, store `wait` and set `wake_at` to `timeoutAt`. On `delay`, set `wake_at`.
    4. On `end`, complete. On `fail`, or after `MAX_STEPS_PER_RUN`, the run fails.
  - `emitWorkflowEvent(event) -> { resumed }`.
    - It finds runs `waiting` with `wait.event = kind`, for that contact, whose `wait.match` all equal `event.data`.
    - Several matches resume the newest wait only.
    - The waiting node's executor `resume(event)` maps the event to a port and an output.
    - It is never allowed to throw into its caller: callers do `void emitWorkflowEvent(...)` or check `resumed`.
  - `runDueWorkflows(now)`, a cron step that:
    - resumes runs whose `wake_at` has passed (a wait times out to `timeout`, a delay continues on `out`);
    - starts runs for new contacts on the lists of active `trigger.list` workflows;
    - re-advances runs stuck `running` with a lapsed lease;
    - is bounded (200 runs a tick).
  - `failTimedOutRuns(now)`, another cron step, fails runs past their workflow's `runTimeoutMinutes` and cancels the agent
    jobs they wait on. While a call with that person is on, the run is left until it has ended.
  - `startEventTriggeredRuns(now)` is called from the outreach-triggers cron. For each active `trigger.event` workflow
    it reuses `findTriggerCandidates`. The `source_ref` is `<event>:<entity id>`, so the same order never starts twice.
- **The gate for channel nodes:**
  1. Contact opted out or suppressed: end with outcome `opted_out` (in a parallel branch only that branch ends, and its
     Merge goes on with the others). A Showcase step ends the same way. What a step tells the team (a note, a task, an
     approval, a hand-over) still reaches them, and says first that they asked not to be contacted again.
  2. Contact handed off: end with outcome `handed_off`.
  3. Program `enabled` is false: a delay of 30 minutes, blocked.
  4. Then take `pg_advisory_xact_lock(hashtext(phone))` with `phoneBusy` (a live call). If busy, delay 5 minutes,
     blocked.
- **Execution of channel and tool nodes:**
  - They go through `invokeTool` with `channel 'follow_up'`, `actor 'workflow:<workflowId>'` and `allowed` = the
    graph's tools plus the mandatory ones. All existing guards, quotas and consent rules therefore apply unchanged.
  - Calls use the existing dialling path with its window, DND, test-number and attempt gates. They never use a new
    path.
- **`nodes/*.ts`:** `NODE_EXECUTORS: Record<type, { execute(ctx): Promise<NodeResult>; resume?(ctx, event | 'timeout'): { port, output? } }>`.
  A test keeps its keys equal to `NODE_MANIFEST`.
  - **`ai.agent`:** creates an outreach job for the agent through `createJob` (source `api`, `source_ref`
    `workflow:<runId>:<nodeId>`, inputs from config) and waits for `agent.finished` with match `{ jobId }`.
    - `done`, `handed_off` and `failed` come from the job's final status.
    - Past its time limit it cancels the job and takes `failed`, unless the agent has a call booked: then it waits on until
      a day after that call, once per booking. While the agent is on a call with them it waits an hour more.
    - A job cancelled with a call still booked asks the team to ring them instead, unless they opted out.
    - If the job runner can't honour the node's channel, drop the `channel` field from the manifest. The agent's skill
      then decides the channel.
  - **`call.place`:** places one call with the chosen agent through the existing call path, then waits for
    `call.ended` with match `{ callId }`. The ports are `answered`, `no_answer` and `failed`.
  - **AI nodes** (`ai.classify`, `ai.respond`) call `aiChat` with feature `outreach_workflow`, via the gateway only.
  - **`showcase.build`:** merges the brief and starts the build through the existing `build.mergeBrief` path, then
    waits for `site.ready`.
  - **`http.request`:**
    - Only https, and refuses private or loopback addresses after DNS resolution.
    - 10-second timeout.
    - JSON body: the run context and the contact without its phone.
    - Response capped at 64 KB.
- **Hooks into existing code** (each a one-liner that never changes existing behaviour when no workflow is waiting):
  - `inbound.ts handleOutreachInbound`: after the opt-out check, emit `whatsapp.reply` with
    `{ text, messageId, hasMedia }`. If `resumed > 0`, return without the legacy agent turn.
  - `runtime.ts onCallEnded` / `call-events.ts`: emit `call.ended` with `{ callId, answered, outcome, status }`.
  - Build completion and publish (`build/run.ts`, `build/auto-publish.ts`, `publishSite`): emit `site.ready` or
    `site.published` with `{ siteId }`.
  - Job terminal transitions (`jobs.ts` complete, fail, cancel, and `runs.handOff`): emit `agent.finished` with
    `{ jobId, status, outcome }`.
  - Crons:
    - `cron/outreach-calls`: step 4 is `runDueWorkflows`.
    - `cron/outreach-triggers`: also runs `startEventTriggeredRuns`.
  - Public webhook: `POST /api/webhooks/outreach-workflows/[id]` with header `x-workflow-token`. The body is
    `{ phone, name?, businessName?, data? }`; it returns `{ runId }`.
- **`templates.ts`:** builtin starting graphs, cloned on create.
  - `showcase-whatsapp`: list → intro template → wait for reply → classify. On `interested`: AI agent on WhatsApp
    (showcase-offer skill) → build site → send preview → wait for reply → publish or hand off. On `later`: delay a
    day, then loop.
  - `showcase-call`: list → call. On `answered`: build → send the link. On `no_answer`: delay → call again.
  - `review-after-delivery`: event `order.delivered` → delay 2 days → review link template.
  - `cod-confirm`: event `order.placed_cod` → template → wait for reply → classify → a tool or hand off.

## API (`src/app/api/(admin)/admin/ecom/outreach/workflows/`; same scopes as the outreach routes, `ecom_outreach:read|write`)
- `GET /` lists workflows. `POST /` creates `{ name, description?, audience?, templateKey? }`.
- `GET /templates`.
- `GET /options` returns the pickers: agents (`id`, `title`, `status`, `audience`), lists, approved WhatsApp
  templates, DLT SMS templates, and tools (the manifest minus `WORKFLOW_TOOL_EXCLUDE`, minus voice-only tools).
- `GET /[id]` and `PATCH /[id]` (`{ name?, description?, audience?, graph? }`). `DELETE /[id]` archives.
- `POST /[id]/publish` and `POST /[id]/status` (`{ status: 'active' | 'paused' }`).
- `POST /[id]/webhook` rotates the token and returns `{ token, url }` once.
- `GET /[id]/runs?status&before`. `POST /[id]/runs` takes `{ contactIds? | listId? | test?: { phone } }`.
- `GET /runs/[runId]` and `DELETE /runs/[runId]` (cancel).

## UI (controller › Campaigns › Outreach › **Workflows**, the first tab)
- **List:** a card per workflow with name, trigger, audience, status, runs open, waiting, done and failed today, and a
  per-workflow Activate/Pause switch, so many can be on.
  - "New workflow" opens an inline template picker. It is not a modal.
- **Editor** (`/controller/outreach/workflows/[id]`):
  - **Canvas:** @xyflow/react 12, with pan, zoom, minimap and snap to grid. Each node shows its category icon and
    colour, label, a summary of its key config and one handle per port, labelled.
  - **Left palette:** grouped by category, with a search field and an attached result list (no modal); drag or click
    to add.
  - **Right inspector:** a form generated from `fields`, with a picker per `FieldKind` from `/options`, and a template
    hint showing the paths available.
  - **Top bar:** name, a draft/published badge, Save (autosave debounce), Publish, Activate/Pause, Test run (a phone
    from the test numbers) and the webhook URL.
  - **Live validation:** `validateGraph` marks bad nodes red and lists the issues.
- **Runs:** a table (contact masked, status, current node, started, outcome). The run view draws the graph read-only
  with the visited path highlighted and a step log (input, output, error, timings).
- The Program tab's "Default agent" relabels to "Default agent for leads outside a workflow".

## Test runs match production (founder, 2026-12-02)
A test must carry exactly the data a real run gets from its source. Every required field is required in the test too,
so a test shows how production will behave.
- **Workflows.** The test form is built from the trigger's declared inputs (`GET /executions/inputs`; a store or
  platform event has a fixed schema, `eventInputs`). Every required input is required in the test, checked by
  `coerceRow` per row. A non-dry test may reach only the program's test numbers; a dry test sends nothing and may use any
  number. A test runs the current draft through a negative-version snapshot, so no publish is needed.
- **Showcase test call** (Program tab).
  - It needs an agent and the fields a list row gives: `business_name`, `source`, and the category, city, owner name and
    language the list mapping carries, plus the agent's required inputs.
  - It builds the contact through the same row normaliser the import uses (`lib/outreach/import.ts`), then dials through
    the same path. The form marks all of these required.
- **Agent test jobs** already validate through `createJob` → `coerceInputs` like real jobs. A test pins that a test job
  and a real job reject the same missing inputs.

## Build split (three agents; file boundaries)
- **A: Jeffi Stores infrastructure and cost in the controller.** Not part of workflows; see its brief.
- **B1: engine.** Owns:
  - `controller-service/database/platform-only/**` (workflow tables and columns);
  - `controller-service/src/lib/outreach/workflows/**`, except `types.ts` and `node-manifest.ts`, which it may extend
    but not break;
  - the hook lines in `lib/outreach/{inbound.ts,agent/runtime.ts,agent/jobs.ts,agent/runs.ts,call-events.ts,build/run.ts,build/auto-publish.ts}`;
  - the two cron routes and the public webhook route;
  - tests under `controller-service/tests/lib/outreach/workflows/**`.
- **B2: API and UI.** Owns:
  - `controller-service/src/app/api/(admin)/admin/ecom/outreach/workflows/**`;
  - the outreach page tab wiring (`app/(controller)/controller/outreach/**`);
  - the new workflow components;
  - the "Default agent" label;
  - tests for its routes and components.
