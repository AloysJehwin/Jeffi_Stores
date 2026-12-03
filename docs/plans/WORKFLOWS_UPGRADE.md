# Workflows upgrade: visibility, reliability, authoring

Status: built (2026-12-03), branch `claude/workflow-overhaul-449cf8`. Builds on `WORKFLOWS_PLATFORM.md`,
`WORKFLOWS_BEYOND_OUTREACH.md`, `OUTREACH_WORKFLOWS.md` and `WORKFLOW_NODES_AUDIT.md`.

The founder's direction: the controller's workflows should be as capable as the best automation tools, and every run
must be fully visible. Four parts: (1) bring in the features that matter from the leading products, (2) a page for each
run, (3) log every step of a run and delete old runs on a schedule, (4) audit the whole path end to end, starting with
the test run that "went to an execution with no output".

Terms used here, as in the code: an **execution** starts a workflow's published version for a set of subjects (a test
takes 1 to 5); a **run** is one subject going through that version; a **step** is one node of a run.

## 1. What the leading products do

| Product | What it does well that matters here |
| --- | --- |
| n8n | Per-node retry (tries, wait between), "continue on fail" and error outputs, an Error Trigger workflow per workflow, pinned data for building without re-calling, execution list with filters and a per-execution view of every node's input and output, "retry from failed node" with the original or current version, execution data pruning (max age, max count), workflow variables and encrypted credentials, deactivated nodes, version history. |
| Zapier | Zap runs history with search by status and date, per-step data in and out, replay of a run or of failed steps, autoreplay, error alerts by email with throttling, paths and loops, "storage" variables, version history with restore. |
| Make | Scenario history with every operation's bundles, incomplete executions you can resume after fixing the cause, error handler routes (retry, resume, ignore, break, rollback), iterators and aggregators, scheduling, data stores, execution log retention by plan. |
| Pipedream | Event inspector: every event with each step's exports, logs and timings; replay an event; step-level retries; per-workflow concurrency and throttling (rate per interval); environment variables and connected-account secrets; error notifications. |
| Activepieces | Run list with filters and the step tree with input and output; retry on failure per step; "retry from failed step"; branches and loops; sample data per step for testing; flow versions with publish and draft; connections stored encrypted. |
| Windmill | Run log streaming live, per-step retries with constant or exponential backoff, error handler per flow and per workspace, concurrency limits per key, early stop, suspend/approval steps, schedules with error handlers, retention by age, variables and secrets with audit. |
| Temporal | Durable execution with event history of every step, retry policies (initial interval, backoff coefficient, max interval, max attempts, non-retryable errors), activity timeouts (start-to-close, schedule-to-close, heartbeat), workflow run timeout, signals for approvals, reset to a point in history, retention period per namespace. |
| Inngest | Step functions with automatic retries and backoff per step, `step.sleep` and `step.waitForEvent`, concurrency and throttling per key, rate limits and debounce, cancellation by event, replay of failed runs in bulk, run timeline with every step's output and logs. |
| AWS Step Functions | `Retry` (interval, backoff rate, max attempts, jitter, error equals) and `Catch` per state, per-state timeouts, execution history with every state's input and output, redrive from the failed state, Map state for loops, task tokens for approvals, execution and log retention. |
| Power Automate | Run history with each action's inputs and outputs and duration, resubmit a run, configure run-after (on failure, on timeout) for error branches, retry policy per action (fixed, exponential), action timeouts, concurrency control on triggers, approvals, failure alerts, environment variables and secure inputs/outputs (masked in history). |

Common ground, and what this repo had before this work:

