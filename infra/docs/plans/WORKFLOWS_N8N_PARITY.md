# Controller workflows: n8n parity plan

Status: **built, not yet checked** (2026-12-04): WP0 and Phase 1 shipped in #660; Phases 2–4 written on `claude/n8n-plan-11031a`, waiting on checks and merge. WP4.5 (Code node) stays a decision. Founder decisions taken: 2 (structured fork/join) and 5 (AI runs for real in dry runs). Owner of the engine today: `controller-service/src/lib/outreach/workflows/`.
Earlier plans this one builds on: `OUTREACH_WORKFLOWS.md` (the design), `WORKFLOWS_UPGRADE.md` (retries, limits,
alerts, run log), `WORKFLOWS_PLATFORM.md` (the Workflows section, Executions, the node set; in progress),
`WORKFLOW_NODES_AUDIT.md` (per-node failure audit and the conformance suite), `WORKFLOWS_BEYOND_OUTREACH.md` (store
scope, later). The call-transcript work (voice node, run log,
execution detail) is a separate session and is not planned here.

## Summary

The workflow builder already covers more of n8n than it looks: versions with diff and restore, per-node retry with
back-off, per-node time limits (n8n has none), error exits and an error workflow, pinned outputs, re-run from a node,
limits, retention, a per-run page with every step and its log, sub-workflows, loops and waits on events. Its weak
points are under the hood and in the data model:

- **Robustness.** Two advancers can run the same node (the lease is not fenced and not renewed during a node), a
  timed-out node keeps running, a run that always throws is retried every 2 minutes for ever, events that arrive while
  a run is busy are lost, and every run advances one after another inside the dialler's cron.
- **Data model.** Runs must be about a contact, templates turn everything into text, there is one cursor per run (no
  parallel branches or Merge), and no list handling beyond a 50-item loop.
- **Building and debugging.** No input/output panel per node, no expression preview or drag-to-map, no "test this
  step", no copy/paste, undo or sticky notes.
- **Breadth.** No schedule trigger, generic webhook, respond-to-webhook or wait-for-webhook; no connections for HTTP
  auth; no insights.

The plan fixes them in that order, in four phases after a short split of the two big files. Each phase is up to five
packages with disjoint files, so sessions can build them at once.

| Phase | Packages | Theme | Priority |
| --- | --- | --- | --- |
| 0 | WP0 | Split `engine.ts` and `node-manifest.ts` into folders (no behaviour change) | P0, first |
| 1 | WP1.1 to WP1.5 | Fencing, abort, poison runs, subjects; own worker; event inbox; expressions; draft conflicts, export/import | P0 |
| 2 | WP2.1 to WP2.4 | Parallel branches and Merge; lists and fan-out; triggers and webhooks; callable and error workflows | P0/P1 |
| 3 | WP3.1 to WP3.4 | Node data panel and mapping; test a step and dry runs; canvas; runs UX | P1 |
| 4 | WP4.1 to WP4.5 | Connections; insights; tags and templates; AI depth; Code node (decision) | P2 |

## 1. How n8n works (what we compared against)

Read from n8n's repository (master, December 2026) and its docs. Paths are relative to the n8n repository.

- **Items through nodes.** Every connection carries an array of items (`INodeExecutionData`: `json`, `binary`,
  `pairedItem`, `error`; `packages/workflow/src/interfaces.ts`). A node runs once per arrival with all its input
  items and returns one array per output; an empty output ends that branch. `pairedItem` links each output item to the
  input item it came from, which is how `$('Node').item` finds "the matching item" in an earlier node
  (`getPairedItem`, `packages/workflow/src/workflow-data-proxy.ts`); the engine guesses the link when a node does not
  set it (`assignPairedItems`), and the guess is the usual source of "multiple matches" errors.
- **Engine.** `WorkflowExecute.processRunExecutionData` (`packages/core/src/execution-engine/workflow-execute.ts`)
  works a stack of nodes: depth first, siblings ordered by canvas position (v1). A node with several inputs runs when
  all have data, or with what it has when the stack empties (unless `requiredInputs` says otherwise). Each node's
  results are kept per run index (`runData[node][runIndex]`), and the whole execution is one serialised JSON
  (`IRunExecutionData`, `packages/workflow/src/run-execution-data/`), saved after every node only when progress saving
  is on (off by default).
- **Waits.** A waiting execution is one row with `waitTill`. The leader polls every 60 s and arms in-memory timers
  (`packages/cli/src/wait-tracker.ts`); waits under 65 s sleep in the process and are not saved; a resume that fails
  twice marks the execution `crashed`. Webhook and form resumes go to `/webhook-waiting/:id` with a resume token
  compared in constant time (`packages/cli/src/webhooks/waiting-webhooks.ts`).
- **Errors.** Per node: retry (2 to 5 tries, up to 5 s apart, every error class) and `onError` = stop, continue on the
  regular output, or continue on an extra error output. No per-node time limit; a workflow time limit that resets on
  every resume. An error workflow receives `{execution, workflow}` (`packages/cli/src/execution-lifecycle/execute-error-workflow.ts`).
- **Expressions.** `{{ }}` holds JavaScript, compiled by `@n8n/tournament` and run in a V8 isolate by default
  (`isolated-vm`, 5 s, 128 MB; `packages/@n8n/expression-runtime`) behind an AST sanitiser
  (`packages/workflow/src/expression-sandboxing.ts`), with Luxon, JMESPath and type extensions
  (`packages/workflow/src/extensions/`). Runtime type errors are swallowed and give an empty value.
- **Manual runs and partial execution.** The editor runs the workflow up to a node, reusing earlier results and pinned
  data (`runPartialWorkflow2`, `packages/core/src/execution-engine/partial-execution-utils/`); pinned data applies only
  to manual runs.
- **Scale and triggers.** Regular mode runs everything in one process. Queue mode puts executions on Redis (Bull v3)
  for worker processes, with webhook-only processes and, on Enterprise, several mains with a Redis leader key
  (`packages/cli/src/scaling/`). Bull's `maxStalledCount` is forced to 0, so a worker that dies mid-run fails its
  execution rather than re-running it. Schedule and poll triggers have moved to a durable scheduler in the database
  (`packages/@n8n/scheduler`, `packages/cli/src/scheduling/`): job rules and one task row per occurrence (unique on job
  and time), claimed with `FOR UPDATE SKIP LOCKED` under a lease with a fencing epoch, missed slots skipped, and a
  partial unique index on `execution_entity.deduplicationKey` so a redelivered occurrence cannot run twice. Poll
  cursors commit in the same transaction as the execution they produced.
- **Platform.** Workflows autosave drafts; publishing goes through an outbox table that a leased consumer applies
  (`packages/cli/src/workflows/publication/`). Executions are `execution_entity` rows plus one serialised data row,
  pruned by age (336 h) and count (10,000) with annotated executions kept
  (`packages/cli/src/services/pruning/`). A waiting execution is claimed for resume by compare-and-set on
  `resumeAttempts` (`packages/cli/src/executions/resume-attempt.service.ts`). Credentials are encrypted with envelope
  keys and blanked before they reach the UI (`packages/cli/src/credentials/credentials.service.ts`); OAuth refresh is
  single-flight per credential. Insights roll raw counts up by hour, day and week
  (`packages/modules/insights/backend`). Incoming webhooks have no rate limit and no idempotency key; the public API
  has an `Idempotency-Key` table (`packages/cli/src/idempotency/`).
- **Editor.** The node details view shows input, parameters and output side by side, with JSON, table and schema
  views and a schema even before the node has run (`packages/frontend/editor-ui/src/features/ndv/`). Dragging a field
  writes the expression; expressions preview live against the last run. Edited nodes mark everything after them as
  stale; pinned data is edited from the last good run; "Debug in editor" pins a past run's trigger output. Drafts
  autosave and conflicts are caught by a version check; one diff view serves history, reviews and AI edits. AI agents
  are clusters (model, memory, tools, output parser), tools run as real node executions, and the logs panel nests every
  model and tool call with its tokens (`packages/@n8n/nodes-langchain/`, `editor-ui/src/features/execution/logs/`).
- **Engine v2.** n8n is building a new engine (`packages/@n8n/engine`, marked "do not use") that moves towards what a
  durable per-subject engine needs: an execution as step rows, a pause as a step status, steps that return a wait
  declaration (`infra/docs/adr/ADR-20260902-steps-declare-waits.md`), a sweeper that fires due steps with
  `FOR UPDATE SKIP LOCKED`, fenced step claims (`claimStep` returns `attempt`; writes compare it,
  `src/execution/step-store.ts`), crash recovery by reconciliation rather than transactions (`AGENTS.md`,
  `src/reconciliation/reconciliation-sweeper.ts`, thresholds in `src/execution/staleness.ts`), resume tokens derived
  rather than stored, the workflow revision stored with the execution, and each sub-workflow as its own execution
  (`infra/docs/adr/ADR-20260904-*`, `ADR-20261020-run-a-sub-workflow-as-its-own-execution.md`). A durable scheduler
  (`packages/@n8n/scheduler`: write the work down before running it, claims and leases) and a durable poll cursor
  (cursor and new execution committed in one transaction, `packages/core/src/execution-engine/poll-cursor-hooks.ts`)
  follow the same idea. This plan copies those ideas, not v1's.

## 2. Capability matrix

Status: **Have** (matches n8n), **Better** (ours goes further), **Partial**, **Missing**, **Skip** (deliberately not
copied, section 8). Priority: P0 robustness and data model, P1 building and debugging, P2 breadth. n8n paths are
relative to the n8n repository; ours to `controller-service/src/lib/outreach/workflows/` unless written in full.

### 2.1 Execution core

