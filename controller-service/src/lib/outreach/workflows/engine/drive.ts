import { randomUUID } from 'node:crypto'
import { outreachPool } from '../../db'
import { edgeFrom, withDefaults } from '../graph'
import { heldMessage } from '../hold-text'
import { installHttpCapture } from '../http-capture'
import { nodePorts, nodeSpec } from '../node-manifest'
import { specNeedsContact } from '../node-manifest/types'
import { isJoinNode } from '../library/hooks'
import { executorOf } from '../library/registry'
import { isKeepWaiting, isReWait, type ReWait, type ResumeResult } from '../nodes/types'
import { closingMerge } from '../parallel'
import { RunLogger, withRunLog, type LogLine } from '../run-log'
import {
  MAX_STEPS_PER_ADVANCE,
  MAX_STEPS_PER_RUN,
  type NodeResult,
  type WaitSpec,
  type WorkflowGraph,
  type WorkflowNode,
  type WorkflowRunRow,
  type WorkflowRunStatus,
} from '../types'
import { admit } from './admission'
import { fillInput } from './fill-input'
import { descendantsOf, earliestWake, groupsOf, insertBranches, loadLiveBranches, mergeOptions, mergeSatisfied, writeBranch, type BranchRow, type Q } from './branches'
import { resumeFor } from './events'
import { execute, retryable, withTimeout } from './execute'
import { advanceFailed } from './failure'
import { claim, finish, freshContact, HEARTBEAT_MS, load, log, MAX_CONTEXT_BYTES, MAX_OUTPUT_BYTES, NO_CONTACT, nodeContext, recordStep, renewLease, save, type Loaded } from './state'

const MAX_RETRY_DELAY_S = 86_400
const ERROR_PORTS = new Set(['error', 'failed'])
const DEFAULT_MAX_BLOCKED_MINUTES = 1440
const errText = (e: unknown) => ((e as Error)?.message || 'error').slice(0, 300)

const labelOf = (node: WorkflowNode) => node.label || nodeSpec(node.type)?.label || node.type

// Engine-private keys on the run's context (not visible to templates). `_branched`: the run has forked and has branch rows.
// `_rewaits`: re-parks (C10), left out of the step limit.
type Private = { _attempts?: Record<string, number>; _held?: string | null; _branched?: boolean; _rewaits?: number }
const priv = (run: WorkflowRunRow) => run.context as unknown as Private

// ---- advancing ----

/** Records a node's output on the run; a wait resumed by a WhatsApp reply also becomes {{nodes.last_reply.*}}. */
function applyOutput(run: WorkflowRunRow, node: WorkflowNode, output: Record<string, unknown> | undefined, vars?: Record<string, unknown>, heard?: string): void {
  const full = output ?? {}
  // Above the cap the context keeps a stub; the whole output stays on the step row (run.steps is that step's seq here).
  const text = JSON.stringify(full)
  const out = text.length <= MAX_OUTPUT_BYTES ? full : { truncated: true, preview: text.slice(0, 2000), stepSeq: run.steps }
  run.context.nodes[node.id] = out
  if (vars) run.context.vars = { ...run.context.vars, ...vars }
  if (heard === 'whatsapp.reply') run.context.nodes.last_reply = out
}

/** What an End node hands back, kept on the run; past the output cap a stub stays. */
function storeResult(run: WorkflowRunRow, result: Record<string, unknown> | undefined): void {
  if (!result) return
  const text = JSON.stringify(result)
  run.context.result = text.length <= MAX_OUTPUT_BYTES ? result : { truncated: true, preview: text.slice(0, 2000) }
}

/** The whole context past its cap fails the run instead of bloating every save; the steps keep the outputs. */
async function failIfContextTooLarge(run: WorkflowRunRow): Promise<boolean> {
  if (JSON.stringify(run.context).length <= MAX_CONTEXT_BYTES) return false
  const trigger = run.context.trigger
  const small = JSON.stringify(trigger ?? null).length <= MAX_OUTPUT_BYTES
  run.context = { ...run.context, trigger: small ? trigger : { kind: trigger.kind, data: { truncated: true } }, vars: {}, nodes: { truncated: true, reason: 'context_too_large' } }
  await finish(run, 'failed', { error: 'context_too_large' })
  return true
}

/** Keeps the lease alive while a node runs; a refused renewal (cancelled, or another advancer holds the run) aborts the node. */
function heartbeat(run: WorkflowRunRow, ctrl: AbortController, lg: RunLogger): ReturnType<typeof setInterval> {
  const t = setInterval(() => {
    renewLease(run)
      .then(ok => {
        if (ok || ctrl.signal.aborted) return
        lg.add({ level: 'warn', kind: 'run', message: 'Lease lost or run cancelled: the node is told to stop', nodeId: null })
        ctrl.abort(new Error('lease_lost'))
      })
      .catch(() => {})
  }, HEARTBEAT_MS)
  t.unref?.()
  return t
}

/**
 * Moves one run forward until it waits, ends or has taken MAX_STEPS_PER_ADVANCE steps (the cron picks it up again).
 * `resume` is the exit a waiting node's event (or timeout) chose, or a new wait it parks the run on again. `branchId`
 * names the parallel branch the event is for. Null when the run is not open or another caller holds its lease.
 */
