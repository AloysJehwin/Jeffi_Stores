import { outreachPool } from '../../db'
import { resolvePath } from '../template'
import type { NodeResult } from '../types'
import { toList } from './lists'
import { at, errText, minutesOf } from './shared'
import type { KeepWaiting, NodeContext, NodeExecutor, ResumeResult } from './types'

const MAX_DEPTH = 3
const DEFAULT_PER_MINUTE = 20
const MAX_PER_MINUTE = 600
const MAX_RESULT_BYTES = 16_000
// Reasons that mean the callable workflow itself cannot be started, whatever the item.
const WORKFLOW_LEVEL = new Set(['not_found', 'not_published', 'not_active', 'no_trigger'])

const truthy = (v: unknown) => v !== false && v !== 'false' && v !== 0 && v !== '0' && v != null && v !== ''
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const failed = (error: string, extra: Record<string, unknown> = {}): NodeResult => ({ kind: 'next', port: 'error', output: { ok: false, error, ...extra } })

/** Where the fan-out stands; kept as the node's output on the run, so every later tick and event reads it from there. */
interface EachState {
  total: number
  /** The next item to start (skipped items count as passed). */
  nextIndex: number
  /** Items that have a child run, new or found again after a replay. */
  started: number
  skipped: number
  /** Why items were skipped, by reason. */
  skippedBy: Record<string, number>
  /** When the next batch is due. */
  nextAt: string | null
  /** When a wait for all gives up. */
  deadline: string
  /** What finished children returned, by child run id (from their workflow.finished events). */
  res?: Record<string, unknown>
}

const stateOf = (ctx: NodeContext): EachState | null => {
  const o = ctx.run.context.nodes[ctx.node.id]
  return isObj(o) && typeof o.total === 'number' && typeof o.nextIndex === 'number' ? (o as unknown as EachState) : null
}

const perMinuteOf = (config: Record<string, any>): number => {
  const n = Math.floor(Number(config.perMinute))
  return Number.isFinite(n) && n >= 1 ? Math.min(n, MAX_PER_MINUTE) : DEFAULT_PER_MINUTE
}

const prefixOf = (ctx: NodeContext) => `each:${ctx.run.id}:${ctx.node.id}:`

/** Starts the next `perMinute` items. Stops early with `fatal` when the workflow itself cannot be started. */
async function startBatch(ctx: NodeContext, items: unknown[], st: EachState): Promise<{ state: EachState; fatal?: string }> {
  const { startRun, upsertWorkflowContact } = await import('../runs')
  const { getWorkflowRow } = await import('../store')
  const child = await getWorkflowRow(String(ctx.config.workflowId))
  const audience = child?.audience ?? 'lead'
  const trigger = ctx.run.context.trigger.data ?? {}
  const depth = Number(trigger._depth ?? 0) || 0
  const phoneField = String(ctx.config.phoneField ?? '').trim()
  const state: EachState = { ...st, skippedBy: { ...st.skippedBy } }
  const end = Math.min(st.total, st.nextIndex + perMinuteOf(ctx.config))
  const skip = (why: string) => {
    state.skipped++
    state.skippedBy[why] = (state.skippedBy[why] ?? 0) + 1
  }
  for (let i = st.nextIndex; i < end; i++) {
    const item = items[i]
    if (item === undefined) {
      skip('item_missing')
      state.nextIndex = i + 1
      continue
    }
    let subject: { type: 'contact' | 'none'; id: string | null } = { type: 'none', id: null }
    if (phoneField) {
      const phone = resolvePath(item, phoneField)
      if (phone == null || phone === '') {
        skip('no_phone')
        state.nextIndex = i + 1
        continue
      }
      try {
        const extra = isObj(item) && audience === 'owner' ? { tenant: item.tenant, owner: item.owner } : {}
        const contact = await upsertWorkflowContact(audience, { phone: String(phone), name: isObj(item) && typeof item.name === 'string' ? item.name : null, extra })
        subject = { type: 'contact', id: contact.id }
      } catch {
        skip('bad_contact')
        state.nextIndex = i + 1
        continue
      }
    }
    const r = await startRun({
      workflowId: String(ctx.config.workflowId),
      subject,
      source: ctx.run.source === 'test' ? 'test' : 'manual',
      dry: !!ctx.run.is_dry,
      sourceRef: `${prefixOf(ctx)}${i}`,
      parentRunId: ctx.run.id,
      triggerData: { ...(isObj(item) ? item : {}), item, index: i, parentRunId: ctx.run.id, _depth: depth + 1 },
      advance: false, // the worker takes it up after this run has parked
    })
    if ('run' in r || r.skipped === 'duplicate_or_open') state.started++
    else if (WORKFLOW_LEVEL.has(r.skipped)) return { state, fatal: r.skipped }
    else skip(r.skipped)
    state.nextIndex = i + 1
  }
  state.nextAt = state.nextIndex < state.total ? at(ctx.now, 1).toISOString() : null
  return { state }
}