| Capability | n8n | Ours today | Status | Build | Pri | WP |
| --- | --- | --- | --- | --- | --- | --- |
| Durable waits | `waitTill` row, leader polls every 60 s and arms in-memory timers; waits under 65 s sleep in process (`cli/src/wait-tracker.ts`) | Every wait and delay is a row (`wake_at`), advanced by the 2-minute cron | Better | Own worker every minute | P0 | 1.2 |
| One advancer per run | v1: in-process; resume claimed by compare-and-set on `resumeAttempts`; v2: `claimStep` returns `attempt`, writes compare it (`@n8n/engine/src/execution/step-store.ts`) | 90 s lease, not renewed during a node, writes not fenced (`engine.ts` 40, 156) | Partial | `lease_token` fencing, 30 s heartbeat | P0 | 1.1 |
| Cancel a running node | `PCancelable` plus `AbortController` reach the nodes | Time limit races the node; the node is not stopped (`engine.ts` 310) | Partial | `ctx.signal` to `fetch` and AI calls | P0 | 1.1 |
| Poison runs | 2 resume attempts, then `crashed` (`executions/resume-attempt.service.ts`); auto-deactivate after 3 crashes (opt-in) | An advance that throws is retried every 2 min for ever (`engine.ts` 406) | Missing | Back-off 2/4/8/16 min, fail at 5 with `engine_error`, alert | P0 | 1.1 |
| Crash recovery | Rebuild from event-log files at start, mark `crashed`; queue recovery every 3 h; v2 reconciliation sweeper | Expired lease makes the run due again; nothing detects stuck rows | Partial | Lease expiry plus fencing; worker health card | P0 | 1.1, 4.2 |
| Throughput and isolation | Queue mode: Bull on Redis, workers (concurrency 10), webhook processes | One run after another inside the dialler's cron, 200 a tick, 120 s budget (`engine.ts` 777) | Partial | `/api/internal/workflows/worker` every minute, 5 at once, own budget | P0 | 1.2 |
| Concurrency limits | `N8N_CONCURRENCY_PRODUCTION_LIMIT`, instance-wide, regular mode only | Per workflow: concurrent runs and runs per hour (`engine.ts` 325) | Better | Keep | – | – |
| Execution data size | One serialised blob per execution; 16 MiB body cap; size columns | Step input/output capped at 8 KB; run context unbounded (`engine.ts` 141) | Partial | 32 KB per output, 512 KB per run, visible truncation | P0 | 1.1 |
| Version pinned to a run | `workflowVersionId` on the execution | `workflow_runs.version_id` | Have | Keep | – | – |
| Run without a subject | Every execution | Contacts only (`runs.ts` 179) | Missing | Subject `none` and other types; nodes declare `needsContact` | P0 | 1.1 |
| Pool and locks | Separate DB pool per process | 3-connection pool; per-phone lock holds a transaction across network calls (`engine.ts` 278) | Partial | Pool size from env (8 for the controller) | P0 | 1.1 |

### 2.2 Data model and expressions

| Capability | n8n | Ours today | Status | Build | Pri | WP |
| --- | --- | --- | --- | --- | --- | --- |
| Items through every node | Arrays of items, one call per node run (`workflow/src/interfaces.ts`) | One subject per run; node outputs are objects | Skip | Lists as values plus fan-out to child runs | P0 | 2.2 |
| Item pairing | `pairedItem` lineage, guessed when missing (`workflow-data-proxy.ts`) | Not needed (one subject) | Skip | – | – | – |
| Several outputs | Per node, any number | Named ports per node | Have | Keep | – | – |
| Several inputs, Merge | Merge v3: append, by fields, by position, combinations, SQL, choose branch | One cursor per run, no join | Missing | `flow.parallel` and `flow.merge` (all, first, N; time limit) | P0 | 2.1 |
| Expressions | JavaScript in `{{ }}` in a V8 isolate; Luxon, JMESPath, type extensions | `{{path}}` only; everything becomes text (`template.ts`) | Partial | `{{= }}` JSONata: typed, functions, time box | P0 | 1.4 |
| Expression variables | `$json`, `$('Node')`, `$input`, `$now`, `$vars`, `$execution`, `$workflow` | `{{contact}}`, `{{trigger}}`, `{{vars}}`, `{{nodes.<id>}}`, `{{env}}` | Partial | `$contact`, `$trigger`, `$vars`, `$nodes`, `$env`, `$run`, `$now` | P0 | 1.4 |
| Variables | `$vars`, licensed (`variables` table) | Workflow variables `{{env.NAME}}` | Have | Keep | – | – |
| Binary data | Stored by reference (filesystem, S3, Azure, DB), deleted with the execution | Media are URLs in config and outputs | Partial | Keep references; private prefix and signed URLs when a node needs a file value | P2 | – |
| Static data | `getStaticData`, saved at the end of production runs, unlocked | None | Missing | Schedule cursors in `workflow_schedules`; AI memory in `workflow_memory` | P2 | 2.3, 4.4 |
| Custom execution data | `$execution.customData`, 10 keys, searchable | None | Missing | `run.meta` node, searchable columns | P1 | 3.4 |

### 2.3 Flow control and data nodes

| Capability | n8n | Ours today | Status | Build | Pri | WP |
| --- | --- | --- | --- | --- | --- | --- |
| IF, Switch, Filter | Filter engine, typed operators, strict or loose types | `logic.if`, `logic.switch` | Have | Shared conditions editor | P1 | 2.2 |
| Loop | Loop Over Items with batch size, state in node context | `flow.loop`, 50 items, list parsed from text | Partial | Typed lists; `flow.for_each_run` fan-out | P0 | 2.2 |
| Wait | Time, until a date, webhook, form | `flow.wait_until`, `wait.reply`, `wait.event`, `wait.any`, `human.approval` | Partial | `wait.webhook` with a signed resume URL | P1 | 2.3 |
| Sub-workflow | Execute Workflow, typed inputs, once or per item, returns the child's last node | `flow.subworkflow`, same contact, depth 3, result is status only | Partial | Typed inputs, `workflow.return`, fan-out | P1 | 2.4, 2.2 |
| Stop and Error | Throws a node error | `flow.stop` | Have | Keep | – | – |
| Set, Date and Time, Crypto | Nodes | `data.transform`, `data.date`, `data.math`, `data.json`, `data.random` | Have | Expressions cover the rest | – | 1.4 |
| List nodes | Split Out, Aggregate, Summarize, Sort, Limit, Remove Duplicates, Compare Datasets | `list.add` only | Missing | `list.filter/sort/limit/dedupe/aggregate/split_out/merge/compare/find` | P0 | 2.2 |
| Remove duplicates across runs | `processed_data` hashes, FIFO 10,000, unlocked | `flow.dedupe` (once per contact in a window, reads earlier runs) | Have | Keep | – | – |
| A/B split, business hours | None built in | `flow.split`, `flow.business_hours` | Better | Keep | – | – |

### 2.4 Triggers and webhooks

| Capability | n8n | Ours today | Status | Build | Pri | WP |
| --- | --- | --- | --- | --- | --- | --- |
| Manual and list starts | Manual trigger | `trigger.manual`, `trigger.list`, test and production executions with CSV | Better | Keep | – | – |
| Schedule | Durable scheduler: task per occurrence, `SKIP LOCKED`, fencing epoch, misfires skipped, dedupe key (`@n8n/scheduler`) | Executions can be scheduled over a list; no schedule trigger | Missing | `trigger.schedule`, `workflow_schedules`, `source_ref sched:` | P1 | 2.3 |
| App events | Trigger and poll nodes; durable poll cursor committed with the execution | `trigger.event` from store events, polled every 10 min with a 180-minute look-back, de-duplicated by `source_ref` | Have | Move to the worker | P1 | 1.2 |
| Webhook trigger | Paths in `webhook_entity`, auth none/basic/header/JWT, IP allow-list, 16 MiB body cap | Token header, phone required, no body cap (`app/api/(public)/webhooks/outreach-workflows/[id]/route.ts`) | Partial | 256 KB cap, HMAC option, generic body, subject `none` | P0 | 2.3 |
| Webhook idempotency | None on webhooks; public API has `Idempotency-Key` (12 h, 409, 422) | None | Missing | `Idempotency-Key` 24 h, 422 on another body | P0 | 2.3 |
| Response modes | Immediately, last node, Respond to Webhook node, streaming | Returns the run id | Partial | Immediately, when finished (25 s), `webhook.respond` | P1 | 2.3 |
| Test URL | `/webhook-test`, 2-minute listen held in a cache | None | Missing | Listen window in the DB, sample becomes the trigger's pinned output | P1 | 2.3 |
| Inbound message trigger | Chat trigger | Inbound WhatsApp resumes waits only | Missing | `trigger.message` | P1 | 2.3 |
| Error Trigger | Starts on another workflow's failure | Error workflow setting, contact runs only | Partial | `trigger.error`, any subject, global default | P1 | 2.4 |
| Form trigger | `/form`, multi-page | None | Skip | Approvals and WhatsApp buttons cover human input | – | – |

### 2.5 Errors and retries

| Capability | n8n | Ours today | Status | Build | Pri | WP |
| --- | --- | --- | --- | --- | --- | --- |
| Retry on fail | 2 to 5 tries, at most 5 s apart, in process, every error class | 2 to 10 attempts, fixed or exponential, up to a day, durable, skips non-retryable codes | Better | Keep | – | – |
| Node time limit | None | 1 to 600 s | Better | Add abort | P0 | 1.1 |
| Workflow time limit | `executionTimeout`, max 1 h, resets on every resume | `runTimeoutMinutes` over the whole run | Better | Keep | – | – |
| On error | Stop, continue on the regular output, continue on an error output | Error exits on nodes that declare them, else the run fails | Partial | Per-node `onError`: stop, continue, error output | P0 | 1.1 |
| Error workflow payload | `{execution{id, url, error, lastNodeExecuted, mode, retryOf}, workflow}` | Failed run id and error to a contact run | Partial | Same payload, any subject | P1 | 1.1, 2.4 |
| Alerts | Log streaming, email on auto-deactivation | Bell alert on failure | Have | Failure-rate and lag alerts | P2 | 4.2 |

### 2.6 Building and debugging

| Capability | n8n | Ours today | Status | Build | Pri | WP |
| --- | --- | --- | --- | --- | --- | --- |
| Node panel with input and output | NDV: input, parameters, output; JSON, table and schema views; run picker; output schema shown before a run (`editor-ui/src/features/ndv/`) | Inspector form only (`ui/workflows/Inspector.tsx`) | Missing | `NodeDataPanel` with the three panes | P1 | 3.1 |
| Drag to map | Drag a field from input into a parameter | `TemplateHint` inserts `{{nodes.x}}` | Partial | Drag a field to write the path or expression | P1 | 3.1 |
| Expression editor | CodeMirror inline and full editors, autocomplete, live result against the last run (`useExpressionEditor.ts`) | None | Missing | Fixed or expression switch, live preview against a chosen run | P1 | 3.1 |
| Execute one step | Partial execution up to a node, reusing earlier data (`partial-execution-utils/`) | Whole test runs only | Missing | Test a step on sample input, dry | P1 | 3.2 |
| Pinned data | Per node, manual runs only, editable | Pin a node's output from a run; test runs only | Have | Edit the pinned JSON | P1 | 3.1 |
| Manual runs | Real runs, saved by setting | Test executions on test numbers | Partial | Dry runs that never send | P1 | 3.2 |
| Debug in editor | Pins a past run's trigger output on the draft (`useExecutionDebugging.ts`) | None | Missing | Open a run on the canvas with its outputs | P1 | 3.3 |
| Canvas tools | Sticky notes, copy/paste as JSON, 100-step undo, dagre tidy-up, stale-output badges, edge item counts, shortcuts | Drag, connect, delete | Missing | All of them | P1 | 3.3 |
| Concurrent editing | Autosave drafts; `versionId` check (409) opens a conflict dialog; single-writer lock with presence (`@n8n/crdt` exists but the editor does not use it) | Last write wins | Missing | `draft_rev`, 409 and reload | P0 | 1.5 |
| Mobile editing | Desktop | Desktop only | Have | – | – | – |