export async function advanceRun(runId: string, resume?: ResumeResult | ReWait, waitNodeId?: string | null, branchId?: string | null): Promise<{ status: WorkflowRunStatus } | null> {
  const now = new Date()
  let run: WorkflowRunRow | null = null
  let logger: RunLogger | null = null
  try {
    // A branch's wait is checked against its own row after the claim, not against the run's wait.
    run = await claim(runId, now, resume && !branchId ? waitNodeId ?? null : null)
    if (!run) return null
    installHttpCapture()
    const claimed = run
    const lg = (logger = new RunLogger(claimed.id, claimed.workflow_id))
    return await withRunLog(lg, () => drive(claimed, lg, resume, now, waitNodeId ?? null, branchId ?? null))
  } catch (e) {
    log(`run ${runId} could not advance`, e)
    logger?.error('The run could not advance', e)
    // Back off 2, 4, 8, 16 minutes; the fifth failure in a row fails the run.
    if (run) await advanceFailed(run, e).catch(err => log(`run ${runId} failure not recorded`, err))
    return null
  } finally {
    if (logger) await logger.flush()
  }
}

/** Where a node's exit leads, logged; null ends the run there. */
function follow(run: WorkflowRunRow, graph: WorkflowGraph, node: WorkflowNode, port: string, lg: RunLogger, nodes: Map<string, WorkflowNode>) {
  const edge = edgeFrom(graph, node.id, port)
  if (edge) run.context.prev = node.id
  const to = edge ? nodes.get(edge.to) : undefined
  lg.add({ kind: 'branch', message: edge ? `"${port}" → ${to ? labelOf(to) : edge.to}` : `"${port}" has no connection`, data: { port, to: edge?.to ?? null } })
  return edge
}

// ---- one advance ----

/** Everything one advance shares between the run's cursor and its branches. */
interface Env {
  run: WorkflowRunRow
  l: Loaded
  graph: WorkflowGraph
  nodes: Map<string, WorkflowNode>
  lg: RunLogger
  startedAt: Date
  budget: { left: number }
  /** The branch rows that are not history; null until the run has forked or an event names a branch. */
  live: BranchRow[] | null
  /** Branches whose timeout resume gave nothing: not tried again in this advance. */
  skipWake: Set<string>
}

/** A cursor: the run itself (row null) or one of its branches. */
interface Frame {
  row: BranchRow | null
}
const ROOT: Frame = { row: null }

type FrameEnd = { out: { status: WorkflowRunStatus } } | 'parked' | 'arrived' | 'forked' | 'ended' | 'budget'
const cancelled: { out: { status: WorkflowRunStatus } } = { out: { status: 'cancelled' } }

const releaseLease = (run: WorkflowRunRow) => outreachPool().query(`UPDATE workflow_runs SET lease_until = NULL WHERE id = $1 AND lease_token = $2::uuid`, [run.id, run.lease_token ?? null])

async function drive(run: WorkflowRunRow, lg: RunLogger, resume: ResumeResult | ReWait | undefined, startedAt: Date, waitNodeId: string | null, branchId: string | null): Promise<{ status: WorkflowRunStatus } | null> {
  const l = await load(run)
  if (!l) {
    await finish(run, 'failed', { error: 'workflow_missing' })
    return { status: 'failed' }
  }
  if (l.graph.engine === 'items') {
    // n8n-style items workflows run on their own engine (items/drive.ts); admission limits apply the same way.
    if (!resume && !run.wait && !run.admitted_at) {
      const held = await admit(run, l.wf)
      if (held) {
        run.status = 'waiting'
        run.wait = null
        run.wake_at = held.until
        return { status: (await save(run, false)) ? 'waiting' : 'cancelled' }
      }
    }
    const { driveItems } = await import('../items/drive')
    return driveItems(run, l, lg, isReWait(resume) ? undefined : resume, startedAt)
  }
  const { graph, nodes } = l
  const env: Env = { run, l, graph, nodes, lg, startedAt, budget: { left: MAX_STEPS_PER_ADVANCE }, live: null, skipWake: new Set() }

  if (branchId) {
    // An event for one parallel branch: it must still wait at that node.
    env.live = await loadLiveBranches(run.id)
    const row = env.live.find(b => b.id === branchId)
    if (!resume || !row || row.status !== 'waiting' || !row.wait || (waitNodeId && row.wait.nodeId !== waitNodeId)) {
      await releaseLease(run)
      return null
    }
    run.status = 'running'
    const done = await resumeFrame(env, { row }, resume)
    if (done) return done
    return schedule(env)
  }

  if (resume) {
    const done = await resumeFrame(env, ROOT, resume)
    if (done) return done
  } else if (run.wait) {
    // Parked on an event; only that event (or its timeout, via the cron) moves it.
    await outreachPool().query(`UPDATE workflow_runs SET lease_until = NULL WHERE id = $1 AND lease_token = $2::uuid`, [run.id, run.lease_token ?? null])
    return { status: 'waiting' }
  } else {
    run.status = 'running'
    run.wake_at = null
    if (priv(run)._branched) return schedule(env)
  }

  if (!run.admitted_at) {
    const held = await admit(run, l.wf)
    if (held) {
      if (priv(run)._held !== held.reason) lg.add({ level: 'warn', kind: 'admission', message: held.reason === 'rate_limited' ? `Held: the workflow's runs-per-hour limit is reached; tries again at ${held.until}` : `Held: the workflow's runs-at-once limit is reached; tries again at ${held.until}`, data: held, nodeId: null })
      priv(run)._held = held.reason
      run.status = 'waiting'
      run.wait = null
      run.wake_at = held.until
      return { status: (await save(run, false)) ? 'waiting' : 'cancelled' }
    }
    if (priv(run)._held) {
      lg.add({ kind: 'admission', message: 'Let in: under the workflow limits now', nodeId: null })
      delete priv(run)._held
    }
  }

  const end = await runFrame(env, ROOT)
  if (typeof end === 'object') return end.out
  if (end === 'forked') return schedule(env)
  return pause(env)
}

