# Admin panel automations: workflows and shopper agents per store

Status: approved to start (2026-12-02). Follows `PLATFORM_AGENTS.md` (shopper agents belong to the admin panel) and
`WORKFLOWS_BEYOND_OUTREACH.md` phases 2-3.

## Shape

- **Shared core** in `infra/shared/store-core/src/lib/workflows/` (`core/`): types, node manifest, graph, template,
  validate, engine, runs, executions, store, and the host-neutral node executors. Not a separate package: the engine
  needs store-core's `@/` modules (ai-client, db, admin-notify), and store-core may not import `@controller`.
- **Hosts** inject everything app-specific (`core/host.ts`): `scope`, `db`, `subjects` (load, scope, reach, upsert,
  lookup, label, findWaitingByPhone), `guard` (gate, withLock, mayStart), `senders`, `tools`, `events`, host-only
  `nodes`, `triggers.poll`, `agents`, `ai.feature`, `links`, `limits`.
  - **Outreach host** (`controller-service/src/lib/outreach/workflows/host.ts`): today's code, unchanged behaviour. The
    current files become facades (`createEngine(outreachHost)` etc.), so no hook caller changes.
  - **Store host** (`packages/store-core/src/lib/workflows/store/`): the store's own DB under tenant context; subjects
    customer, order, product, none; sends through the store's own senders and wallet; guards below.
- **Scope filter everywhere.** The flagship DB holds both outreach and store runs, so every engine and execution query
  filters on the workflow's scope. Without it the outreach cron advances store runs and fails them (`no_contact`).

## Store host

- **Cron:** a `store_workflows` job in `cron-jobs.ts` (`tenantScope: 'workflows:read'`), fanned out per store by the
  controller's `/api/cron/fanout` and plan-gated; route `admin-service/src/app/api/(internal)/cron/store-workflows`.
  Each tick exits early without active store workflows, then drains the outbox, advances due runs, starts polled
  events, starts due executions, runs due agent tasks.
- **Events:** real changes go to an outbox (`workflow_events`) written by row triggers in the same transaction (order
  placed, paid, shipped, delivered, cancelled, RTO, payment failed, stock low, back in stock, review received, customer
  created; the trigger returns early when the store has no active workflow). Time-derived events (checkout abandoned,
  review missing, birthday, win-back) stay polls, reusing the campaign scenarios' `findEligible` through
  `trigger.scenario`.
- **Inbound replies**, in `onCustomerMessage` and the wa-ai inbox flow: a pending confirm card first, then a waiting
  workflow run (`whatsapp.reply`), then an active agent job, then the reply engine, then the support AI.
- **Guards** (in the host, never optional for a node): store switch `workflowsEnabled` (off by default; off = blocked
  delay, test runs only to the store's verified admin mobiles), subject state (inactive, marketing opt-out for
  marketing workflows, WhatsApp STOP, active hand-off), channel rules (opt-in, 24-hour window, DLT/DND for SMS,
  unsubscribe footer), quiet hours (store setting, default 21:00-09:00 IST), per-customer daily message cap, per-phone
  lock, wallet (402 = blocked delay + one owner notification).

## Nodes per scope

- Shared (49): triggers manual/event/webhook, messages, waits, logic, flow, data, AI, people, integration, agents.
- Store only: the 9 `store.*`/`support.ticket` nodes rebased on the store's data, `customer.tag/note/optout/handoff/
  check`, `trigger.schedule`, `trigger.segment`, `trigger.scenario`, `coupon.create` (new single-use, idempotent
  coupon helper bound to the phone at checkout), `loyalty.award/adjust`, `order.note/tag/hold` (money-moving nodes need
  a `human.approval` upstream), `campaign.send`; `flow.for_each` and `flow.merge` for both scopes.
- Platform only: `trigger.list`, `link.send`, `showcase.*`, `list.add`, `contact.*`, `call.place` (until store voice),
  owner events.

## Shopper agents

- Skill core moves to `packages/store-core/src/lib/agents/skill/` (parse, render, validate, modules, tool manifest,
  limits, AI-denial guards, language lines); the controller re-exports it.
- Store runtime in `packages/store-core/src/lib/agents/store/`: jobs, a turn engine built on the support AI's loop
  (sessions and messages in `support_*`, so staff see and can take over), the 17 store tools rebased plus the support
  agent's propose cards, and the shopper library moved from the controller's `shopper-library.ts`.
- WhatsApp on the store's own number first; voice later (voice-service becomes multi-tenant, caller ID per store).
- DDL (tenant set, `admin-service/database/tables/automations.sql`): `agent_skills`, `agent_skill_versions`,
  `agent_jobs`, `agent_tasks`, later `agent_calls`; `support_sessions.agent_job_id`; on workflow tables
  `workflow_runs.reach_phone`, `workflows.settings`, `workflows.trigger_type/trigger_event/template_key`; `workflow_events`
  outbox; `coupons.generated_for_phone/ref`; plan limits `plans.max_active_workflows`, `workflow_runs_per_day`,
  `max_shopper_agents`. One migration: widen `workflow_runs_source_check` (schedule, segment, scenario).

## Admin UI

- Nav group **Automations** (after Marketing): Workflows (`workflows:read`), Shopper agents (`shopper_agents:read`).
- Pages under `admin-service/src/app/(admin)/admin/automations/`; API under `/api/admin/workflows/**` with exactly the
  controller's shapes, so the shared UI only switches its API base.
- Canvas, inspector, runs, executions and skill editor components move to `infra/shared/store-core/src/components/
  workflows/` behind a `WorkflowUiProvider` (scope, API and page base, write scope, audiences, settings slots).
- Template gallery: the shopper templates leave the controller, plus abandoned checkout with coupon, payment-failed
  recovery, back in stock, birthday, win-back, low stock to purchase order, WhatsApp help desk, delivery check.
- Scopes `workflows:read/write`, `shopper_agents:read/write`; plan features Pro and Enterprise.

## Billing and limits

AI through the gateway only (features `store_workflow`, `store_agent`, `store_agent_voice`) billed to the store via
`billingTenantId()`, plan gate `ai:storefront`; messaging debits the store wallet as today; quotas from the plan
(active workflows, runs per day, agents); per-customer message cap; tick limits per store.

## Phases

| Phase | Deliverable | Size |
| --- | --- | --- |
| 0 | Scope filters in the engine and executions sweeps, `NodeSpec.scopes`, `validateGraph({ scope })`; no outreach change | 1 day |
| 1 | Shared core with the outreach host and facades; tests move with a fake host | 3-4 days |
| 2 | Store host (dark): subjects, guards, senders, tools, cron, inbound hook, admin API, scopes, DDL, `workflowsEnabled` | 3-4 days |
| 3 | Admin builder: shared components, Automations pages, templates, store executions | 3 days |
| 4 | Outbox and store events, schedule/segment/scenario triggers, for-each/merge, coupon, loyalty, order nodes | 4-5 days |
| 5 | Shopper agents on WhatsApp: skill core, store runtime and tools, library, agent DDL, Agents tab | 4-5 days |
| 6 | Store voice agents (telephony and DLT decisions first) | 4-6 days |
| 7 | Move the flagship's shopper workflows and jobs to store scope; retire the controller's shopper code | 2 days |

Each phase keeps the controller's outreach working (facades, dark launch, the full check set per phase).