### 2.7 Executions

| Capability | n8n | Ours today | Status | Build | Pri | WP |
| --- | --- | --- | --- | --- | --- | --- |
| List and filters | Status, workflow, time, custom data, annotations; cursor pagination | Run search by workflow, status, source, test, execution, time and text (contact, error, outcome) (`runs.ts` 354) | Have | Filter by notes, tags and meta | P1 | 3.4 |
| Per-run view | Canvas with each node's runs | Run page: every step's input, output and log | Better | Branch lanes, inbox events | P1 | 3.4 |
| Retry | From the failed node, with saved or latest workflow (latest draft) | Re-run, re-run from a node, original or latest published version | Better | Bulk re-run on a filter | P1 | 3.4 |
| Annotations | Vote, note, tags; kept past pruning | None | Missing | Notes and tags, kept past retention | P1 | 3.4 |
| Retention | 336 h or 10,000, soft then hard delete | Days per workflow or global, batched | Have | Stats survive retention | P2 | 4.2 |
| Save settings | Save success, error, manual, progress per workflow | Every step is saved | Better | Keep | – | – |
| Insights | Runs, failure rate, run time, time saved; hourly, daily, weekly roll-ups | None | Missing | `workflow_stats_daily`, Insights tab | P2 | 4.2 |
| Metrics and log streaming | `/metrics`, log streaming to webhook, syslog, Sentry | Run logs in the DB, structured logs read by Coroot | Partial | Worker health card; no streaming | P2 | 4.2 |

### 2.8 Platform

| Capability | n8n | Ours today | Status | Build | Pri | WP |
| --- | --- | --- | --- | --- | --- | --- |
| Versions | History per save; publish through an outbox | Draft plus immutable published versions, diff, restore | Have | Notes on versions; publish once per change | P0 | 1.5 |
| Import and export | Workflow JSON, CLI | None | Missing | `jeffi-workflow` v1 file with `requires`; duplicate | P0 | 1.5 |
| Credentials | Encrypted store, types, OAuth, test, sharing, external secret stores | `{{secrets.NAME}}` from env, HTTP headers only | Partial | Connections that name secrets; auth kinds; test; used-by | P2 | 4.1 |
| Tags and folders | Tags, nested folders | None | Missing | Tags and one folder level | P2 | 4.3 |
| Templates | Gallery from n8n's API | 7 built-in starting graphs cloned on create (`templates.ts`) | Partial | Templates as export files with a setup step | P2 | 4.3 |
| Sharing and roles | Projects, owner/editor/viewer, licensed | Outreach read/write scopes, team roles | Have | Keep | – | – |
| Source control, environments | Git push and pull, licensed | None | Skip | Export files cover review | – | – |
| CLI and public API | `export`, `import`, `execute`; `/api/v1` | Admin API | Skip | – | – | – |

### 2.9 Code and AI

| Capability | n8n | Ours today | Status | Build | Pri | WP |
| --- | --- | --- | --- | --- | --- | --- |
| Code node | JavaScript and Python in task-runner processes, allow-listed modules | None | Missing | Decision 3 | – | 4.5 |
| AI agent | Agent with model, memory, tools and output-parser sub-nodes; tools run as real node executions; `$fromAI()` builds tool schemas; workflows as tools; MCP client and server | `ai.agent`, `agent.router`, `agent.team` with skills and tools, through the gateway | Partial | Workflows as tools, memory, structured output, cost per run | P2 | 4.4 |
| AI utility nodes | Text classifier, information extractor, sentiment, summarisation chains | `ai.classify/extract/summarize/translate/sentiment/generate/score/decide/answer/moderate` | Have | Keep | – | – |
| Vector stores and RAG | Many stores, embeddings, retrievers | `ai.answer` over the platform's knowledge | Partial | Not planned | – | – |
| Evaluations | Evaluation trigger over a data table, metrics, run comparison | None | Missing | Later, after 4.4 | – | – |

## 3. Our engine today: resilience audit

What was read: `lib/outreach/workflows/` (engine, runs, executions, store, template, graph, validate, run-log,
retention, send-once and the flow nodes), the two outreach crons, the workflow webhook route, the workflow tables in
`controller-service/database/`, and the four earlier plans. Line numbers are as of `f6501bc7d`.