/** Out of steps for this turn: stays running; the cron carries on. */
async function pause(env: Env): Promise<{ status: WorkflowRunStatus }> {
  const { run, lg } = env
  run.status = 'running'
  run.wait = null
  run.wake_at = null
  lg.add({ kind: 'run', message: `Paused after ${MAX_STEPS_PER_ADVANCE} steps in one turn; the cron carries on`, nodeId: null })
  return { status: (await save(run, false)) ? 'running' : 'cancelled' }
}

/** A waiting node's event (or timeout) took an exit: the step is recorded and the frame's cursor moves on. Null to carry on; a status when the run is over or parked. */
async function resumeFrame(env: Env, frame: Frame, resume: ResumeResult | ReWait): Promise<{ status: WorkflowRunStatus } | null> {
  const { run, graph, nodes, lg } = env
  const row = frame.row
  const spec = row ? row.wait : run.wait
  const waiting = nodes.get(spec?.nodeId ?? (row ? '' : run.current_node_id ?? ''))
  const A = (line: LogLine) => lg.add(tag(row, line))
  if (!waiting) {
    if (row) run.current_node_id = row.node_id
    await finish(run, 'failed', { error: 'node_missing' })
    return { status: 'failed' }
  }
  lg.seq = run.steps
  lg.nodeId = waiting.id
  const t0 = new Date()

  if (isReWait(resume)) {
    // The node heard something that is not enough: the run stays on it with a new wait (C10); no exit is taken.
    const wait = { ...resume.wait, nodeId: waiting.id, since: env.startedAt.toISOString() } as WaitSpec
    await recordStep(run, waiting, 'waiting', null, null, resume.output ?? wait, null, t0, 1, row?.id ?? null)
    A({ kind: 'wait', message: `Waiting again for ${[wait.event, ...(wait.events ?? [])].filter((e, i, a) => a.indexOf(e) === i).join(' or ')}${wait.timeoutAt ? ` until ${wait.timeoutAt}` : ''}`, data: { wait, output: resume.output ?? null } })
    if (resume.output) applyOutput(run, waiting, resume.output, undefined, resume.heard)
    run.steps++
    // A re-park is a pause, not a node run: it does not count toward MAX_STEPS_PER_RUN (a fan-out ticks once per batch).
    priv(run)._rewaits = (priv(run)._rewaits ?? 0) + 1
    if (await failIfContextTooLarge(run)) return { status: 'failed' }
    if (!row) {
      run.status = 'waiting'
      run.wait = wait
      run.wake_at = wait.timeoutAt
      return { status: (await save(run, false)) ? 'waiting' : 'cancelled' }
    }
    row.status = 'waiting'
    row.wait = wait
    row.wake_at = wait.timeoutAt
    if (resume.output) row.output = run.context.nodes[waiting.id] as Record<string, unknown>
    if (!(await save(run, true, q => writeBranch(q, row)))) return cancelled.out
    await lg.flush()
    return null
  }

  const isError = ERROR_PORTS.has(resume.port)
  const resumeError = isError ? String((resume.output as Record<string, unknown> | undefined)?.error ?? resume.port) : null
  await recordStep(run, waiting, isError ? 'error' : 'ok', resume.port, null, resume.output ?? null, resumeError, t0, 1, row?.id ?? null)
  A({ level: isError ? 'warn' : 'info', kind: 'node', message: `${labelOf(waiting)} resumed → ${resume.port}`, data: { port: resume.port, output: resume.output ?? null } })
  applyOutput(run, waiting, resume.output, undefined, isError ? undefined : resume.heard)
  if (row) row.output = run.context.nodes[waiting.id] as Record<string, unknown>
  run.steps++
  if (await failIfContextTooLarge(run)) return { status: 'failed' }
  run.wait = null
  run.wake_at = null
  run.status = 'running'
  const edge = follow(run, graph, waiting, resume.port, lg, nodes)
  if (!edge) {
    if (row) run.current_node_id = waiting.id
    if (isError) {
      await finish(run, 'failed', { error: resumeError })
      return { status: 'failed' }
    }
    if (!row) {
      await finish(run, 'completed', { outcome: 'done' })
      return { status: 'completed' }
    }
    const e = await branchEnds(env, row, 'done')
    return typeof e === 'object' ? e.out : null
  }
  if (row) {
    row.node_id = edge.to
    row.status = 'running'
    row.wait = null
    row.wake_at = null
    if (!(await save(run, true, q => writeBranch(q, row)))) return cancelled.out
  } else {
    run.current_node_id = edge.to
    if (!(await save(run, true))) return { status: 'cancelled' }
  }
  await lg.flush()
  return null
}

