# Workflows: from Outreach to a workflow platform

Status: in progress (2026-12-02). Builds on `OUTREACH_WORKFLOWS.md` and `WORKFLOWS_BEYOND_OUTREACH.md`.

The founder's direction: the Outreach section becomes **Workflows**. Workflows is the first and default tab and uses the
full page width. **Program** goes away; **Executions** takes its place. Lists stay the source feeds. Agents grow into a
library of everyday agents that can work together. The node set grows to cover what a real automation needs. Everything
works end to end.

## 1. Section

- Nav label, page title and route: `/outreach` → `/workflows` (old URLs redirect, deep links included:
  `/outreach/calls/[id]`, `/outreach/contacts/[id]`, `/outreach/workflows/[id]` → `/workflows/calls/[id]`,
  `/workflows/contacts/[id]`, `/workflows/[id]`).
- Tabs, in order: **Workflows** (default), **Executions**, **Lists**, **Agents**, **Contacts**, **Suppressions**.
- Internal names stay (`lib/outreach`, `/api/admin/ecom/outreach/*`, the `outreach` access area, the `showcase-offer`
  program key on rows): renaming them churns tests, the CLI manifest and stored data for no user-visible gain.
- Workflows tab and the editor span the page width (no centred max-width column).

## 2. Executions (replaces Program)

An execution starts the published version of a workflow for a set of subjects, with every input the workflow needs.

- **Test and production run the same way.** Same nodes, channels, guards (calling window, DND, consent, opt-outs,
  daily cap, concurrency) and the same required inputs. The only difference is size: a **test** takes 1 to 5 subjects,
  a **production** execution any number. A test to a real number really calls and messages it.
- **Inputs**: the fields `requiredRunInputs(workflowId)` returns (contact, trigger, agent sources). Every subject must
  carry all of them, or the execution is refused with the missing fields per row.
- **Sources**: rows typed in the form, rows from an uploaded CSV (parsed in the browser into rows), or a list
  (production only; the list's columns are the inputs).
- **Schedule**: now, at a date and time, and optionally repeat daily or weekly.
- **Pacing**: runs are created in batches (50 per cron tick) so a list of thousands is fine; the channel guards pace
  the calls and messages themselves.
- **Settings** (what Program held): live outreach on/off, the calling window (inside 09:30-20:30 IST), daily call cap,
  concurrency, and the numbers that may be reached while live outreach is off. Stored in `outreach_program_state` as
  before, edited from a Settings panel on the Executions tab through the existing `/program` API.
- The old dialer (cron calling queued list contacts with a default agent, outside any workflow) is retired: lists are
  worked by executions (or `trigger.list` workflows).

### Data

`workflow_executions` (tenant set, `controller-service/database/tables/workflows.sql`) and `workflow_runs.execution_id`.
Statuses: `scheduled` → `starting` (creating runs) → `running` (all runs created, some open) → `completed`, or
`cancelled` / `failed`. Counts per status come from `workflow_runs` by `execution_id`. Runs keep `source` `manual` with
`source_ref` `exec:<executionId>:<n>` (the source check constraint is unchanged).

### API (`/api/admin/ecom/outreach/executions`)

| Method and path | Body / query | Answer |
| --- | --- | --- |
| `GET /executions` | `?workflowId&status&limit&before` | `{ executions: ExecutionRow[] }` |
| `POST /executions` | `{ workflowId, mode, source: { kind: 'rows', rows } \| { kind: 'list', listId }, schedule?: { at?, repeat? } }` | `201 { execution }`; `400 { error, missing?, rows?: { row, missing }[] }` |
| `GET /executions/[id]` | | `{ execution, runs: WorkflowRunListRow[] }` |
| `POST /executions/[id]/cancel` | | `{ execution }` (cancels open runs, stops a repeat) |
| `GET /executions/inputs` | `?workflowId` | `{ fields: RunInputField[], listColumns? }` |

`ExecutionRow`: `{ id, workflowId, workflowName, version, mode, status, source: { kind, listId?, listName? }, total,
started, counts: { running, waiting, completed, failed, cancelled }, scheduledAt, repeat, createdBy, createdAt,
startedAt, finishedAt, error }`.

## 3. Agents

- A library of everyday agents (skills) beside the Showcase ones, each a Markdown skill with channels, inputs and an
  allow-list of existing tools: lead qualifier, appointment and callback booking, customer support (order status,
  returns, hand-off), payment reminder, delivery address confirmation, feedback and NPS, win-back, new-store onboarding
  coach, and back-office job agents (summarise a conversation, translate, write copy, research and enrich a lead,
  triage and route). Installable from the Agents tab.
- **Agents working together** in a workflow: `agent.router` (a supervisor picks which agent handles the subject, one
  exit per agent), `agent.team` (several agents at once; waits for all, merges their outputs), agents handing context
  to the next through `{{nodes.<id>.output}}`, and `flow.subworkflow` to compose workflows.

## 4. Nodes

On top of today's 26: flow (`flow.subworkflow`, `flow.split` A/B, `flow.wait_until`, `flow.stop`), data
(`data.lookup` contact/customer/order/product, `data.transform`, `data.date`, `list.add`, `contact.tag`,
`contact.note`), AI through the gateway (`ai.extract`, `ai.summarize`, `ai.translate`, `ai.sentiment`, `ai.generate`,
`agent.router`, `agent.team`), messages (`email.send`, `whatsapp.media`, `whatsapp.buttons`, `notify.staff`), people
(`human.approval`), store (`store.order`, `store.coupon`). Every node has a real executor, a manifest entry the
inspector renders from, validation and tests. A waiting node may keep waiting after an event (`agent.team`, approvals).

## 5. Done means

- The Showcase workflow runs as a test execution (≤5 subjects) and as a production execution on a list, with the same
  inputs, and both show their runs and steps.
- Every node type runs in the engine tests; channel nodes are checked against the real channels on production with a
  test execution to the founder's own numbers.
- Repo checks green: tsc, lint, unit, integration, API mirror, component ratchet, cli manifest, DB-backed API tests.

## Phases

1. Section rename + Executions (backend and UI) + Program retired.
2. Agent library + multi-agent nodes.
3. New nodes.
4. End-to-end pass, docs, release.
