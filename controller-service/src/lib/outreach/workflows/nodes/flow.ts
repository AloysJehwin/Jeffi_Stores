import { createHash } from 'node:crypto'
import { buildInputs, childContract } from './callable'
import { at, errText, minutesOf } from './shared'
import { nextTimeOfDay, parseWhen } from './time'
import { stepKey, type NodeExecutor } from './types'

const MAX_DEPTH = 3
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const truthy = (v: unknown) => v !== false && v !== 'false' && v !== 0 && v !== '0'
const nodeOut = (o: unknown): Record<string, unknown> => (o && typeof o === 'object' ? (o as Record<string, unknown>) : {})

/**
 * Starts another workflow for the same subject. A waited-for child is started without advancing, so the cron takes it up
 * a moment later, after this run has parked: its 'workflow.finished' event can never arrive before the parent waits. The
 * source_ref's 'sub:' prefix is what makes the engine send that event. A child nobody waits for advances at once (an
 * inbound call handed over must be answered within seconds). A workflow id from a {{template}} must name a published
 * callable workflow.
 */
export const flowSubworkflow: NodeExecutor = {
  async execute(ctx) {
    const failed = (error: string) => ({ kind: 'next' as const, port: 'failed', output: { error } })
    const workflowId = String(ctx.config.workflowId ?? '').trim()
    if (!workflowId) return failed('no_workflow')
    if (workflowId === ctx.workflow.id) return failed('same_workflow')
    const templated = String((ctx.node?.config as Record<string, unknown> | undefined)?.workflowId ?? '').includes('{{')
    if (templated && !UUID.test(workflowId)) return failed('bad_workflow_id')
    const trigger = ctx.run.context.trigger.data ?? {}
    const depth = Number(trigger._depth ?? 0) || 0
    if (depth >= MAX_DEPTH) return failed('too_deep')
    try {
      // A child that declares inputs (trigger.workflow) gets exactly those, checked before it starts; any other child keeps this run's trigger data.
      const contract = await childContract(workflowId)
      if (templated && !contract) return failed('not_callable')
      let childData: Record<string, unknown> = trigger
      if (contract) {
        const built = buildInputs(contract.inputs, ctx.config.inputs && typeof ctx.config.inputs === 'object' ? (ctx.config.inputs as Record<string, unknown>) : {})
        if ('error' in built) return failed(built.error)
        childData = built.data
      }
      const { startRun } = await import('../runs')
      const sourceRef = `sub:${ctx.run.id}:${ctx.node.id}:${stepKey(ctx)}`
      const r = await startRun({
        workflowId,
        subject: ctx.config.subject === 'none' || !ctx.run.subject_id ? { type: 'none' } : { type: 'contact', id: ctx.run.subject_id },
        source: ctx.run.source === 'test' ? 'test' : 'manual',
        dry: !!ctx.run.is_dry,
        sourceRef,
        triggerData: { ...childData, parentRunId: ctx.run.id, _depth: depth + 1 },
        advance: !truthy(ctx.config.wait),
      })
      let runId: string
      if ('skipped' in r) {
        // A replay after a crash finds the child this very step started: wait for it (or take its result), never start twice.
        if (r.skipped !== 'duplicate_or_open') return failed(r.skipped)
        const { outreachPool } = await import('../../db')
        const prior = await outreachPool().query(`SELECT id, status, context->'result' AS result FROM workflow_runs WHERE workflow_id = $1 AND source_ref = $2 LIMIT 1`, [workflowId, sourceRef])
        const row = prior.rows?.[0] as { id: string; status: string; result?: unknown } | undefined
        if (!row) return failed(r.skipped)
        if (row.status === 'completed') return { kind: 'next', port: 'completed', output: { runId: row.id, status: 'completed', result: row.result ?? null } }
        if (row.status === 'failed' || row.status === 'cancelled') return failed(`child_${row.status}`)
        runId = row.id
      } else runId = r.run.id
      if (!truthy(ctx.config.wait)) return { kind: 'next', port: 'completed', output: { runId, started: true } }
      return { kind: 'wait', wait: { event: 'workflow.finished', match: { runId }, timeoutAt: at(ctx.now, minutesOf(ctx.config.timeoutMinutes, 1440)).toISOString() }, output: { runId } }
    } catch (e) {
      return failed(errText(e))
    }
  },
  resume(ctx, event) {
    const runId = nodeOut(ctx.run.context.nodes[ctx.node.id]).runId ?? null
    if (event === 'timeout') return { port: 'failed', output: { runId, timedOut: true } }
    const status = String(event.data.status ?? '')
    return { port: status === 'completed' ? 'completed' : 'failed', output: { runId: event.data.runId ?? runId, status, outcome: event.data.outcome ?? null, result: event.data.result ?? null } }
  },
}