/** Log lines written for branch work carry the branch id in their data. */
function tag(row: BranchRow | null, line: LogLine): LogLine {
  if (!row) return line
  const d = line.data
  return { ...line, data: d && typeof d === 'object' && !Array.isArray(d) ? { ...(d as object), branchId: row.id } : d === undefined || d === null ? { branchId: row.id } : { value: d, branchId: row.id } }
}

// ---- the loop over one cursor ----

async function runFrame(env: Env, frame: Frame): Promise<FrameEnd> {
  const { run, l, graph, nodes, lg, startedAt } = env
  const row = frame.row
  const A = (line: LogLine) => lg.add(tag(row, line))
  const cursor = () => (row ? row.node_id : run.current_node_id)
  const setCursor = (nodeId: string | null) => {
    if (row) row.node_id = nodeId
    else run.current_node_id = nodeId
  }
  /** Writes the run and, for a branch, its row in one transaction; the lease is kept. */
  const persist = (): Promise<boolean> => {
    if (!row) return save(run, true)
    row.status = 'running'
    return save(run, true, q => writeBranch(q, row))
  }
  const moveTo = (nodeId: string) => (setCursor(nodeId), persist())
  const finishRun = async (status: 'completed' | 'failed', patch: { outcome?: string | null; error?: string | null }): Promise<FrameEnd> => {
    if (row) run.current_node_id = row.node_id
    await finish(run, status, patch)
    return { out: { status } }
  }
  /** This path ends: the run completes at the root; a branch ends alone. */
  const endHere = (outcome: string): Promise<FrameEnd> => (row ? branchEnds(env, row, outcome) : finishRun('completed', { outcome }))
  const park = async (wait: WaitSpec | null, wakeAt: string | null): Promise<FrameEnd> => {
    if (!row) {
      run.status = 'waiting'
      run.wait = wait
      run.wake_at = wakeAt
      return { out: { status: (await save(run, false)) ? 'waiting' : 'cancelled' } }
    }
    row.status = 'waiting'
    row.wait = wait
    row.wake_at = wakeAt
    return (await save(run, true, q => writeBranch(q, row))) ? 'parked' : cancelled
  }
  const apply = (node: WorkflowNode, output: Record<string, unknown> | undefined, vars?: Record<string, unknown>) => {
    applyOutput(run, node, output, vars)
    if (row) row.output = run.context.nodes[node.id] as Record<string, unknown>
  }

  for (;;) {
    if (env.budget.left <= 0) return 'budget'
    env.budget.left--
    if (run.steps - (priv(run)._rewaits ?? 0) >= MAX_STEPS_PER_RUN) return finishRun('failed', { error: 'step_limit' })
    const node = nodes.get(cursor() ?? '')
    const spec = node ? nodeSpec(node.type) : null
    if (!node || !spec || !executorOf(node.type)) return finishRun('failed', { error: node ? `unknown_node:${node.type}` : 'node_missing' })
    lg.seq = run.steps
    lg.nodeId = node.id
    const now = new Date()

    // The engine runs Do at once and Merge itself.
    // A join with fixed exits closes a fork; one whose exits come from its config opens it.
    if (isJoinNode(node.type)) return typeof spec.ports === 'function' ? fork(env, frame, node) : arrive(env, frame, node)

    if (node.disabled && !spec.trigger) {
      const ports = nodePorts(node)
      const port = ports.find(p => !ERROR_PORTS.has(p) && p !== 'timeout') ?? ports[0] ?? null
      await recordStep(run, node, 'skipped', port, null, { disabled: true }, null, now, 1, row?.id ?? null)
      A({ kind: 'node', message: `${labelOf(node)} is turned off: skipped`, data: { port } })
      run.steps++
      const edge = port ? follow(run, graph, node, port, lg, nodes) : null
      if (!edge) return endHere('done')
      if (!(await moveTo(edge.to))) return cancelled
      await lg.flush()
      continue
    }

    // Only a contact run has a contact; a node that reads one fails a run without it before it runs.
    const contact = run.subject_type === 'contact' ? await freshContact(run.subject_id) : NO_CONTACT
    const ctrl = new AbortController()
    const ctx = contact ? await nodeContext(run, l, node, contact, now, ctrl.signal) : null
    if (!contact || !ctx || (contact === NO_CONTACT && specNeedsContact(spec) && !String(ctx.config.to ?? '').trim())) {
      A({ level: 'error', kind: 'node', message: `${labelOf(node)} needs a contact and this run has none` })
      return finishRun('failed', { error: 'no_contact' })
    }
    const attempts = (priv(run)._attempts ??= {})
    const attempt = attempts[node.id] ?? 1
    const pinned = run.is_test && node.pinned && nodePorts(node).includes(node.pinned.port) ? node.pinned : null
    const bid = row?.id ?? null
    A({ kind: 'node', message: `${labelOf(node)} started${attempt > 1 ? ` (attempt ${attempt})` : ''}`, data: { type: node.type, attempt, input: ctx.config } })
    let result: NodeResult
    if (pinned) {
      result = { kind: 'next', port: pinned.port, output: pinned.output }
      A({ kind: 'node', message: `Pinned output used (test run): the node did not run`, data: { port: pinned.port, pinnedFrom: pinned.runId ?? null } })
    } else {
      const beat = heartbeat(run, ctrl, lg)
      try {
        const timeoutS = node.settings?.timeoutSeconds
        result = timeoutS && timeoutS > 0 ? await withTimeout(execute(ctx, spec), timeoutS * 1000, () => ctrl.abort(new Error('node_timeout'))) : await execute(ctx, spec)
      } catch (e) {
        lg.error(`${labelOf(node)} threw`, e)
        result = nodePorts(node).includes('error') ? { kind: 'next', port: 'error', output: { ok: false, error: errText(e) } } : { kind: 'fail', error: errText(e) }
      } finally {
        clearInterval(beat)
      }
    }
    // An executor that answers nothing usable fails the run instead of retrying it for ever.
    if (!result || !['next', 'wait', 'delay', 'end', 'fail'].includes((result as NodeResult).kind)) result = { kind: 'fail', error: 'invalid_result' }
    // A step set to "use error output" takes its error exit for a failure it answers, as for one it throws.
    if (result.kind === 'fail' && node.settings?.onError === 'errorOutput' && nodePorts(node).includes('error')) result = { kind: 'next', port: 'error', output: { ok: false, error: result.error } }
    const took = Date.now() - now.getTime()

    // Held back by the dialler for longer than the node allows: its error path, not another delay. A takeover waits for hand-back.
    if (result.kind === 'delay' && result.blocked && !pinned && result.reason !== 'taken_over') {
      const prior = run.context.nodes[node.id] as { blocked?: string; blockedSince?: string } | undefined
      const since = prior?.blocked && prior.blockedSince ? Date.parse(prior.blockedSince) : now.getTime()
      const limitMin = node.settings?.maxBlockedMinutes ?? DEFAULT_MAX_BLOCKED_MINUTES
      if (now.getTime() - since > limitMin * 60_000) {
        const error = `blocked_too_long:${result.reason ?? 'blocked'}`
        const ports = nodePorts(node)
        const gaveUp = executorOf(node.type)?.gaveUp
        result = gaveUp ? await gaveUp(ctx, error) : ports.includes('failed') ? { kind: 'next', port: 'failed', output: { error } } : ports.includes('error') ? { kind: 'next', port: 'error', output: { ok: false, error } } : { kind: 'fail', error }
      }
    }

    const failedWith = result.kind === 'fail' ? result.error : result.kind === 'next' && ERROR_PORTS.has(result.port) ? String(result.output?.error ?? result.port) : null
    const retry = node.settings?.retry
    if (failedWith !== null && !pinned && retry && retry.maxAttempts >= 2 && attempt < retry.maxAttempts && retryable(failedWith)) {
      await recordStep(run, node, 'error', result.kind === 'next' ? result.port : null, ctx.config, result.kind === 'next' ? result.output : null, failedWith, now, attempt, bid)
      const delayS = Math.min(Math.max(1, retry.delaySeconds) * (retry.backoff === 'exponential' ? 2 ** (attempt - 1) : 1), MAX_RETRY_DELAY_S)
      const until = new Date(Date.now() + delayS * 1000).toISOString()
      attempts[node.id] = attempt + 1
      A({ level: 'warn', kind: 'retry', message: `Attempt ${attempt} of ${retry.maxAttempts} failed (${failedWith}); trying again at ${until}`, data: { attempt, maxAttempts: retry.maxAttempts, error: failedWith, until }, durationMs: took })
      run.steps++
      return park(null, until)
    }
    delete attempts[node.id]

    // Per-node onError, after the retries: 'stop' fails the run, 'continue' takes the first regular exit with the error in the output.
    let continued: string | null = null
    if (failedWith !== null && !pinned) {
      const onError = node.settings?.onError
      if (onError === 'stop' && result.kind === 'next') result = { kind: 'fail', error: failedWith }
      else if (onError === 'continue') {
        const port = nodePorts(node).find(p => !ERROR_PORTS.has(p) && p !== 'timeout')
        const prior = result.kind === 'next' ? result.output : undefined
        if (port) {
          result = { kind: 'next', port, output: { ...(prior ?? {}), ok: false, error: failedWith } }
          continued = failedWith
        } else result = { kind: 'fail', error: failedWith }
      }
    }

    switch (result.kind) {
      case 'next': {
        const isError = ERROR_PORTS.has(result.port)
        const error = isError ? String(result.output?.error ?? result.port) : continued
        await recordStep(run, node, isError || continued !== null ? 'error' : 'ok', result.port, ctx.config, result.output, error, now, attempt, bid)
        A({ level: isError ? 'warn' : 'info', kind: 'node', message: `${labelOf(node)} → ${result.port}${error ? ` (${error})` : ''}`, data: { port: result.port, output: result.output ?? null }, durationMs: took })
        apply(node, result.output, result.vars)
        if (result.input) fillInput(run, result.input)
        run.steps++
        if (await failIfContextTooLarge(run)) return { out: { status: 'failed' } }
        const edge = follow(run, graph, node, result.port, lg, nodes)
        if (!edge) {
          // An error exit that leads nowhere fails the run with the node's error; any other exit ends it.
          if (isError) return finishRun('failed', { error })
          return endHere('done')
        }
        if (!(await moveTo(edge.to))) return cancelled
        break
      }
      case 'wait': {
        await recordStep(run, node, 'waiting', null, ctx.config, result.output ?? result.wait, null, now, attempt, bid)
        const events = [result.wait.event, ...(result.wait.events ?? [])].filter((e, i, a) => a.indexOf(e) === i)
        A({ kind: 'wait', message: `Waiting for ${events.join(' or ')}${result.wait.timeoutAt ? ` until ${result.wait.timeoutAt}` : ''}`, data: { wait: result.wait, output: result.output ?? null }, durationMs: took })
        if (result.output) apply(node, result.output)
        run.steps++
        if (await failIfContextTooLarge(run)) return { out: { status: 'failed' } }
        return park({ ...result.wait, nodeId: node.id, since: startedAt.toISOString() } as WaitSpec, result.wait.timeoutAt)
      }
      case 'delay': {
        if (result.blocked) {
          // One step per reason, not one per retry.
          const prior = run.context.nodes[node.id] as { blocked?: string; blockedSince?: string; blockedN?: number } | undefined
          if (prior?.blocked !== result.reason) {
            const held = { reason: result.reason, until: result.until, ...(result.heldBy ? { heldBy: result.heldBy } : {}) }
            await recordStep(run, node, 'blocked', null, ctx.config, held, null, now, attempt, bid)
            A({ level: 'warn', kind: 'wait', message: heldMessage(result.reason, result.until, result.heldBy), data: held })
          }
          // blockedN keys the next try's job; blockedSince is when the node first got stuck, across reasons.
          run.context.nodes[node.id] = { blocked: result.reason, blockedSince: prior?.blocked && prior.blockedSince ? prior.blockedSince : now.toISOString(), blockedN: (prior?.blockedN ?? 0) + 1 }
          return park(null, result.until)
        }
        const until = Date.parse(result.until)
        await recordStep(run, node, 'ok', 'out', ctx.config, { until: result.until }, null, now, attempt, bid)
        A({ kind: 'wait', message: `Paused until ${result.until}`, data: { until: result.until }, durationMs: took })
        run.steps++
        run.context.nodes[node.id] = { until: result.until }
        const edge = follow(run, graph, node, 'out', lg, nodes)
        if (!edge) return endHere('done')
        setCursor(edge.to)
        if (!(until > now.getTime())) {
          if (!(await persist())) return cancelled
          break
        }
        return park(null, result.until)
      }
      case 'end': {
        await recordStep(run, node, 'ok', null, ctx.config, { outcome: result.outcome, ...(result.output ?? {}) }, null, now, attempt, bid)
        A({ kind: 'node', message: `${labelOf(node)} ended the run: ${result.outcome}`, data: { outcome: result.outcome, output: result.output ?? null }, durationMs: took })
        run.steps++
        storeResult(run, result.result)
        return endHere(result.outcome)
      }
      case 'fail': {
        await recordStep(run, node, 'error', null, ctx.config, null, result.error, now, attempt, bid)
        A({ level: 'error', kind: 'node', message: `${labelOf(node)} failed: ${result.error}`, data: { error: result.error }, durationMs: took })
        run.steps++
        return finishRun('failed', { error: result.error })
      }
    }
    await lg.flush()
  }
}