| Feature | Leading products | Here before | Here now |
| --- | --- | --- | --- |
| Per-node retries with backoff | all | none (error exits only) | `node.settings.retry` (tries, pause, fixed or exponential) |
| Error branches | all | error/failed exits on most nodes | kept; an unconnected error exit now fails the run instead of "completed" |
| Error workflow | n8n, Windmill, Step Functions (Catch) | none | `settings.errorWorkflowId` |
| Node timeouts | Temporal, Step Functions, Power Automate | only waits had timeouts | `node.settings.timeoutSeconds` |
| Run timeout | Temporal, Step Functions | none | `settings.runTimeoutMinutes` |
| Pinned / sample data | n8n, Activepieces | none | pin a step's output from a run; test runs use it instead of running the node |
| Replay a run / from a node | n8n, Zapier, Step Functions (redrive), Inngest | none | re-run, re-run from any node (original or latest version) |
| Deactivate a node | n8n | none | `node.disabled` |
| Sub-workflows | all | `flow.subworkflow` | kept |
| Loops | Make, Step Functions (Map), n8n | none | `flow.loop` (for each item) |
| Waits and approvals | all | wait nodes, `human.approval`, `human.task` | kept; decide from the run page |
| Schedules | all | executions at a time, daily or weekly | kept |
| Versions and diffs | n8n, Zapier, Activepieces | versions, no diff | diff any two versions or a version and the draft; restore a version to the draft |
| Variables and secrets | all | none | `{{env.NAME}}` per workflow; `{{secrets.NAME}}` from the platform's secrets, HTTP headers only, redacted in logs |
| Rate limits, concurrency | Pipedream, Inngest, Windmill, Power Automate | per-program call caps only | `settings.maxRunsPerHour`, `settings.maxConcurrentRuns` |
| Run search and filters | all | per-workflow list, status filter | Runs tab: workflow, status, source, test, date, text search |
| Failure alerts | Zapier, Pipedream, Power Automate | none | bell notification per workflow or for all |
| Per-run page with node I/O and logs | all | inline panel, step rows only | `/workflows/runs/[runId]`: timeline, I/O, retries, timings, full log stream, actions |
| Log and execution retention | n8n, Temporal, Windmill | none (kept for ever) | global retention days, per-workflow override, hourly cleanup |

Not taken: Make-style "incomplete executions" (our runs park and resume already), debounce (no trigger fires in
bursts), bulk replay (re-run is per run for now), per-key concurrency (the per-phone lock already serialises a contact).

## 2. Phases

All built in this branch, in this order.

**Phase 0: the test-run bug and silent failures** (section 6).

**Phase 1: visibility.** Run log table and logger (every node start and end, inputs and outputs, branch decisions,
outbound HTTP and tool calls with secrets redacted, events in and out, retries, errors with stacks). The run page.
Run search with filters (Runs tab). The execution page. Retention settings and the scheduled cleanup.

**Phase 2: reliability.** Node retries with backoff, node timeouts, run timeout, error workflow, failure alerts,
concurrency and hourly rate limits, deactivated nodes.

**Phase 3: authoring.** Pinned outputs for test runs, re-run and re-run from a node, version diff and restore,
workflow variables and secrets, `flow.loop`.

## 3. Data (controller-service/database, tenant set)

- `workflows.settings jsonb` (WorkflowSettings in `types.ts`): `retentionDays`, `errorWorkflowId`, `alertOnFailure`,
  `maxConcurrentRuns`, `maxRunsPerHour`, `runTimeoutMinutes`, `variables`.
- `workflow_runs`: `is_test` (started by a test execution), `parent_run_id` (the run it re-runs), `admitted_at` (its
  first step, past the limits).