/** 'a' or 'b' for a subject: a hash of the test name and the subject (the run id when it has none), so a number always lands on the same side. */
export function splitSide(salt: string, subjectId: string, percent: number): 'a' | 'b' {
  const bucket = (createHash('sha1').update(`${salt}:${subjectId}`).digest().readUInt32BE(0) % 10000) / 100
  return bucket < percent ? 'a' : 'b'
}

export const flowSplit: NodeExecutor = {
  async execute(ctx) {
    const raw = Number(ctx.config.percent)
    const percent = Number.isFinite(raw) ? Math.min(100, Math.max(0, raw)) : 50
    const salt = String(ctx.config.salt ?? '').trim() || `${ctx.workflow.id}:${ctx.node.id}`
    const side = splitSide(salt, ctx.run.subject_id ?? ctx.run.id, percent)
    return { kind: 'next', port: side, output: { side, percent } }
  },
}

export const flowWaitUntil: NodeExecutor = {
  async execute(ctx) {
    const date = ctx.config.mode === 'date'
    const until = date ? parseWhen(ctx.config.date) : nextTimeOfDay(ctx.now, String(ctx.config.time ?? ''))
    if (!until) return { kind: 'fail', error: date ? 'invalid_date' : 'invalid_time' }
    return { kind: 'delay', until: until.toISOString() }
  },
}

export const flowStop: NodeExecutor = {
  async execute(ctx) {
    return { kind: 'fail', error: String(ctx.config.reason || 'stopped').slice(0, 300) }
  },
}

const MAX_LOOP_ITEMS = 50

/** A JSON array, or text split on new lines (or commas when there are none). */
export function loopItems(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw
  const s = String(raw ?? '').trim()
  if (!s) return []
  if (s.startsWith('[')) {
    try {
      const v = JSON.parse(s)
      if (Array.isArray(v)) return v
    } catch {
      /* not JSON: split below */
    }
  }
  return (s.includes('\n') ? s.split('\n') : s.split(',')).map(x => x.trim()).filter(Boolean)
}

/**
 * Loop Over Items: takes "item" once per entry ({{vars.item}}, {{vars.index}}), or once per batch when the batch size is above 1
 * ({{vars.item}} is then the batch's list and {{vars.index}} where it starts), then "done". Its progress is its own output on
 * the run, so the edge back from the body into this node moves to the next turn; a finished loop entered again starts over.
 */
export const flowLoop: NodeExecutor = {
  async execute(ctx) {
    const prev = nodeOut((ctx.scope.nodes as Record<string, unknown> | undefined)?.[ctx.node.id])
    const going = Array.isArray(prev.items) && prev.done !== true
    const items = going ? (prev.items as unknown[]) : loopItems(ctx.config.items).slice(0, Math.min(MAX_LOOP_ITEMS, Math.max(1, Number(ctx.config.max) || MAX_LOOP_ITEMS)))
    const rawBatch = Math.floor(Number(ctx.config.batchSize))
    const batch = Number.isFinite(rawBatch) && rawBatch > 1 ? Math.min(rawBatch, MAX_LOOP_ITEMS) : 1
    const index = going ? Number(prev.index) + batch : 0
    if (index >= items.length) return { kind: 'next', port: 'done', output: { items, index: items.length, count: items.length, done: true } }
    const item = batch > 1 ? items.slice(index, index + batch) : items[index]
    return { kind: 'next', port: 'item', output: { items, index, item, count: items.length, done: false }, vars: { item, index } }
  },
}

export const flowNoop: NodeExecutor = {
  async execute() {
    return { kind: 'next', port: 'out', output: {} }
  },
}