// ---- parallel branches ----

/** A branch reached an End or a dead end: it stops alone; its fork settles when all of its branches have. */
async function branchEnds(env: Env, row: BranchRow, outcome: string): Promise<FrameEnd> {
  row.status = 'ended'
  row.wait = null
  row.wake_at = null
  row.node_id = null
  row.output = { outcome }
  row.finished_at = new Date().toISOString()
  if (!(await save(env.run, true, q => writeBranch(q, row)))) return cancelled
  env.lg.add(tag(row, { kind: 'branch', message: `Branch "${row.exit}" ended: ${outcome}`, data: { outcome } }))
  return 'ended'
}

/** Do at once: one branch per connected exit; the frame that reached it waits at the merge that closes it. */
async function fork(env: Env, frame: Frame, node: WorkflowNode): Promise<FrameEnd> {
  const { run, graph, nodes, lg } = env
  const row = frame.row
  const exits = nodePorts(node).filter(p => edgeFrom(graph, node.id, p))
  const fail = async (error: string): Promise<FrameEnd> => {
    if (row) run.current_node_id = node.id
    await finish(run, 'failed', { error })
    return { out: { status: 'failed' } }
  }
  if (exits.length < 1) return fail('parallel_no_exits')
  const mergeId = closingMerge(graph, node.id)
  const merge = mergeId ? nodes.get(mergeId) : undefined
  const timeoutMs = merge ? mergeOptions(withDefaults(merge.type, merge.config)).timeoutMs : 0
  const now = new Date()
  await recordStep(run, node, 'ok', null, null, { branches: exits }, null, now, 1, row?.id ?? null)
  lg.add(tag(row, { kind: 'branch', message: `${labelOf(node)} started ${exits.length} branches: ${exits.join(', ')}`, data: { exits } }))
  applyOutput(run, node, { branches: exits })
  if (row) row.output = run.context.nodes[node.id] as Record<string, unknown>
  run.steps++
  if (await failIfContextTooLarge(run)) return { out: { status: 'failed' } }
  const children: BranchRow[] = exits.map((exit, i) => ({
    id: randomUUID(),
    run_id: run.id,
    parent_branch_id: row?.id ?? null,
    fork_node_id: node.id,
    fork_seq: run.steps,
    exit,
    node_id: edgeFrom(graph, node.id, exit)!.to,
    status: 'running',
    wait: null,
    wake_at: null,
    output: {},
    deadline_at: timeoutMs ? new Date(now.getTime() + timeoutMs).toISOString() : null,
    created_at: new Date(now.getTime() + i).toISOString(),
    finished_at: null,
  }))
  // The frame that forked waits at the merge (or, with none, at the fork itself) until its branches are done.
  if (row) {
    row.status = 'joining'
    row.node_id = mergeId ?? node.id
    row.wait = null
    row.wake_at = null
  } else {
    run.current_node_id = mergeId ?? node.id
    priv(run)._branched = true
  }
  env.live = [...(env.live ?? []), ...children]
  const ok = await save(run, true, async q => {
    await insertBranches(q, children)
    if (row) await writeBranch(q, row)
  })
  return ok ? 'forked' : cancelled
}