interface Child {
  id: string
  index: number
  status: string
  result: unknown
}

async function children(ctx: NodeContext): Promise<Child[]> {
  const r = await outreachPool().query(
    `SELECT id, status, source_ref, context->'result' AS result FROM workflow_runs WHERE parent_run_id = $1 AND starts_with(source_ref, $2)`,
    [ctx.run.id, prefixOf(ctx)]
  )
  return ((r.rows ?? []) as any[])
    .map(row => ({ id: String(row.id), index: Number(String(row.source_ref).split(':').pop()), status: String(row.status), result: row.result ?? null }))
    .sort((a, b) => a.index - b.index)
}

const DONE = new Set(['completed', 'failed', 'cancelled'])

async function tally(ctx: NodeContext, st: EachState) {
  const kids = await children(ctx)
  const done = kids.filter(k => DONE.has(k.status))
  const results = done.map(k => st.res?.[k.id] ?? k.result).filter(v => v !== null && v !== undefined)
  return {
    completed: done.filter(k => k.status === 'completed').length,
    failed: done.filter(k => k.status !== 'completed').length,
    pending: Math.max(kids.length, st.started) - done.length,
    results,
  }
}

const base = (st: EachState) => ({ ok: true, total: st.total, started: st.started, skipped: st.skipped, skippedBy: st.skippedBy })

// While a run is parked the engine moves it along only through the node's exits, so a pause between batches is a wait the
// node keeps re-arming itself: the worker wakes the run at `nextAt`, resume() starts the next batch and persists its progress.
const waitSpec = (ctx: NodeContext, timeoutAt: string) => ({ event: 'workflow.finished' as const, match: { parentRunId: ctx.run.id }, timeoutAt })

/** What the node does once a batch is out: pause for the next one, go on at once, or wait for the children. */
async function settle(ctx: NodeContext, st: EachState): Promise<NodeResult> {
  if (st.nextIndex < st.total) return { kind: 'wait', wait: waitSpec(ctx, st.nextAt ?? at(ctx.now, 1).toISOString()), output: { ...st } }
  if (!truthy(ctx.config.wait)) return { kind: 'next', port: 'out', output: base(st) }
  const t = await tally(ctx, st)
  if (t.pending <= 0) return { kind: 'next', port: 'out', output: { ...base(st), completed: t.completed, failed: t.failed, results: t.results } }
  return { kind: 'wait', wait: waitSpec(ctx, st.deadline), output: { ...st, completed: t.completed, failed: t.failed } }
}

/** Persists the node's progress and the next wake time from inside resume(); only while no advancer holds the run. */
async function park(ctx: NodeContext, st: EachState, wakeAt: string): Promise<void> {
  await outreachPool().query(
    `UPDATE workflow_runs SET context = jsonb_set(context, ARRAY['nodes', $2::text], $3::jsonb), wake_at = $4, updated_at = now()
      WHERE id = $1 AND status = 'waiting' AND wait->>'nodeId' = $2 AND (lease_until IS NULL OR lease_until < now())`,
    [ctx.run.id, ctx.node.id, JSON.stringify(st), wakeAt]
  )
}