- `workflow_steps`: `seq` (the run's step count when the node ran; log lines carry it), `attempt`.
- `workflow_executions`: `skipped` (first 200 `{ row, reason }`), `skipped_count`.
- `workflow_run_logs`: `run_id` (cascade), `workflow_id`, `seq`, `node_id`, `level` (debug, info, warn, error), `kind`
  (run, node, branch, http, tool, event, message, wait, retry, admission, error, log), `message`, `data`, `duration_ms`.
- `workflow_settings` (one row, id `global`): `retention_days` (default 30), `alert_on_failure`, `last_cleanup_at`,
  `last_cleanup`.
- No secrets table (removed 2026-12-03): `{{secrets.NAME}}` reads `WORKFLOW_SECRET_<NAME>` from the platform's
  secrets (`jeffi/production`, `jeffi-production` in Key Vault; in development your own `.env.local.overrides`, never
  `jeffi/local`, which developers can read).

Graph JSON (no table change): `node.settings` (`retry`, `timeoutSeconds`), `node.disabled`, `node.pinned`
(`{ port, output, runId, pinnedAt }`).

## 4. Logging

`lib/outreach/workflows/run-log.ts`. A `RunLogger` per advance buffers lines and writes them in one insert when the node
ends (and when the run parks or ends); a write failure never stops a run. The engine runs each node inside
`withRunLog(logger, ...)` (AsyncLocalStorage), so code deep in a tool logs to the right run without being passed it.

- **Run**: started (source, version, test, trigger data), admitted or held (limits), parked, woken, finished (status,
  outcome, error), cancelled, re-run.
- **Node**: start (rendered config as the input, attempt), end (exit, output, duration), pinned output used, skipped
  (disabled), timeout, retry scheduled (attempt, next at, error), error with stack.
- **Branch**: the exit taken and the node it leads to, or "no connection".
- **HTTP**: every `fetch` made while a node runs (the AI gateway, messaging-service, store APIs) and `http.request`'s
  own call: method, URL, status, latency, request and response bodies (16 KB each at most). Redacted: `authorization`,
  `cookie`, `set-cookie`, `x-api-key` and any header or JSON key naming a token, secret, key, password, signature, OTP,
  session or credential; such query parameters; bearer tokens and JWTs inside strings; the values of the secrets the
  node used. Phone numbers are masked to the last 4 digits.
- **Tool**: every tool call (name, arguments redacted, ok or the refusal, duration).
- **Event**: in (the event that resumed a wait, a webhook start) and out (`event.emit`, a sub-workflow's result, the
  error workflow started); messages sent (the outreach message id).
- **Errors**: message and stack, at the node and at the advance.

## 5. Retention

`lib/outreach/workflows/retention.ts`. Finished runs (completed, failed, cancelled) older than the workflow's
`retentionDays`, else the global `retention_days`, are deleted with their steps and logs (cascade). Finished executions
older than that with no run left go too. Runs from the outreach-calls cron at most once an hour (an atomic claim on
`workflow_settings.last_cleanup_at`), in batches of 2,000 runs, at most 10 batches a tick. "Clean up now" on the Settings
tab forces it.

## 6. Audit (part 4)

### The test run with no output (reproduced locally)

The founder ran a test of the **Showcase on WhatsApp** sample. The test asked for 3 inputs (Phone, Business name, Lead
source), and the execution then showed "Completed" with nothing to see.

Reproduced on the local DB with the same sample, publish and test execution (`createExecution`, mode test, one row):

```
start      trigger.manual     ok     → out
intro      whatsapp.template  error  → error   no_site
silent     end                ok               outcome no_reply
```

**Root cause.** The sample's first message is the `details_needed` template, whose button links to the lead's Showcase
draft. A lead created from a test row (or any new lead) has no draft yet, so `sendWhatsAppTemplate` refused with
`no_site` (`linkFor` returns null without a `showcase_site_id`). The sample wires the intro's `error` exit to the
"No reply" end, so the run finished **completed / no_reply** in 0.2 s, and the execution showed "Completed 1" with no
error anywhere a person would look. The step error was only visible after opening the run from a small eye icon in a
nested panel.

**Fixes.**
- `details_needed` starts the lead's draft (the same `build.startDraft` the call and the agent use) when there is
  none, then sends with its preview link; `callback` and `trial_ending` still need a site.
- The samples no longer send a failed send to an end named for something else: a send error goes to a `flow.stop` that
  fails the run with the send's reason (Showcase on WhatsApp, COD confirmation, and every other sample checked).
- An exit named `error` or `failed` that has no connection now fails the run with the node's error, instead of
  completing it as "done" (the "unconnected exit" gap in `WORKFLOW_NODES_AUDIT.md`).
- The test form opens the run page as soon as the run exists, and every run list links to the run page.

### Executions that start nothing, silently

`processExecution` counted every subject it tried as started and dropped the reason a subject could not start: an
open run of the same workflow for that contact (the first test still waiting for a reply two days), an opted-out or
suppressed number, the wrong audience, a number the lead normaliser refused. The execution then went to "Completed"
with no runs. Now each skip is stored (`skipped`, `skipped_count`) and shown on the execution; an execution that
started nobody is `failed` with the reasons.

### Other findings, end to end

Section 7 lists every stage checked, what was wrong and what changed. Per-node behaviour is in `WORKFLOW_NODES_AUDIT.md`.

## 7. Audit table

| Stage | Finding | Status |
| --- | --- | --- |
| Builder | Autosave could send a second PATCH while the first was still in flight; if they landed out of order the older graph overwrote the newer one. | Fixed: saves run one after another (`WorkflowEditorClient`). |
| Builder | Publish saves first, the leave-page guard covers unsaved and failed saves, and a failed save retries once. | OK |
| Builder | No per-node retry, time limit, turn-off or pinned output, and no workflow settings or version history. | New: Inspector "Settings" section, node badges, settings panel, versions panel with diff and restore. |
| Validation | A `{{nodes.<id>}}` pointing at a node that was renamed or deleted rendered empty with no warning. | Fixed: warning. |
| Validation | `{{secrets.*}}` anywhere but HTTP request headers rendered empty with no warning. | Fixed: warning. |
| Validation | The unconnected `error` exit warning said the run "ends there", which hid a failed send. | Fixed: the engine fails the run there, and the warning says so. |
| Validation | Retry, time limit, pin and turn-off values are checked (ranges, the pinned exit exists, the trigger cannot be turned off). | New |
| Publish | Publishing a new version of an **active** workflow skipped the agent check that activating does, so a paused or archived agent went live at once. | Fixed: same check on publish when active (409). |
| Publish | Publishing an unchanged draft makes another identical version; two publishes at the same moment can pick the same version number and the second fails. | Open (low). |
| Trigger inputs | A test run requires exactly the fields a real run carries (`requiredRunInputs`: contact fields, event or list fields, every `{{trigger.data.*}}` read, agent inputs). | OK |
| Trigger inputs | A webhook run did not need the `{{trigger.data.*}}` fields a test run needs, so a caller that left one out started a run that rendered blanks. | Fixed: 400 with `missing`. |
| Test run | The test of Showcase on WhatsApp "completed" with no output: the first send refused `no_site` and the sample sent the error to an end. | Fixed (section 6). |
| Test run | An execution that started nobody showed Completed with no reason. | Fixed: skips stored and shown; it fails with the reasons. |
| Test run | After Start the form said nothing more. | Fixed: it follows the execution and links each run page, or shows the error and skips. |
| Test run | Test runs were not marked, so pinned outputs or filters could not tell them apart. | Fixed: `is_test`; pins apply to test runs only. |
| Test run | A test execution drove each run while it still held the execution's row lock. The run's phone lock and the contact transaction took the other two of the control-plane pool's 3 connections, so a send that starts the draft waited out the 8 s connect timeout and refused `no_site`. This would also happen in production. | Fixed: runs start under the lock and are advanced after the commit. |
| Test run | A fresh lead has no WhatsApp consent, so a template send refuses `no_consent`, as it would in production; the run now fails with that reason instead of finishing silently. | OK (consent comes from the call or an inbound chat). |
| Engine | An unconnected `error` or `failed` exit completed the run as "done". | Fixed: the run fails with the node's error. |
| Engine | The control-plane pool has 3 connections per process. A channel node holds one for its phone lock, and a send that starts a draft holds a second for the contact transaction, then needs a third. Two such nodes advancing at the same moment in one process (a webhook and the cron, say) can each wait for the other until the connect timeout. | Open (medium): give the phone lock its own connection, or raise the control-plane pool size. |
| Engine | No retry, time limit, run time limit, concurrency or rate limit. | New: per-node retry with backoff, node time limit, `runTimeoutMinutes` (cron sweep), `maxConcurrentRuns` / `maxRunsPerHour` (runs wait, the reason is logged). |
| Engine | A failed run told nobody. | New: bell alert (per workflow or global) and an error workflow. |
| Engine | Nothing recorded what a step did beyond its final output. | New: run log (section 4) with HTTP calls, tool calls, branch decisions, waits, retries and errors with stacks; secrets and phones redacted. |
| Nodes | `details_needed` refused `no_site` for every new lead. | Fixed: it starts the lead's draft first. |
| Nodes | Seven samples routed a failed send to an unrelated end ("No reply", "nurture", "broken"). | Fixed: `flow.stop` with the send's reason. |
| Nodes | Bell and task links opened `/workflows/<id>?run=<run>`. | Fixed: the run page. |
| Nodes | No way to repeat steps over a list. | New: `flow.loop` ("For each"). |
| Run storage | Steps had no order or attempt number; runs and steps were kept forever. | New: `seq`, `attempt`, `workflow_run_logs`, retention (global and per workflow) with an hourly cleanup in the cron; every foreign key into runs cascades or sets null, so the delete never blocks. |
| Run views | A run could only be read in a side panel of the editor. | New: `/workflows/runs/[runId]` page, the Runs tab (search across workflows) and the execution page. |
| Run views | Cancelling a run wrote nothing to its log, and its open wait still read "waiting". | Fixed: a `Run cancelled by …` line, and a wait the finished run never came back to reads "stopped". |
| Run views | The workflows screens used the generic select and native inputs. | Fixed: `AdminSelect`, kit `TextInput` / `NumberInput`, `DatePicker`, `SegmentedControl`. |
| Run views | A refused re-run shows the raw reason code (for example `duplicate_or_open`). | Open (low). |
| Webhooks | The token is checked before the status; unknown, inactive or non-webhook workflows answer 404. | OK |
| Webhooks | The body size is not capped before `request.json()`. | Open (low). |

## 8. API (all under `/api/admin/ecom/outreach/workflows`)

| Method and path | Body / query | Answer |
| --- | --- | --- |
| `GET /runs` | `?workflowId&status&source&test=1\|0&executionId&from&to&q&before&limit` | `{ runs: RunSearchRow[] }` |
| `GET /runs/[runId]` | | `RunDetail` (run, steps, subject, contact, workflow, version, execution, parent, reruns) |
| `GET /runs/[runId]/logs` | `?after&limit` | `{ logs: WorkflowRunLogRow[] }` ascending |
| `POST /runs/[runId]/rerun` | `{ fromNodeId?, version?: 'original' \| 'latest' }` | `201 { run }`; 409 while the run is open |
| `DELETE /runs/[runId]` | | cancel (unchanged) |
| `POST /runs/[runId]/decision` | | approval (unchanged) |
| `GET /settings` · `PUT /settings` | `{ retentionDays?, alertOnFailure? }` | `{ settings: WorkflowGlobalSettings }` |
| `POST /settings/cleanup` | | `{ result: { runs, executions, at } }` |
| `GET /secrets` | | `{ secrets: string[] }` (names only) |
| `PATCH /[id]` | adds `settings?: Partial<WorkflowSettings>` | `{ workflow, validation }` |
| `POST /[id]/versions/[versionId]/restore` | | `{ workflow, validation }` |

Execution rows (`/executions`) gain `skipped` and `skippedCount`.

## 9. UI

- **Run page** `/workflows/runs/[runId]`: header with the workflow and subject; top-right icon buttons (refresh,
  re-run, re-run from a node with an inline node dropdown, cancel, open workflow, open execution); summary (status,
  outcome, error, trigger and its inputs, source, version, test, started, ended, duration, parent run and re-runs);
  the graph with the path taken; the approval bar; the timeline (each step: node, exit, attempt, start, duration, input,
  output, error, its log lines, "Pin this output" for writers); the full log stream (level and kind filters, inline
  search, live while the run is open).
- **Runs tab** on Workflows: every run of every workflow, with workflow (inline dropdown search), status, source, test,
  date range and text search (contact name, last digits of a number, run id, error, outcome); "Load more" by cursor.
- **Execution page** `/workflows/executions/[id]`: the execution, its skipped subjects and its runs.
- **Settings tab**: retention days, failure alerts for all workflows, last cleanup and "Clean up now", secret
  names (read-only; add `WORKFLOW_SECRET_<NAME>` to the platform's secrets, then redeploy).
- **Editor**: workflow settings (gear icon): retention, error workflow, alerts, limits, run timeout, variables. Node
  settings in the inspector: retry, timeout, deactivate, pinned output (unpin). Versions (history icon): diff any two
  versions or a version and the draft, restore one to the draft.