/** A branch reached its merge: it is recorded as arrived, and the merge may let the run on. */
async function arrive(env: Env, frame: Frame, node: WorkflowNode): Promise<FrameEnd> {
  const { run, lg } = env
  const row = frame.row
  if (!row) {
    lg.add({ level: 'error', kind: 'node', message: `${labelOf(node)} was reached outside a "Do at once" step` })
    await finish(run, 'failed', { error: 'merge_without_parallel' })
    return { out: { status: 'failed' } }
  }
  row.status = 'arrived'
  row.node_id = node.id
  lg.add(tag(row, { kind: 'branch', message: `Branch "${row.exit}" reached ${labelOf(node)}`, data: { exit: row.exit } }))
  if (!(await save(run, true, q => writeBranch(q, row)))) return cancelled
  const j = await settle(env, new Date())
  return j ? { out: j } : 'arrived'
}

const mergeOf = (env: Env, forkNodeId: string): WorkflowNode | null => {
  const id = closingMerge(env.graph, forkNodeId)
  return (id && env.nodes.get(id)) || null
}

/**
 * Joins every fork whose merge is satisfied (or timed out, or, with no merge, whose branches have all ended). A branch that ended on
 * its own, such as at a step for somebody who opted out, never arrives: once no other is open, the merge goes on with those that did.
 * A status when the run is over.
 */