| # | Area | What happens today | Risk | Fixed by |
| --- | --- | --- | --- | --- |
| R1 | Leases | `claim()` takes a 90 s lease; `save(run, true)` renews it after each node. Nothing renews it while a node runs, and node time limits go up to 600 s (`engine.ts` 40, 310). `save()` checks only that the run is open, not that the caller still holds the lease (156). | A node that runs past 90 s (an AI agent, a slow HTTP call) lets the cron claim the run and run the same node again; both then write the run. Send-once markers cover WhatsApp only. | WP1.1 (fencing token, heartbeat) |
| R2 | Time limits | `withTimeout` races the node against a timer; the node is not told to stop (310). | A timed-out HTTP call or AI request still completes its side effect after the run moved on. | WP1.1 (`ctx.signal`) |
| R3 | Poison runs | An advance that throws pushes the lease 2 min and the cron tries again, for ever (406). | A run that always throws (bad data, a bug) is retried every 2 min indefinitely and never surfaces as failed. | WP1.1 (cap at 5, back-off, alert) |
| R4 | Lost events | `emitWorkflowEvent` is not stored. It resumes the newest matching wait only if `claim()` succeeds (688). | An event arriving while the run is mid-advance (leased) is dropped; a reply arriving between the send step and the wait parking is dropped; the run then sits until its timeout. | WP1.3 (inbox, `wait.since`) |
| R5 | Doubled events | No dedupe key on events. | A provider redelivery (WhatsApp, call status) can resume a later wait of the same kind. | WP1.3 (`dedupe_key`) |
| R6 | Throughput | Due runs advance one after another inside `/api/cron/outreach-calls` (every 2 min, `maxDuration` 120 s), after the dialler, jobs and agent tasks; 200 runs a tick (777). Executions start from the 10-minute triggers cron. | Under load the tick runs out of time and runs fall behind; a "now" test execution can wait 10 min to start; workflow trouble and dialler trouble share one failure. | WP1.2 (own worker, parallel, every minute) |
| R7 | Pool | The engine and the per-phone lock use the control-plane pool (`max` 3, 8 s connect timeout); the lock holds a transaction for the whole node, network calls included (278). | Two channel nodes in one process can starve the pool (already seen in a test execution, WORKFLOWS_UPGRADE.md). | WP1.1 (pool size from `CONTROL_PLANE_POOL_MAX`) |
| R8 | Context growth | Every node output is kept on `workflow_runs.context` and the whole context is rewritten on every save; only step rows are capped (8 KB) (138). | A loop or a big HTTP answer makes every save larger; no limit. | WP1.1 (32 KB per output, 512 KB per run) |
| R9 | Subjects | `startRun` refuses anything but a contact (`runs.ts` 179); every node loads the contact (513); events and error workflows are contact-only. | No schedules, generic webhooks or no-subject runs, though the tables allow them. | WP1.1, WP1.3, WP2.3 |
| R10 | Single cursor | One `current_node_id` per run. | No parallel branches or joins (n8n's Merge). | WP2.1 |
| R11 | Draft overwrite | `PATCH` is last-write-wins; autosave is serialised per tab only. | Two people (or two tabs) editing a workflow overwrite each other silently. | WP1.5 (`draft_rev`) |
| R12 | Publish | Publishing an unchanged draft makes a copy; two publishes at once collide on the version number (open in WORKFLOWS_UPGRADE.md). | Noise in history; a failed publish under a race. | WP1.5 |
| R13 | Webhook | No body cap before `request.json()`, no idempotency key, phone required, no signature option, no response mode, no test URL. | Memory abuse; a caller's retry after a finished run starts a second run; only contact-shaped callers. | WP2.3 |
| R14 | Expressions | `{{path}}` only; every value becomes text. | Numbers, lists and conditions need special nodes (`data.math`, `data.json`); `flow.loop` parses lists back from text. | WP1.4 |
| R15 | Retries | Node retry (2 to 10 attempts, fixed or exponential, up to 1 day) is solid; replays of SMS, email and links take `send_unconfirmed` by design. | None beyond R1. | (kept) |
| R16 | Run time limit, limits, alerts, retention, run log | In place (WORKFLOWS_UPGRADE.md) and sound. Retention deletes in batches, logs are buffered per advance, secrets and phones are redacted. | Stats vanish with retention (no history of rates). | WP4.2 |

Matches n8n already (kept as is): published versions vs draft, per-node retry with wait, error exits and an error
workflow, node time limits, run time limit, turned-off nodes, pinned outputs (test runs), re-run and re-run from a
node with the original or latest version, version diff and restore, workflow variables, platform secrets with
redaction, retention by age, concurrency and hourly limits, run search, per-run page with every step's input, output
and log, sub-workflows, loops, waits on events with time-outs, approvals.

## 4. Target design

The choices every package follows. Where they differ from n8n, the reason is in section 8.

1. **A run is one subject over time.** Outreach runs follow one contact for days; that stays. A subject may now be
   `none` (schedules, generic webhooks, callable workflows) or any of the types the tables already allow. Lists are
   values inside a run, handled by list nodes; large per-item work becomes child runs (fan-out), each with its own
   state, retries and log. There is no item pairing to get wrong.
2. **Everything durable lives in Postgres.** Every wait, retry pause and event is a row; nothing sleeps in memory.
   A run is advanced only under a lease with a fencing token (as n8n v2's `claimStep` with `attempt`); due work is
   picked with `FOR UPDATE SKIP LOCKED`; crash recovery is a sweep that finds expired leases and stuck rows
   (reconciliation, as n8n v2) rather than long transactions. No Redis, no leader election.
3. **Write the work down before doing it.** Incoming events go to an inbox before they resume anything; schedules
   record the slot they fired; webhooks record the idempotency key with the run they started. A redelivery or a
   restart then finds the record instead of acting twice.
4. **A run keeps the version it started on.** Already true (`workflow_runs.version_id`); re-runs choose original or
   latest. Exports carry the graph, never secrets.
5. **Bounded everything.** Steps per advance and per run (already), output and context size, list sizes, expression
   time and depth, webhook body size, fan-out size, bulk actions. A limit that is hit fails or truncates visibly, never
   silently.
6. **Typed expressions, not code.** `{{path}}` stays and keeps its meaning. `{{= expression}}` is JSONata: it returns
   real numbers, lists and objects, runs in the browser for preview and on the server with a time box, and cannot reach
   the network, files or secrets.
7. **Structured branches.** A fork starts named branches; a Merge waits for all, the first, or N of them, with a time
   limit. No implicit "run with what has arrived" as n8n v1 does when its stack empties.
8. **Testing never sends.** n8n's manual runs are real runs. Ours are dry runs: channel nodes render the message and
   record what they would send; HTTP calls are made only when the node allows it in tests; AI nodes run (decision 5).
   Pinned outputs still apply.
9. **Secrets by name.** Platform keys stay in the secret stores. Workflows and connections refer to them by name; the
   UI never shows or stores a value. Store owners' own accounts stay in the tenant's integrations.

## 5. Phases and work packages

Five phases. Phase 0 is one short package that makes the rest parallel. In each later phase up to five sessions work at
once; a phase starts when the previous one is merged into `feat/feature-release` (one exception is marked). Every
package:

- works on its own branch, commits signed, no push; the main session merges;
- owns the files listed under **Owns**; it may change files under **Shared (additive)** only in the way stated there;
  it touches nothing else;
- follows CLAUDE.md for the DB (new tables in their own file under `controller-service/database/tables/`, keys and
  checks appended to `constraints.sql`, indexes to `indexes.sql`, foreign keys to `foreign-keys.sql`, each appended
  block headed `-- WP<id>: <title>`; no migration for new tables, columns or indexes);
- adds the tests the ratchets need: every new `route.ts` imported by a test (`infra/scripts/check-route-tests.mjs`), every new
  component under `src/components/**` or `*Client.tsx` imported by a test (`infra/scripts/check-component-tests.mjs`); write
  routes call `outreachGuard(req, 'write')`; client components that change data call `useCanWrite(`. Beyond that, tests
  only where the "done when" needs proof (engine resilience cases go in the existing test files);
- runs no checks itself (no tsc, lint, tests, build, formatter); the main session runs them once per merge.

Reserved while the call-transcript session is open (do not edit until it is merged): `nodes/voice.ts`, `run-log.ts`,
`components/outreach/runs/RunTimeline.tsx`, `components/outreach/runs/RunPage.tsx`,
`components/outreach/executions/ExecutionDetail.tsx`.

Paths below are relative to `controller-service/src/lib/outreach/workflows/` (**lib**),
`controller-service/src/components/outreach/` (**ui**), `controller-service/src/app/api/(admin)/admin/ecom/outreach/`
(**api**) and `controller-service/database/` (**db**), unless written in full.

### Phase 0: make the engine splittable (one session, before everything else)

**WP0 Engine and manifest split** · P0 · no behaviour change
- **Owns:** lib `engine.ts`, new lib `engine/`, lib `node-manifest.ts`, new lib `node-manifest/`.
- **Goal:** turn the two files every package would otherwise edit into folders, so later packages own separate files.
- **Design:** `engine.ts` becomes a barrel that re-exports today's public names (`advanceRun`, `emitWorkflowEvent`,
  `emitSiteEvent`, `findWaitingContactByPhone`, `runDueWorkflows`, `failTimedOutRuns`, `startEventTriggeredRuns`), so no
  importer changes. Code moves, unchanged, into `engine/state.ts` (load, scope, claim, save, recordStep, finish),
  `engine/drive.ts` (advanceRun, drive, follow, applyOutput), `engine/execute.ts` (execute, gate, withPhoneLock,
  withTimeout, retryable), `engine/admission.ts`, `engine/failure.ts` (onFailure, alerts), `engine/events.ts`
  (emit, resumeFor, keepWaiting, matches, findWaitingContactByPhone), `engine/cron.ts` (runDueWorkflows, list starts,
  failTimedOutRuns, startEventTriggeredRuns). `node-manifest.ts` stays the import path and re-exports; the entries
  move to one file per category (`node-manifest/{triggers,messages,voice,wait,logic,flow,data,ai,people,store,showcase,contact,integration}.ts`)
  and the types to `node-manifest/types.ts`; `NODE_MANIFEST` is their spread, and the palette keeps today's order. Both stay
  free of runtime imports beyond each other (the canvas bundles them).
- **DB:** none. **Tests:** none new; existing ones must pass unchanged (a test that mocks a moved internal is pointed at
  its new module).
- **Done when:** `git diff -M --stat` shows moves and the two barrels only.

### Phase 1: robustness (P0), five sessions in parallel

**WP1.1 Runtime core: fencing, abort, poison runs, subjects** · P0
- **Owns:** lib `engine/state.ts`, `engine/drive.ts`, `engine/execute.ts`, `engine/admission.ts`, `engine/failure.ts`,
  lib `nodes/types.ts`, lib `nodes/shared.ts`, lib `runs.ts` (startRun and its checks only).
- **Shared (additive):** lib `types.ts` (new fields and types), lib `store.ts` `nodeExtras` (keep `settings.onError`),
  lib `validate.ts` (one block for `onError` and `needsContact`), lib `node-manifest/types.ts` (`needsContact` flag) and
  the category files (set the flag), lib `nodes/http.ts` and `nodes/ai-util.ts` (pass `ctx.signal` to `fetch`),
  `infra/shared/store-core/src/lib/tenant-registry/shared.ts` (pool size from env), `infra/deploy/k8s/platform/40-controller-service.yaml`
  (the env value).
- **Goal:** one advancer per run, provably; nodes that stop when they should; runs that cannot loop for ever; runs that
  need no contact.
- **Design:**
  - **Fencing token.** `claim()` sets `lease_token = gen_random_uuid()` and returns it; every `save()`, step write and
    lease renewal adds `AND lease_token = $token`. A writer that lost its lease gets 0 rows and stops (logged
    "lease lost"). Today `save()` checks only the status, so two advancers can both write.
  - **Heartbeat.** While a node runs, renew the lease every 30 s (same fenced UPDATE). The lease stays 90 s; node
    time limits (up to 600 s) no longer outlive it.
  - **Abort.** `NodeContext.signal` (an `AbortSignal`) fires on the node's time limit, on cancel (the heartbeat reads
    the status) and on a lost lease. `http.request` and the AI helpers pass it to `fetch`. The late answer of a node
    that ignores it is still dropped, as today.
  - **Poison runs.** `advance_errors` counts consecutive advances that threw; the back-off grows 2, 4, 8, 16 min; at 5
    the run fails with `engine_error: <message>` and raises the failure alert. A good save resets it.
  - **Context budget.** A node output kept on the run context is capped at 32 KB (above that the context keeps
    `{ truncated: true, preview, stepSeq }` and the full output stays on the step, whose cap goes from 8 KB to 64 KB).
    The run context is capped at 512 KB; past it the run fails with `context_too_large` instead of bloating every save.
  - **Subjects beyond contacts.** `startRun` accepts subject `none` (schedules, webhooks without a phone). Manifest flag
    `needsContact` (true for message, voice, contact, showcase and people nodes and any `channel` node). The engine
    loads the contact only for runs of subject `contact`; a `needsContact` node in a run without one fails `no_contact`
    before it runs; `validate.ts` errors at publish when the trigger can start runs without a contact and the graph has
    such nodes. Nodes keep `ctx.contact` typed as today: the engine passes it only to nodes that need it and a frozen
    empty placeholder to the rest, so no node file changes.
  - **Per-node `onError`** (n8n's setting): `stop` (fail the run), `continue` (take the first regular exit with
    `{ error }` in the output) or `errorOutput` (today's behaviour for nodes with an `error` exit, the default).
  - **Error workflow for any subject.** `onFailure` starts the error workflow for runs of any subject (subject `none`
    when the failed run has no contact) with `{ failedRunId, workflowId, nodeId, error }`; WP2.4 adds the
    `trigger.error` node and a platform default on top.
  - **Pool.** `controlPlanePool()` takes its size from `CONTROL_PLANE_POOL_MAX` (default stays 3); the controller's
    deployment sets 8 once the database's `max_connections` is checked against 2 replicas plus every other pod's pools
    (see Risks). The per-phone lock keeps its transaction (the job runner serialises on the same advisory key), so the
    bigger pool is what removes the starvation in WORKFLOWS_UPGRADE.md; a lock that holds no connection across network
    calls is a later change to the job runner too.
  - Sets `wait.since` (the start of the advance that parks) on every wait, for WP1.3.
- **DB:** `workflow_runs.lease_token uuid`, `workflow_runs.advance_errors integer NOT NULL DEFAULT 0`,
  `workflow_runs.last_advance_error text`.
- **Tests:** cases in `engine-resilience.test.ts`: two advancers on one run (the second writes nothing), heartbeat past
  90 s, abort on time limit and on cancel, poison run fails at 5, context cap, a subject `none` run, `onError`.
- **Done when:** the cases above pass, and a `none` run through logic, data and HTTP nodes completes while publishing
  one with a WhatsApp node is refused.

**WP1.2 Workflow worker: throughput and isolation** · P0
- **Owns:** lib `engine/cron.ts`, new lib `worker.ts`, new route
  `controller-service/src/app/api/(internal)/internal/workflows/worker/route.ts`,
  `controller-service/src/app/api/(internal)/cron/outreach-calls/route.ts` and `.../cron/outreach-triggers/route.ts`
  (remove the workflow steps), lib `executions.ts` (`startDueExecutions` pacing only).
- **Shared (additive):** `infra/shared/store-core/src/lib/shared/cron-jobs.ts` (one job), `infra/deploy/k8s/platform/cronjobs.yaml`
  (one CronJob), lib `retention.ts` (called from the worker; no logic change).
- **Goal:** workflows stop sharing a 2-minute, 120-second cron with the dialler; due runs are picked in parallel and
  safely by more than one caller; lag is visible.
- **Design:**
  - `GET /api/internal/workflows/worker` (cron secret), every minute from the k8s CronJob and the in-app scheduler.
    One call works for up to 50 s in phases with their own budgets: due runs, executions due (today every 10 min, so a
    test execution "now" waits up to 10 min), list-trigger starts, store-event starts (keeps its 10-min cadence through
    a last-run stamp), run time limits, retention (hourly, as today), and the hooks later packages add (schedules,
    event inbox).
  - Due runs: candidates by `wake_at` (index exists), claimed through `advanceRun` (its lease decides), 5 at a time
    (a small concurrency limiter, no new dependency), so two replicas or two overlapping calls never double-advance.
    No global advisory lock.
  - Stops taking work at 45 s; anything unfinished keeps its lease and is picked again.
  - Reports `{ claimed, advanced, failed, lagSeconds, phases }`; the cron recorder already stores each call. Lag (the
    oldest overdue `wake_at`) over 10 min raises one bell alert (deduped like failure alerts).
  - Events still advance runs at once; the worker is the fallback and the clock.
- **DB:** none.
- **Tests:** the new route (ratchet), worker phases with a fake clock, two concurrent calls.
- **Done when:** the outreach crons no longer touch workflows; 1,000 due runs on the local DB drain in a few minutes;
  two worker calls at once never advance one run twice; lag shows in the worker's answer.

**WP1.3 Event inbox: no lost or doubled events** · P0
- **Owns:** lib `engine/events.ts`, new lib `inbox.ts`, new db `tables/workflow-events.sql`.
- **Shared (additive):** the emitters pass an optional `dedupeKey` (no other change): `lib/outreach/inbound.ts`
  (WhatsApp message id), `lib/outreach/call-events.ts` (call id + status), `lib/outreach/agent/finished.ts`,
  `lib/outreach/build/run.ts`, `lib/outreach/build/auto-publish.ts`, `lib/outreach/agent/tools/showcase.ts`, api
  `workflows/runs/[runId]/decision/route.ts`; lib `worker.ts` (one call to `drainInbox()`), lib `retention.ts`
  (delete delivered and expired events after 7 days), lib `types.ts` (`WorkflowEvent.dedupeKey?`).
- **Goal:** an event that reaches the platform reaches its waiting run exactly once.
- **Design:**
  - `emitWorkflowEvent` first inserts into `workflow_events` (`ON CONFLICT (dedupe_key) DO NOTHING`: a provider
    redelivery is a no-op), then delivers. Delivered → `delivered`, with `run_id`. The waiting run was leased at that
    moment (it is mid-advance) → stays `pending` with `next_attempt_at` 15 s on; `drainInbox()` (worker, every minute,
    and after each delivery) retries it. No run waits for it → `unmatched`, kept 15 min, then `expired`.
  - **Reply before park.** A run that sends and then waits parks a moment after the send; a fast reply lands in that
    gap and is lost today. A pending or unmatched event satisfies a wait when `event.created_at >= wait.since` (set by
    WP1.1 to the start of the advance that parked). The drain checks every newly parked run against those events.
  - Delivery choice is unchanged (the newest matching wait for a subject), now for any subject type, so `none` runs
    can wait on keyed events (`custom` with a match, `wait.webhook` from WP2.3).
  - Every event in and its fate is a run-log line; the inbox gives the run page an "events" list later (WP3.4).
- **DB:** `workflow_events (id bigint, kind text, subject_type text, subject_id text, data jsonb, dedupe_key text,
  status text, run_id uuid, attempts integer, next_attempt_at timestamptz, created_at timestamptz, delivered_at
  timestamptz)`; unique `dedupe_key` where not null; indexes `(subject_type, subject_id, status)`,
  `(status, next_attempt_at)`; FK `run_id` → `workflow_runs` on delete set null; status check
  (`pending`, `delivered`, `unmatched`, `expired`).
- **Tests:** in `engine.test.ts` / `wait-any-engine.test.ts`: an event while the run is leased is delivered after the
  lease; a reply between send and park resumes the wait; the same provider id twice resumes once.
- **Done when:** those three races pass on the DB-backed tier.

**WP1.4 Expressions: typed values and functions** · P0 (data model)
- **Owns:** lib `template.ts`, new lib `expr/`, lib `trigger-inputs.ts`.
- **Shared (additive):** lib `validate.ts` (one block: expression syntax and unknown names), root `package.json`
  (one dependency, if the founder picks JSONata).
- **Goal:** a value can be computed, not only copied: arithmetic, conditions, dates, list functions, typed results.
- **Design:**
  - Keep `{{path}}` exactly as it is. Add `{{= expression }}`. A field whose whole value is one `{{= }}` keeps the
    result's type (list, object, number, boolean), which is what loops, list nodes and numeric fields need; inside
    longer text the result is shown as text (n8n does the same with `={{ }}`).
  - Language: JSONata (recommended, see Decisions), the same language AWS Step Functions adopted for state data. Names
    in scope: `$contact`, `$trigger`, `$vars`, `$nodes`, `$env`, `$run`, `$now`, plus our functions: `$date(ts, fmt,
    tz)` (India time by default), `$addTime(ts, n, unit)`, `$last4(phone)`, `$parseJson(text)`, `$slug(text)`.
  - Safety: no host objects, a 20 ms time box and a depth limit per evaluation (JSONata's evaluation hooks), results
    over 64 KB refused; an error renders empty and is logged on the step with the field and expression.
  - `templatePaths()` also returns the paths an expression reads, so `requiredRunInputs` and the webhook's required
    `trigger.data` keep working without changes in `runs.ts`.
  - Runs in the browser too (the editor's preview, WP3.1).
- **DB:** none.
- **Tests:** a new `expr.test.ts` (time box, depth, typed results, unknown names); `template.test.ts` keeps passing.
- **Done when:** `{{= $count($nodes.orders.items[status = "unpaid"]) }}` works in any field, a runaway expression stops
  within its budget, and validation reports a syntax error with the field.

**WP1.5 Versions, concurrent editing, export and import** · P0
- **Owns:** lib `store.ts` (except `nodeExtras`, additive for WP1.1), lib `graph-diff.ts`, api `workflows/[id]/route.ts`,
  `workflows/[id]/publish/route.ts`, `workflows/[id]/versions/[versionId]/restore/route.ts`, new
  `workflows/[id]/export/route.ts`, new `workflows/import/route.ts`, new `workflows/[id]/duplicate/route.ts`, ui
  `workflows/VersionsPanel.tsx`.
- **Shared (additive):** ui `workflows/WorkflowEditorClient.tsx` (save path only: send the revision, show the conflict
  bar), ui `workflows/WorkflowsClient.tsx` (Import and Duplicate actions).
- **Goal:** nobody silently overwrites another's draft; publishing is race-free and idempotent; a workflow can leave and
  re-enter as a file.
- **Design:**
  - `workflows.draft_rev` goes up on every draft write; `PATCH` sends the revision it edited; a mismatch answers 409
    with who saved and when, and the editor offers "reload theirs" or "keep mine" (a forced save). Autosave keeps its
    one-at-a-time queue. (n8n does the same with `versionId` and adds a single-writer lock with presence; a live
    "who is editing" line is left for later.)
  - Publish in one transaction with the workflow row locked: an unchanged graph returns the current version
    (`unchanged: true`) instead of a copy; otherwise version n+1 with an optional note.
  - Export: `{ format: 'jeffi-workflow', v: 1, workflow: { name, description, audience, settings, graph },
    requires: { agents, lists, templates, workflows, secrets } }` (names and slugs; no ids, no secret values, no pinned
    outputs unless asked). Import validates, resolves names to this install's ids, creates a draft and lists what did
    not resolve. The same fragment shape (nodes and edges) is what the canvas copies and pastes (WP3.3).
  - Duplicate a workflow (new slug, draft, same graph).
- **DB:** `workflows.draft_rev integer NOT NULL DEFAULT 0`, `workflow_versions.note text`.
- **Tests:** the three new routes (ratchet) and the changed ones; VersionsPanel test updated.
- **Done when:** two tabs editing one draft get a conflict, two simultaneous publishes give n and n+1 (or one
  `unchanged`), and export then import of the Showcase sample yields an equal graph with agents resolved.

### Phase 2: data model and flow control (P0), four sessions in parallel

**WP2.1 Parallel branches and Merge** · P0
- **Owns:** lib `engine/` (all of it in this phase except `engine/failure.ts`), new db `tables/workflow-branches.sql`,
  new lib `nodes/parallel.ts`.
- **Shared (additive):** new lib `node-manifest/parallel.ts` plus its line in the barrel, lib `nodes/index.ts`,
  `controller-service/tests/lib/outreach/workflows/node-fixtures.ts`, lib `validate.ts` (structure rules), lib
  `types.ts`.
- **Goal:** do two things at once and join, which the single-cursor engine cannot (n8n's Merge, branches).
- **Design:**
  - A run gets branches only when it forks; until then it runs as today on `workflow_runs.current_node_id`, so runs
    in flight need no migration. `flow.parallel` has 2 to 5 named exits and starts one branch per connected exit.
    `flow.merge` joins the branches of the parallel it closes: wait for all (default), for the first (the others are
    cancelled, their open waits closed) or for N; optional time limit with a `timeout` exit. Its output is
    `{ branches: { <exit>: <last output of that branch> } }`. A branch that ends by itself (a message to somebody who
    opted out) is not waited for; when every branch did, the run ends.
  - Structured only: every path leaving a parallel reaches its merge or ends (`end`, `flow.stop`); no edge crosses
    from one branch to another; parallels may nest. `validate.ts` enforces it, so there is never n8n's question of
    whether a Merge waits for a branch that did not run.
  - One lease per run, as today. `drive()` steps the runnable branches in turn; each branch has its own cursor, wait
    and `wake_at`; the run's `wake_at` is the earliest of them and its status is `waiting` when every live branch
    waits. Events match branch waits (`events.ts` reads branches). A failing branch fails the run unless the error is
    handled, and cancels its siblings.
  - `vars` stays one map per run: two branches setting the same name is a validation warning; outputs live under
    their node ids and cannot collide.
  - Steps and log lines carry the branch id.
- **DB:** `workflow_run_branches (id uuid, run_id uuid, fork_node_id text, fork_seq integer, exit text, node_id text,
  status text, wait jsonb, wake_at timestamptz, created_at, finished_at)`, FK cascade on run; `workflow_steps.branch_id
  uuid`, `workflow_run_logs.branch_id uuid`.
- **Tests:** fixtures for both nodes (the conformance suite picks them up); engine cases: fork/join all, first (siblings
  cancelled), event resumes one branch, a branch fails, a run without a fork unchanged.
- **Done when:** "send WhatsApp and email at once, continue on whichever reply comes first" runs on the DB tier, and an
  unstructured edge is refused at publish.

**WP2.2 Lists and fan-out** · P0
- **Owns:** new lib `nodes/lists.ts`, new lib `nodes/fanout.ts`, new lib `node-manifest/lists.ts`, new ui
  `workflows/fields/ConditionsField.tsx`.
- **Shared (additive):** the manifest barrel (one line), lib `node-manifest/types.ts` (field kind `conditions`), lib
  `nodes/index.ts`, `node-fixtures.ts`, ui `workflows/Inspector.tsx` (render the new field kind), lib `validate.ts`
  (one block).
- **Goal:** work with lists inside a run (n8n's items, without making every node a loop), and hand heavy per-item work
  to child runs.
- **Design:**
  - Lists are values (WP1.4's typed `{{= }}` results). Nodes, each with output `{ items, count }`: `list.filter`
    (conditions on item fields, all or any), `list.sort`, `list.limit`, `list.dedupe` (by fields), `list.aggregate`
    (count, sum, min, max, average, group by), `list.split_out` (a field's array becomes the list), `list.merge` (two
    lists: append, match by key: inner, left, or combine by position), `list.compare` (added, removed, changed by key),
    `list.find` (first match, `found` / `not_found`). 10,000 items and 1 MB per list at most.
  - `flow.for_each_run` ("Run a workflow for each item"): starts one child run of a callable workflow per item (subject
    from a phone field, or none), in batches with a per-minute rate, `source_ref each:<run>:<node>:<index>` so a replay
    never starts one twice; then either goes on at once or waits for all and outputs `{ completed, failed, results }`
    (results only from children that return one, WP2.4). `flow.loop` stays for small in-run loops.
- **DB:** none.
- **Tests:** fixtures for each node; one fan-out case on the DB tier (replay starts nobody twice).
- **Done when:** "look up the store's unpaid orders, keep those over ₹500, run the reminder workflow for each at 20 a
  minute, then report how many replied" builds and runs.

**WP2.3 Triggers and webhooks** · P0 for the webhook fixes, P1 for the rest
- **Owns:** `controller-service/src/app/api/(public)/webhooks/outreach-workflows/[id]/route.ts`, new
  `.../outreach-workflows/[id]/test/route.ts`, new `.../outreach-workflows/resume/[token]/route.ts`, lib
  `nodes/triggers.ts`, lib `trigger-inputs.ts`, lib `node-manifest/triggers.ts`, new lib `schedules.ts`, new lib
  `webhooks.ts`, new lib `nodes/webhook.ts` (`webhook.respond`, `wait.webhook`), new lib `node-manifest/webhook.ts`,
  new db `tables/workflow-schedules.sql`, new ui `workflows/TriggerListen.tsx`.
- **Shared (additive):** lib `worker.ts` (call `fireDueSchedules()`), lib `store.ts` (call `syncSchedules()` on publish
  and status change), lib `types.ts` (`RUN_SOURCES` adds `schedule`, `message`), db `constraints.sql` plus one migration
  that drops and re-adds `workflow_runs_source_check` (the release diff does not replace a changed CHECK),
  `lib/outreach/inbound.ts` (one call for `trigger.message`), ui `workflows/Inspector.tsx` (mount `TriggerListen` on
  trigger nodes), the manifest barrel (one line), lib `nodes/index.ts`, `node-fixtures.ts`.
- **Goal:** start workflows the way n8n does (clock, any webhook, inbound message) and make the webhook safe.
- **Design:**
  - **Webhook fixes (P0):** body read with a 256 KB cap (413), `Idempotency-Key` header kept 24 h as the run's
    `source_ref` (a retry answers the first run's id; the body's hash is kept in the trigger data, so the same key with
    another body answers 422, as n8n's public API does; n8n's webhooks themselves have no idempotency), an optional
    HMAC-SHA256 signature check with a secret named in the trigger (`WORKFLOW_SECRET_<NAME>`), and the workflow's rate
    limits apply.
  - **Generic body:** the phone is optional; the trigger maps it (`phonePath`), else the run's subject is `none`; the
    whole body is `{{trigger.data}}`.
  - **Response modes:** `immediately` (202 with the run id, today), `when finished` (waits up to 25 s for the run to end
    or reach `webhook.respond`, else 202), and a `webhook.respond` node (status, headers, body) that also lets the run
    go on after answering.
  - **Test URL:** "Listen for a test call" in the trigger's inspector opens a 2-minute window; a POST to `/test` is
    stored as the trigger's sample (its pinned output) instead of starting a run, so the editor and the required
    inputs see real data.
  - **`trigger.schedule`:** every N minutes or hours, daily or weekly at a time, or a cron expression, in a time zone
    (India by default); runs with subject `none`. `workflow_schedules` holds each active schedule's next fire time;
    the worker claims due rows with `FOR UPDATE SKIP LOCKED`, starts the run with `source_ref sched:<node>:<fire time>`
    (exactly once per fire) and moves to the next. After downtime it fires once, not once per missed slot.
  - **`trigger.message`:** an inbound WhatsApp from any contact (optional keyword or pattern) starts a run, unless one of
    the contact's runs is waiting for that reply (the wait wins).
  - **`wait.webhook`:** parks with a signed, single-use resume URL (`{{nodes.<id>.resumeUrl}}`, n8n's `$execution.resumeUrl`)
    that an outside system calls back; the body is its output; `timeout` exit. Delivered through the inbox (WP1.3).
- **DB:** `workflow_schedules (workflow_id, node_id, spec jsonb, tz text, next_at timestamptz, last_at timestamptz,
  active boolean)`, PK `(workflow_id, node_id)`, index on `next_at` where active; `workflows.test_listen_until
  timestamptz`; the source check change (migration).
- **Tests:** the new routes (ratchet), `TriggerListen` (ratchet), schedule next-time cases (time zone, DST-free India,
  cron), idempotent webhook retry, oversized body.
- **Done when:** a daily 9:00 schedule fires once per day across two replicas, a webhook retried with the same key starts
  one run, and a `wait.webhook` run resumes from its URL.

**WP2.4 Callable workflows and error workflows** · P1
- **Owns:** lib `nodes/flow.ts` (`flow.subworkflow`), lib `node-manifest/flow.ts`, lib `engine/failure.ts`, new lib
  `nodes/callable.ts` (`trigger.workflow`, `trigger.error`, `workflow.return`), new lib `node-manifest/callable.ts`.
- **Shared (additive):** the manifest barrel (one line), lib `nodes/index.ts`, `node-fixtures.ts`, lib `validate.ts`
  (one block), ui `settings/WorkflowSettingsClient.tsx` (global error workflow picker).
- **Goal:** workflows as functions with typed inputs and a result, and an Error Trigger like n8n's.
- **Design:**
  - `trigger.workflow` declares inputs (name, type, required, description). `flow.subworkflow` shows them as fields
    (mapped with templates or expressions), checks them before starting, and can run the child for the same contact
    or with no subject. The child's `workflow.return` node (or its `end` output) becomes the parent's
    `{{nodes.<id>.output}}`. Fire-and-forget or wait, as today. Depth stays 3.
  - `trigger.error`: a workflow started when another fails, with `{ failedRun, workflow, node, error, lastSteps }` in
    its trigger data, for any subject. A workflow's `errorWorkflowId` must point at one (validation), and
    `workflow_settings.error_workflow_id` is the default for all workflows. An error workflow that fails never
    triggers another.
  - The same input schema is what the AI agent sees when a callable workflow is offered to it as a tool (WP4.4).
- **DB:** `workflow_settings.error_workflow_id uuid` (FK set null).
- **Tests:** fixtures; one parent/child case with typed inputs and a returned value; error workflow with no contact.
- **Done when:** a "WhatsApp with SMS fallback" callable workflow serves two parents and returns the channel used, and
  any failed run starts the global error workflow with the failed node and error.

### Phase 3: building and debugging (P1), four sessions in parallel

WP3.4 starts only once the call-transcript work is merged (it owns the run page).

**WP3.1 Node data panel, mapping and the expression editor** · P1
- **Owns:** ui `workflows/Inspector.tsx`, new ui `workflows/ndv/` (`NodeDataPanel.tsx`, `DataTree.tsx`,
  `JsonView.tsx`, `TableView.tsx`, `SchemaView.tsx`, `ExpressionInput.tsx`, `RunPicker.tsx`), new api
  `workflows/[id]/sample/route.ts`.
- **Shared (additive):** lib `expr/` (read only), ui `workflows/WorkflowEditorClient.tsx` (pass the chosen run to the
  inspector), lib `node-manifest/types.ts` (`outputs?` on `NodeSpec`) and the category files (one `outputs` key per
  entry; no other package edits them in Phase 3).
- **Goal:** n8n's node details view: see what a node received and produced, and map fields by dragging instead of
  typing paths from memory.
- **Design:**
  - The inspector gets three panes: **Input** (the scope the node saw: trigger, vars, earlier nodes' outputs),
    **Settings** (today's fields) and **Output** (its step output, attempts, error). Data comes from a run picked in
    `RunPicker` (latest test run by default, any run of this workflow, or pinned outputs); `/sample` returns that run's
    context and steps trimmed to what the graph reaches.
  - Views: JSON (collapsible), table (lists of objects), schema (field names and types, the default, as in n8n).
    Outputs over 1 MB stay collapsed behind "show".
  - **Schema before a run** (n8n ships an output schema per node): `NodeSpec.outputs` lists each node type's output
    fields and types, so a node that has never run still offers its fields for mapping; the most-used 25 types first,
    the rest as they are touched.
  - **Errors:** the output pane shows the error code, the failed request from the run log (method, URL, status, body
    excerpt, redacted) and "copy as JSON".
  - Drag a field from the input tree onto a field: a text field gets `{{nodes.<id>.<path>}}`, an expression field gets
    `$nodes.<id>.<path>`; click-to-insert for keyboard users.
  - `ExpressionInput`: a field shows "Fixed" or "Expression" (n8n's toggle; number, select and boolean fields can be
    expressions too, stored as `{{= }}`), autocomplete of names in scope and of the functions, and the live result
    against the picked run under the field (or the error).
- **DB:** none.
- **Tests:** each new component and the route (ratchets).
- **Done when:** every templated field previews its value against a chosen run, and a node can be configured from
  data alone.

**WP3.2 Test a step, dry runs** · P1
- **Owns:** new lib `dry-run.ts`, lib `engine/execute.ts` (dry branch), new api `workflows/[id]/nodes/[nodeId]/test/route.ts`,
  ui `workflows/TestRunForm.tsx`, lib `executions.ts` (the `dry` flag), ui `executions/NewExecution.tsx`.
- **Shared (additive):** lib `types.ts`, ui `workflows/ApprovalBar.tsx` (the simulate-event buttons sit beside approve),
  ui `ndv/NodeDataPanel.tsx` (the "Test step" button).
- **Goal:** n8n's "execute step" and manual runs, without messaging or calling anyone while building.
- **Design:**
  - **Dry run.** `workflow_runs.is_dry` (and `workflow_executions.dry`): channel nodes render exactly what they would
    send (template, variables, buttons, the call's agent and inputs) and return it as their output without sending;
    `http.request` sends only GET unless the step is marked "send in dry runs"; AI nodes run (through the gateway,
    billed) unless "skip AI" is set, then return their pinned output or a stub. Waits park as usual; the run page shows
    "Simulate" with each exit of the waiting node and an optional payload. Dry runs may use any contact (nothing is
    sent), are marked everywhere they show, and never count for `flow.dedupe` or limits.
  - **Test a step.** `POST .../nodes/[nodeId]/test` runs one node of the draft against a picked run's scope (or edited
    JSON) in dry mode and returns `{ port, output, logs }`; the output can be pinned. "Run up to here" runs a dry run
    that stops before the node.
  - Real test executions (≤5, test numbers) stay for the final check on real channels.
- **DB:** `workflow_runs.is_dry boolean NOT NULL DEFAULT false`, `workflow_executions.dry boolean NOT NULL DEFAULT false`.
- **Tests:** the route (ratchet); engine cases: no send in a dry run for every channel node (the conformance suite's
  channel list), simulate-event resume.
- **Done when:** the Showcase on WhatsApp flow can be walked end to end in a dry run with simulated replies, then run
  for real on a test number with no change.

**WP3.3 Canvas** · P1
- **Owns:** ui `workflows/WorkflowEditorClient.tsx` (beyond WP1.5's save path), `workflows/WfNode.tsx`,
  `workflows/Palette.tsx`, `workflows/graph-utils.ts`, new ui `workflows/canvas/` (`StickyNote.tsx`, `RunOverlay.tsx`,
  `NodeSearch.tsx`, `ExecutionsSidebar.tsx`, `useHistory.ts`, `layout.ts`, `shortcuts.ts`).
- **Shared (additive):** lib `types.ts` (`WorkflowGraph.notes?`), lib `store.ts` `cleanGraph` (keep notes, capped).
- **Goal:** the canvas n8n users expect.
- **Design:** sticky notes (markdown, colour, size); copy and paste of nodes as JSON (WP1.5's fragment shape, ids
  renamed, also across workflows and browser tabs); duplicate; undo and redo (graph snapshots, 50 deep); tidy-up layout
  (a layered left-to-right layout written here, no new dependency); add a node by search (also on an edge, inserting
  it); shortcuts (delete, duplicate, disable `D`, fit, undo, copy, paste); minimap; validation issues as node badges;
  pinned and disabled badges; **stale badges**: after an edit, the changed node and everything after it show that the
  output on screen or pinned is from before the edit (n8n's dirty nodes); undo also works while the inspector is open
  (n8n's does not); **run overlay**: pick a run in the executions sidebar and the canvas shows each node's status,
  attempts and time and the path taken, with how many runs took each edge; **debug in editor**: copy a run's outputs
  into pins on the draft (n8n's "Debug in editor").
- **DB:** none.
- **Tests:** each new component (ratchet); the editor test updated.
- **Done when:** the checklist above works on the Showcase sample on desktop.

**WP3.4 Runs and executions** · P1 (after the call-transcript merge)
- **Owns:** ui `runs/` (all), ui `executions/` (all), api `workflows/runs/route.ts`, new api
  `workflows/runs/bulk/route.ts`, new api `workflows/runs/[runId]/annotation/route.ts`, lib `runs.ts` (search, bulk,
  annotation), new lib `nodes/run-meta.ts`, new lib `node-manifest/run-meta.ts`.
- **Shared (additive):** the manifest barrel, lib `nodes/index.ts`, `node-fixtures.ts`, ui `ndv/` (read only: reuse its
  views), lib `retention.ts` (skip annotated runs, as n8n's pruning does).
- **Goal:** n8n's executions list and more: find runs by what happened and act on many at once.
- **Design:** bulk actions on a filter (re-run from the failed node with the original or latest version, cancel), capped
  at 500 with an inline confirm; run notes and tags (`annotation`) and filtering by them; `run.meta` node that saves
  searchable key-values on the run (n8n's custom execution data) shown as columns; "Top failures" (failed runs grouped
  by node and error code over a period, each with re-run all); the run page shows the inbox events (WP1.3) and the
  branch lanes (WP2.1); per-node input and output reuse the NDV views; auto-refresh while open.
- **DB:** `workflow_runs.annotation jsonb`, `workflow_runs.meta jsonb` (+ GIN index).
- **Tests:** the new routes and components (ratchets).
- **Done when:** "every run that failed at the WhatsApp node yesterday, re-run from that node" takes three clicks.

### Phase 4: breadth (P2), up to five sessions in parallel

**WP4.1 Connections and HTTP auth** · P2
- **Owns:** new lib `connections.ts`, lib `secrets.ts`, lib `nodes/http.ts`, new api `workflows/connections/route.ts`
  and `workflows/connections/[id]/route.ts`, `.../[id]/test/route.ts`, new ui `settings/ConnectionsPanel.tsx`.
- **Shared (additive):** ui `settings/WorkflowSettingsClient.tsx` (mount the panel), lib `node-manifest/integration.ts`.
- **Goal:** n8n's credentials, within the rule that platform keys live only in the secret stores.
- **Design:** a connection is a name, an auth kind (header, bearer, basic, query, HMAC-signed body, OAuth2 client
  credentials) and the names of the `WORKFLOW_SECRET_*` values it uses, plus non-secret settings (base URL, header
  name, token URL). No value is ever stored or returned; the panel shows set/missing per secret name. `http.request`
  picks a connection instead of writing `{{secrets.*}}` into headers (still allowed); "Test" calls a test URL with the
  auth; "Used by" lists the workflows. Store accounts (Razorpay, Shiprocket, marketplaces) stay behind their domain
  nodes and the tenant's own integration pages.
- **DB:** `workflow_connections (id, name unique, kind, secret_names text[], settings jsonb, created_by, created_at,
  updated_at)`.
- **Tests:** the routes and the panel (ratchets).
- **Done when:** an HTTP node calls an API with an OAuth2 client-credentials connection, and no API answer ever
  contains a secret value.

**WP4.2 Insights and health** · P2
- **Owns:** new lib `insights.ts`, new db `tables/workflow-stats.sql`, new api `workflows/insights/route.ts`, new ui
  `insights/` (`InsightsClient.tsx`, charts).
- **Shared (additive):** lib `worker.ts` (hourly rollup call), lib `retention.ts` (stats are kept 400 days),
  `controller-service/src/app/(controller)/controller/workflows/shared.ts` and `page.tsx` (one Insights tab).
- **Goal:** n8n's insights and metrics: how each workflow is doing over time, beyond the retention window.
- **Design:** `workflow_stats_daily` rolled up hourly from runs (started, completed, failed, cancelled, p50 and p95
  duration, steps, top errors by node); Insights tab per workflow and overall (trend, failure rate, slowest nodes,
  most common errors); worker health card (lag, advances per minute, lease losses, poison runs, inbox backlog);
  bell alerts when the failure rate of a workflow doubles over its 7-day rate with at least 20 runs, or lag passes
  10 minutes. Structured log lines for Coroot, no metrics server.
- **DB:** `workflow_stats_daily (workflow_id, day, started, completed, failed, cancelled, p50_ms, p95_ms, steps,
  errors jsonb)`, PK `(workflow_id, day)`.
- **Tests:** the route and the components (ratchets).
- **Done when:** the Insights tab shows 30 days for a workflow whose runs were already deleted by retention.

**WP4.3 Organise and templates** · P2
- **Owns:** ui `workflows/WorkflowsClient.tsx`, lib `templates.ts`, new lib `templates/` (one JSON file per sample),
  api `workflows/templates/route.ts`, new ui `workflows/TemplateSetup.tsx`.
- **Shared (additive):** lib `store.ts` (list filters), api `workflows/route.ts` (filters).
- **Goal:** n8n's tags, folders and template gallery for a growing list of workflows.
- **Design:** `workflows.tags text[]` and `workflows.folder text`, filter and search on the list, archive view with
  restore; samples become export files (WP1.5) with category and requirements; creating from a template runs a setup
  step that resolves agents, lists, templates and secrets (or creates the agent from its library entry) before the
  draft opens.
- **DB:** `workflows.tags text[] NOT NULL DEFAULT '{}'`, `workflows.folder text`, GIN index on tags.
- **Tests:** the new component (ratchet), list filters.
- **Done when:** every sample installs through the setup step with nothing left unresolved.

**WP4.4 AI depth** · P2
- **Owns:** lib `nodes/ai.ts`, `nodes/ai-extra.ts`, `nodes/ai-util.ts`, `nodes/agents.ts`, new lib `nodes/memory.ts`,
  new lib `node-manifest/memory.ts`, new db `tables/workflow-memory.sql`.
- **Shared (additive):** lib `node-manifest/ai.ts`, lib `nodes/index.ts`, `node-fixtures.ts`, the manifest barrel.
- **Goal:** what n8n's AI Agent cluster adds, through our gateway.
- **Design:** an agent node can be given callable workflows (WP2.4) as tools, described by their input schemas (n8n's
  "Call n8n Workflow" tool and `$fromAI`); per-subject memory (`memory.read`, `memory.write`, and "remember the
  conversation" on agent nodes, a rolling summary plus the last N turns); structured output with a JSON schema on
  `ai.extract` and `ai.generate` (validated, one repair attempt, `invalid` exit); token use and cost on every AI step
  and summed on the run; each tool call an agent makes is logged as its own line (input, output, tokens) under the
  agent's step, as n8n's logs panel nests them (through the existing logger, `run-log.ts` unchanged). Memory is in the
  database, never in process (n8n's Buffer Window memory is lost on restart). Every call stays on the AI gateway with
  store pricing. `nodes/voice.ts` is not touched.
- **DB:** `workflow_memory (subject_type, subject_id, key, summary text, turns jsonb, updated_at)`, PK on the first
  three.
- **Tests:** fixtures for the new nodes.
- **Done when:** a support agent node calls a "look up order" callable workflow as a tool and remembers the shopper's
  earlier question on the next run.

**WP4.5 Code node** · decision needed (see section 7); not built by default.

### Contracts between packages

Packages of one phase build at the same time, so these seams are fixed here.

| # | Seam | Owner | Used by |
| --- | --- | --- | --- |
| C1 | `advanceRun(runId, resume?, waitNodeId?)` keeps its signature; it claims with a fencing token internally. Callers never claim runs themselves. | WP1.1 | WP1.2, WP1.3, WP2.3 |
| C2 | `WaitSpec.since?: string` (ISO), set on every park to the start of the advance that parked. | WP1.1 | WP1.3 |
| C3 | `worker.ts` runs an ordered list `WORKER_PHASES: { name, everyMs, budgetMs, run(now) }[]`; a package adds its phase with one entry. | WP1.2 | WP1.3 (`drainInbox`), WP2.3 (`fireDueSchedules`), WP4.2 (`rollupStats`) |
| C4 | `renderTemplate(value, scope, opts)` and `templatePaths(value)` keep their signatures; `expr/index.ts` exports `evaluate(expression, scope)` and `isExpression(text)`, safe in the browser. | WP1.4 | WP2.2, WP3.1 |
| C5 | Graph fragment `{ nodes: WorkflowNode[], edges: WorkflowEdge[], notes?: StickyNote[] }` and the export file shape (WP1.5 design). | WP1.5 | WP3.3, WP4.3 |
| C6 | A node package adds `node-manifest/<file>.ts` and one spread line in the manifest barrel, its executors file and one spread line in `nodes/index.ts`, and its rows in `node-fixtures.ts`. | WP0 | every node package |
| C7 | `WorkflowEditorClient` holds `selectedRunId`; `Inspector` takes `runId`; `NodeDataPanel` takes an `actions` slot for the test-step button. | WP3.3 (state), WP3.1 (props) | WP3.2 |
| C8 | `workflow_runs.is_dry` and `NodeContext.dry` mean "send nothing". Every channel node and `http.request` honour it through `dry-run.ts`, never through their own checks. | WP3.2 | later node packages |
| C9 | A node may end a run with `{ kind: 'end', outcome, result }`; the engine keeps `result` as `run.context.result`, and `finish()` emits `workflow.finished` with `{ runId, parentRunId, status, outcome, result }` (dedupe key `finished:<runId>`), addressed to the parent run's subject when there is a parent. | WP2.1 | WP2.2 (fan-out waits), WP2.4 (`workflow.return`, `flow.subworkflow`) |

Merge order inside a phase: the order of the package numbers. The main session merges, resolves additive conflicts
(two blocks appended to one SQL file, two lines in a barrel) by keeping both, and runs the full checks once per
phase.

## 6. Risks

- **Runs in flight.** Outreach runs wait for days. Every release must keep them valid: new columns are nullable or
  defaulted, the branch table is used only after a fork, the inbox starts empty, `{{path}}` templates stay as they are,
  and a version's graph is never rewritten. WP0 and WP2.1 get a DB-tier test that resumes a run parked before the
  change.
- **Parallel branches are the biggest engine change.** Structured fork and join only, one lease per run, and no
  migration of existing runs keep the blast radius small. If Phase 2 runs late, WP2.1 can slip behind WP2.2 to WP2.4
  without blocking them (fan-out covers most "do several things" cases).
- **Database connections.** Raising the controller's pool and adding a worker that advances 5 runs at once raises
  connection use. Check `max_connections` on the production server before setting `CONTROL_PLANE_POOL_MAX`.
- **Dry runs that send.** A dry run that reaches a sender is the worst failure in this plan. The conformance suite
  asserts, for every channel node, that no sender is called in a dry run; a new channel node fails the suite until it
  is covered.
- **Expressions.** JSONata is a new dependency in the browser and the server. The time box and depth limit are
  mandatory, and expressions never see secrets (`{{secrets.*}}` stays its own, header-only path).
- **Public endpoints.** The generic webhook, the test URL and resume URLs are public. Size caps, the rate limits,
  signatures and single-use resume tokens are part of the packages, not later hardening.
- **Merge conflicts.** Phase 0 exists to avoid them. Shared files are changed additively only; anything else a
  package needs outside its list goes to the main session first.
- **The call-transcript session** owns the run page and `run-log.ts` now. WP3.4 waits for it; other packages leave
  those files alone.
- **Scope.** Phases 1 and 2 are the parity that matters for robustness and modelling. Phase 4 is optional and can be
  re-ordered by need.

## 7. Decisions for the founder

1. **Expression language.** (a) JSONata `{{= }}` beside today's `{{path}}` (recommended: safe, typed, small, runs in
   the browser, the language AWS Step Functions adopted for the same job); (b) keep paths and add more data nodes
   (cheapest, stays clumsy); (c) JavaScript in an isolate as n8n does (most familiar to n8n users; a native module and
   a sandbox to keep safe).
2. **Parallel branches.** (a) Structured fork and join in the engine, WP2.1 (recommended: real Merge parity); (b) no
   branches, only child runs (fan-out and sub-workflows) for parallel work (no engine change, weaker modelling).
3. **Code node.** (a) Not now (recommended: expressions and list nodes cover the cases seen so far); (b) super-admin
   only JavaScript in a separate isolate with CPU, memory and time caps, no network, audited.
4. **Where the worker runs.** (a) An internal route called every minute by a CronJob and the in-app scheduler
   (recommended: no new deployment; events still resume at once); (b) a long-running worker Deployment (pickup within
   a second, a new process entry and image wiring); (c) a Redis queue as n8n's queue mode (not recommended at this
   volume).
5. **AI in dry runs.** (a) AI nodes run for real (recommended: the flow depends on their answers; costs the gateway's
   price); (b) stubbed unless pinned.
6. **Store owners' workflows** (scope `store`, in each tenant's DB, WORKFLOWS_BEYOND_OUTREACH.md) are not in this plan.
   Start them after Phase 2 (when the engine is stable), or after Phase 4.

## 8. What not to copy from n8n, and why

- **Items through every node.** n8n runs each node once per item and links items across nodes (`pairedItem`), which
  is its most common source of confusion (`$('Node').item` breaking). Our runs are one subject over days; lists are
  values handled by list nodes, and heavy per-item work becomes child runs.
- **JavaScript expressions and a default Code node.** n8n needs an isolate runtime (`@n8n/expression-runtime`, on
  `isolated-vm`) and task-runner processes to make them safe. A typed, sandboxed expression language gives most of the
  power without the surface (decision 1, 3).
- **Execution data as one blob.** n8n v1 stores a whole execution as one serialised JSON (`execution_data`); n8n's own
  engine v2 moves to step rows. We already have step and log rows; keep them.
- **Short waits in memory.** n8n v1 sleeps in the process for waits under 65 s, lost on restart. We persist every
  wait.
- **Queue mode on Redis with main, worker and webhook processes, leader election.** Right for n8n's scale and
  self-hosting; at ours, Postgres leases with fencing do the same with no new moving part (decision 4).
- **A credential store typed in the UI, OAuth apps per credential.** Conflicts with the rule that platform keys live
  only in the secret stores; connections name secrets instead (WP4.1). Store accounts stay in the tenant's
  integrations.
- **Hundreds of integration nodes.** HTTP with connections covers the long tail; domain nodes cover our own services.
- **Projects, sharing roles, git source control, environments, log-streaming destinations.** Enterprise features for
  many teams; the controller's scopes, versions, export and import, the run log and Coroot cover a small team.
- **Test webhooks held in a cache with process timers and pub/sub clean-up.** Several mains then need sticky sessions;
  our listen window is a column, so it works on any replica.
- **AI memory in the process.** n8n's Buffer Window memory is a map in one process, lost on restart and wrong with two
  replicas; ours is a table (WP4.4).
- **Undo that stops while the node panel is open, and three overlapping AI assistants.** Small things, but they are
  the parts of n8n's editor its own users trip on.
- **Binary data as inline base64.** Files stay in storage and runs carry references; new files go to a private
  prefix with signed URLs (the bucket's public-read exposure is a known open issue).

## 9. Sources

n8n repository (github.com/n8n-io/n8n, master, read 2026-12-04) and docs (github.com/n8n-io/n8n-docs). The research
notes behind this section are in the shared session notes (`n8n-parity-research/`).

- Engine and data model: `packages/core/src/execution-engine/workflow-execute.ts`,
  `packages/core/src/execution-engine/partial-execution-utils/`, `packages/workflow/src/interfaces.ts`,
  `packages/workflow/src/workflow-data-proxy.ts`, `packages/workflow/src/run-execution-data/`,
  `packages/core/src/binary-data/`.
- Expressions: `packages/workflow/src/expression.ts`, `packages/workflow/src/expression-sandboxing.ts`,
  `packages/workflow/src/extensions/`, `packages/@n8n/expression-runtime/README.md`,
  `packages/@n8n/config/src/configs/expression-engine.config.ts`.
- Waits, webhooks, forms: `packages/cli/src/wait-tracker.ts`, `packages/cli/src/webhooks/` (`waiting-webhooks.ts`,
  `test-webhooks.ts`, `webhook-helpers.ts`), `packages/@n8n/config/src/configs/endpoints.config.ts`.
- Executions: `packages/@n8n/db/src/entities/execution-entity.ts`, `packages/cli/src/executions/`
  (`execution-persistence.ts`, `resume-attempt.service.ts`, `execution.service.ts`),
  `packages/cli/src/services/pruning/`, `packages/cli/src/execution-lifecycle/`.
- Scaling: `packages/cli/src/scaling/` (`scaling.service.ts`, `job-processor.ts`, `multi-main-setup.ee.ts`),
  `packages/cli/src/concurrency/concurrency-control.service.ts`.
- Scheduler and triggers: `packages/@n8n/scheduler/README.md`, `packages/cli/src/scheduling/`,
  `packages/cli/src/active-workflow-manager.ts`, `packages/core/src/execution-engine/poll-cursor-hooks.ts`,
  `packages/cli/src/workflows/triggers/poll-cursor.service.ts`, `packages/cli/src/deduplication/`.
- Publishing and history: `packages/cli/src/workflows/publication/`, `packages/@n8n/crdt/README.md`.
- Credentials: `packages/core/src/encryption/cipher.ts`, `packages/cli/src/credentials/credentials.service.ts`,
  `packages/cli/src/controllers/oauth/`, `packages/cli/src/modules/external-secrets.ee/`.
- Platform: `packages/cli/src/idempotency/`, `packages/modules/insights/backend`, `packages/cli/src/metrics/`,
  `packages/cli/src/modules/log-streaming.ee/`, `packages/cli/src/modules/source-control.ee/`,
  `packages/@n8n/permissions/src`.
- Nodes: `packages/nodes-base/nodes/` (If, Switch, Filter, Merge/v3, SplitInBatches/v3, Wait, ExecuteWorkflow,
  RespondToWebhook, Webhook, Code, RemoveDuplicates, Set, SplitOut, Aggregate, Summarize, CompareDatasets),
  `packages/@n8n/task-runner/`, `packages/@n8n/task-runner-python/`.
- Engine v2: `packages/@n8n/engine/README.md`, `AGENTS.md`, `infra/docs/adr/ADR-20260828-obtain-trigger-output-before-creating-the-execution.md`,
  `ADR-20260902-steps-declare-waits.md`, `ADR-20260904-a-derived-token-authorizes-a-resume-request.md`,
  `ADR-20260904-store-the-workflow-revision-that-ran-with-the-execution.md`,
  `ADR-20260925-delete-binary-files-with-the-execution-that-wrote-them.md`,
  `ADR-20261020-run-a-sub-workflow-as-its-own-execution.md`, `src/execution/step-store.ts`,
  `src/execution/staleness.ts`, `src/reconciliation/reconciliation-sweeper.ts`.
- Docs: `docs/flow-logic/`, `docs/data/` (expressions, item linking, pinning), `infra/docs/workflows/executions/`,
  `docs/hosting/scaling/`, `docs/integrations/builtin/core-nodes/`, `docs/advanced-ai/`.

Ours: `controller-service/src/lib/outreach/workflows/` (engine, runs, executions, store, template, graph, validate,
run-log, retention, send-once, nodes, node-manifest, templates, secrets), the crons under
`controller-service/src/app/api/(internal)/cron/`, the webhook route under
`controller-service/src/app/api/(public)/webhooks/outreach-workflows/`, `controller-service/database/tables/workflows.sql`,
`infra/shared/store-core/src/lib/tenant-registry/shared.ts`, `infra/deploy/k8s/platform/`, and the plans
`OUTREACH_WORKFLOWS.md`, `WORKFLOWS_UPGRADE.md`, `WORKFLOWS_PLATFORM.md`, `WORKFLOW_NODES_AUDIT.md`,
`WORKFLOWS_BEYOND_OUTREACH.md`.