export const flowForEachRun: NodeExecutor = {
  async execute(ctx) {
    const workflowId = String(ctx.config.workflowId ?? '').trim()
    if (!workflowId) return failed('no_workflow')
    if (workflowId === ctx.workflow.id) return failed('same_workflow')
    if ((Number(ctx.run.context.trigger.data?._depth ?? 0) || 0) >= MAX_DEPTH) return failed('too_deep')
    const l = toList(ctx.config.items)
    if ('error' in l) return failed(l.error)
    const st: EachState = { total: l.items.length, nextIndex: 0, started: 0, skipped: 0, skippedBy: {}, nextAt: null, deadline: at(ctx.now, minutesOf(ctx.config.timeoutMinutes, 1440)).toISOString() }
    if (!st.total) return { kind: 'next', port: 'out', output: { ...base(st), completed: 0, failed: 0, results: [] } }
    try {
      const b = await startBatch(ctx, l.items, st)
      if (b.fatal) return failed(b.fatal, { started: b.state.started })
      return await settle(ctx, b.state)
    } catch (e) {
      return failed(errText(e))
    }
  },

  async resume(ctx, event): Promise<ResumeResult | KeepWaiting> {
    const st = stateOf(ctx)
    if (!st) return { port: 'error', output: { ok: false, error: 'no_state' } }
    const waitAll = truthy(ctx.config.wait)
    const batching = st.nextIndex < st.total
    try {
      if (event !== 'timeout') {
        if (batching || !waitAll) return { keepWaiting: true }
        // Another fan-out of the same run may have children too: only this node's count.
        const kids = await children(ctx)
        const mine = kids.find(k => k.id === String(event.data.runId ?? ''))
        let next = st
        if (mine && event.data.result != null) {
          const res = { ...(st.res ?? {}), [mine.id]: event.data.result }
          if (JSON.stringify(res).length <= MAX_RESULT_BYTES) next = { ...st, res }
        }
        const t = await tally(ctx, next)
        if (t.pending <= 0) return { port: 'out', output: { ...base(next), completed: t.completed, failed: t.failed, results: t.results } }
        return { keepWaiting: true, progress: { ...(next.res ? { res: next.res } : {}), completed: t.completed, failed: t.failed } }
      }
      if (!batching) {
        // The real time limit of a wait for all.
        const t = await tally(ctx, st)
        return { port: t.pending <= 0 ? 'out' : 'timeout', output: { ...base(st), completed: t.completed, failed: t.failed, results: t.results, ...(t.pending > 0 ? { timedOut: true, pending: t.pending } : {}) } }
      }
      if (st.nextAt && Date.parse(st.nextAt) > ctx.now.getTime()) {
        await park(ctx, st, st.nextAt)
        return { keepWaiting: true }
      }
      const l = toList(ctx.config.items)
      if ('error' in l) return { port: 'error', output: { ok: false, error: l.error, started: st.started } }
      const b = await startBatch(ctx, l.items, st)
      if (b.fatal) return { port: 'error', output: { ok: false, error: b.fatal, started: b.state.started } }
      if (b.state.nextIndex < b.state.total) {
        await park(ctx, b.state, b.state.nextAt ?? at(ctx.now, 1).toISOString())
        return { keepWaiting: true }
      }
      if (!waitAll) return { port: 'out', output: base(b.state) }
      const t = await tally(ctx, b.state)
      if (t.pending <= 0) return { port: 'out', output: { ...base(b.state), completed: t.completed, failed: t.failed, results: t.results } }
      await park(ctx, b.state, b.state.deadline)
      return { keepWaiting: true }
    } catch (e) {
      return { port: 'error', output: { ok: false, error: errText(e) } }
    }
  },
}