async function settle(env: Env, now: Date): Promise<{ status: WorkflowRunStatus } | null> {
  for (let guard = 0; guard < 50; guard++) {
    let hit: { group: BranchRow[]; kind: 'merge' | 'timeout' | 'nomerge'; merge: WorkflowNode | null } | null = null
    for (const group of groupsOf(env.live ?? [])) {
      const merge = mergeOf(env, group[0].fork_node_id)
      if (!merge) {
        if (group.every(b => b.status === 'ended')) hit = { group, kind: 'nomerge', merge: null }
      } else {
        const o = mergeOptions(withDefaults(merge.type, merge.config))
        const dl = group[0].deadline_at
        if (mergeSatisfied(group, o)) hit = { group, kind: 'merge', merge }
        else if (group.every(b => b.status === 'arrived' || b.status === 'ended')) hit = group.some(b => b.status === 'arrived') ? { group, kind: 'merge', merge } : { group, kind: 'nomerge', merge: null }
        else if (o.timeoutMs > 0 && dl && Date.parse(dl) <= now.getTime()) hit = { group, kind: 'timeout', merge }
      }
      if (hit) break
    }
    if (!hit) return null
    const r = await joinGroup(env, hit.group, hit.kind, hit.merge, now)
    if (r) return r
  }
  return null
}

async function joinGroup(env: Env, group: BranchRow[], kind: 'merge' | 'timeout' | 'nomerge', merge: WorkflowNode | null, now: Date): Promise<{ status: WorkflowRunStatus } | null> {
  const { run, graph, nodes, lg } = env
  const live = env.live ?? []
  const parent = group[0].parent_branch_id ? live.find(b => b.id === group[0].parent_branch_id) ?? null : null
  const stamp = now.toISOString()
  const write = (rows: BranchRow[]) => async (q: Q) => {
    for (const b of rows) await writeBranch(q, b)
  }

  if (kind === 'nomerge' || !merge) {
    // No merge: the fork is over when the last branch ended; the run (or the branch that forked) ends with the last outcome.
    const last = [...group].sort((a, b) => Date.parse(b.finished_at ?? stamp) - Date.parse(a.finished_at ?? stamp))[0]
    const outcome = String((last?.output as { outcome?: string } | null)?.outcome ?? 'done')
    for (const b of group) b.status = 'done'
    env.live = live.filter(b => !group.includes(b))
    const touched = [...group]
    if (parent) {
      parent.status = 'ended'
      parent.node_id = null
      parent.output = { outcome }
      parent.finished_at = stamp
      touched.push(parent)
    }
    if (!(await save(run, true, write(touched)))) return { status: 'cancelled' }
    if (parent) return null
    await finish(run, 'completed', { outcome })
    return { status: 'completed' }
  }

  const o = mergeOptions(withDefaults(merge.type, merge.config))
  const arrived = group.filter(b => b.status === 'arrived')
  const lost = group.filter(b => b.status !== 'arrived')
  // The others are cancelled, their own branches with them, and any wait they hold is closed.
  const doomed = [...lost, ...descendantsOf(live, lost)]
  for (const b of doomed) Object.assign(b, { status: 'cancelled', wait: null, wake_at: null, finished_at: stamp })
  for (const b of arrived) Object.assign(b, { status: 'done', finished_at: stamp })
  env.live = live.filter(b => !doomed.includes(b) && !arrived.includes(b))
  const port = kind === 'timeout' ? 'timeout' : 'out'
  const output = { ...(kind === 'timeout' ? { timedOut: true } : {}), branches: Object.fromEntries(arrived.map(b => [b.exit, b.output ?? {}])) }
  lg.seq = run.steps
  lg.nodeId = merge.id
  await recordStep(run, merge, 'ok', port, { mode: o.mode, branches: group.map(b => b.exit) }, output, null, now, 1, parent?.id ?? null)
  lg.add(tag(parent, { kind: 'node', message: `${labelOf(merge)} → ${port}: ${arrived.length} of ${group.length} branches arrived${lost.length ? `; cancelled ${lost.map(b => b.exit).join(', ')}` : ''}`, data: { port, mode: o.mode, arrived: arrived.map(b => b.exit), cancelled: lost.map(b => b.exit) } }))
  applyOutput(run, merge, output)
  if (parent) parent.output = run.context.nodes[merge.id] as Record<string, unknown>
  run.steps++
  if (await failIfContextTooLarge(run)) return { status: 'failed' }
  const edge = follow(run, graph, merge, port, lg, nodes)
  const touched = [...doomed, ...arrived]
  if (parent) {
    touched.push(parent)
    if (edge) Object.assign(parent, { node_id: edge.to, status: 'running' })
    else Object.assign(parent, { node_id: null, status: 'ended', output: { outcome: 'done' }, finished_at: stamp })
  } else {
    if (edge) run.current_node_id = edge.to
    if (!env.live.length) delete priv(run)._branched
  }
  if (!(await save(run, true, write(touched)))) return { status: 'cancelled' }
  if (!parent && !edge) {
    await finish(run, 'completed', { outcome: 'done' })
    return { status: 'completed' }
  }
  return null
}

/** Branches whose wait or pause has run out: a timed-out wait takes its node's timeout exit, a pause or retry just runs again. */
async function wakeDue(env: Env, now: Date): Promise<{ status: WorkflowRunStatus } | null> {
  const { run, lg } = env
  for (const row of [...(env.live ?? [])]) {
    if (row.status !== 'waiting' || !row.wake_at || Date.parse(row.wake_at) > now.getTime() || env.skipWake.has(row.id)) continue
    if (!row.wait) {
      row.status = 'running'
      row.wake_at = null
      if (!(await save(run, true, q => writeBranch(q, row)))) return { status: 'cancelled' }
      continue
    }
    const res = await resumeFor({ ...run, wait: row.wait } as WorkflowRunRow, 'timeout').catch(() => null)
    if (!res || isKeepWaiting(res)) {
      env.skipWake.add(row.id)
      continue
    }
    lg.add(tag(row, { level: 'warn', kind: 'wait', message: `Timed out waiting for ${row.wait.event}`, data: isReWait(res) ? { rewait: true } : { port: res.port }, nodeId: row.wait.nodeId }))
    const r = await resumeFrame(env, { row }, res)
    if (r) return r
  }
  return null
}

/** One advance of a run that has forked: due branches wake, finished forks join, and runnable branches step in turn. */
async function schedule(env: Env): Promise<{ status: WorkflowRunStatus } | null> {
  const { run, lg } = env
  env.live ??= await loadLiveBranches(run.id)
  run.status = 'running'
  for (let guard = 0; guard < 500; guard++) {
    const now = new Date()
    const woke = await wakeDue(env, now)
    if (woke) return woke
    const settled = await settle(env, now)
    if (settled) return settled
    const live = env.live ?? []
    // The run's own cursor steps once none of its branches is open; otherwise the first running branch does.
    const frame: Frame | null = !live.some(b => b.parent_branch_id === null) ? ROOT : (live.find(b => b.status === 'running') ? { row: live.find(b => b.status === 'running')! } : null)
    if (!frame) break
    if (env.budget.left <= 0) return pause(env)
    const end = await runFrame(env, frame)
    if (typeof end === 'object') return end.out
    if (end === 'budget') return pause(env)
  }
  const live = env.live ?? []
  if (!live.some(b => b.status === 'waiting')) {
    lg.add({ level: 'error', kind: 'run', message: 'No branch can move: the run is failed', nodeId: null })
    await finish(run, 'failed', { error: 'branches_stuck' })
    return { status: 'failed' }
  }
  run.status = 'waiting'
  run.wait = null
  run.wake_at = earliestWake(live)
  return { status: (await save(run, false)) ? 'waiting' : 'cancelled' }
}
