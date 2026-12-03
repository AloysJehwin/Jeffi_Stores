import { outreachPool } from '../../db'
import { edgeFrom } from '../graph'
import { installHttpCapture } from '../http-capture'
import { nodePorts, nodeSpec } from '../node-manifest'
import { specNeedsContact } from '../node-manifest/types'
import { NODE_EXECUTORS } from '../nodes'
import type { ResumeResult } from '../nodes/types'
import { RunLogger, withRunLog } from '../run-log'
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
import { execute, retryable, withTimeout } from './execute'
import { advanceFailed } from './failure'
import { claim, finish, freshContact, HEARTBEAT_MS, load, log, MAX_CONTEXT_BYTES, MAX_OUTPUT_BYTES, NO_CONTACT, nodeContext, recordStep, renewLease, save } from './state'

const MAX_RETRY_DELAY_S = 86_400
const ERROR_PORTS = new Set(['error', 'failed'])
const errText = (e: unknown) => ((e as Error)?.message || 'error').slice(0, 300)

const labelOf = (node: WorkflowNode) => node.label || nodeSpec(node.type)?.label || node.type

// Engine-private keys on the run's context (not visible to templates).
type Private = { _attempts?: Record<string, number>; _held?: string | null }
const priv = (run: WorkflowRunRow) => run.context as unknown as Private

// ---- advancing ----

/** Records a node's output on the run; a reply also becomes {{nodes.last_reply.*}}. */
function applyOutput(run: WorkflowRunRow, node: WorkflowNode, output: Record<string, unknown> | undefined, vars?: Record<string, unknown>, config?: Record<string, unknown>): void {
  const full = output ?? {}
  // Above the cap the context keeps a stub; the whole output stays on the step row (run.steps is that step's seq here).
  const text = JSON.stringify(full)
  const out = text.length <= MAX_OUTPUT_BYTES ? full : { truncated: true, preview: text.slice(0, 2000), stepSeq: run.steps }
  run.context.nodes[node.id] = out
  if (vars) run.context.vars = { ...run.context.vars, ...vars }
  if (node.type === 'wait.reply' || (node.type === 'wait.event' && (config?.event ?? node.config?.event) === 'whatsapp.reply') || (node.type === 'wait.any' && full.event === 'whatsapp.reply')) run.context.nodes.last_reply = out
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
 * `resume` is the exit a waiting node's event (or timeout) chose. Null when the run is not open or another caller holds
 * its lease.
 */
export async function advanceRun(runId: string, resume?: ResumeResult, waitNodeId?: string | null): Promise<{ status: WorkflowRunStatus } | null> {
  const now = new Date()
  let run: WorkflowRunRow | null = null
  let logger: RunLogger | null = null
  try {
    run = await claim(runId, now, resume ? waitNodeId ?? null : null)
    if (!run) return null
    installHttpCapture()
    const claimed = run
    const lg = (logger = new RunLogger(claimed.id, claimed.workflow_id))
    return await withRunLog(lg, () => drive(claimed, lg, resume, now))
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
function follow(graph: WorkflowGraph, node: WorkflowNode, port: string, lg: RunLogger, nodes: Map<string, WorkflowNode>) {
  const edge = edgeFrom(graph, node.id, port)
  const to = edge ? nodes.get(edge.to) : undefined
  lg.add({ kind: 'branch', message: edge ? `"${port}" → ${to ? labelOf(to) : edge.to}` : `"${port}" has no connection`, data: { port, to: edge?.to ?? null } })
  return edge
}

async function drive(run: WorkflowRunRow, lg: RunLogger, resume: ResumeResult | undefined, startedAt: Date): Promise<{ status: WorkflowRunStatus }> {
  const l = await load(run)
  if (!l) {
    await finish(run, 'failed', { error: 'workflow_missing' })
    return { status: 'failed' }
  }
  const { graph, nodes } = l

  if (resume) {
    const waiting = nodes.get(run.wait?.nodeId ?? run.current_node_id ?? '')
    if (!waiting) {
      await finish(run, 'failed', { error: 'node_missing' })
      return { status: 'failed' }
    }
    lg.seq = run.steps
    lg.nodeId = waiting.id
    const t0 = new Date()
    const isError = ERROR_PORTS.has(resume.port)
    const resumeError = isError ? String((resume.output as Record<string, unknown> | undefined)?.error ?? resume.port) : null
    await recordStep(run, waiting, isError ? 'error' : 'ok', resume.port, null, resume.output ?? null, resumeError, t0)
    lg.add({ level: isError ? 'warn' : 'info', kind: 'node', message: `${labelOf(waiting)} resumed → ${resume.port}`, data: { port: resume.port, output: resume.output ?? null } })
    applyOutput(run, waiting, resume.output)
    run.steps++
    if (await failIfContextTooLarge(run)) return { status: 'failed' }
    run.wait = null
    run.wake_at = null
    run.status = 'running'
    const edge = follow(graph, waiting, resume.port, lg, nodes)
    if (!edge) {
      if (isError) await finish(run, 'failed', { error: resumeError })
      else await finish(run, 'completed', { outcome: 'done' })
      return { status: isError ? 'failed' : 'completed' }
    }
    run.current_node_id = edge.to
    if (!(await save(run, true))) return { status: 'cancelled' }
    await lg.flush()
  } else if (run.wait) {
    // Parked on an event; only that event (or its timeout, via the cron) moves it.
    await outreachPool().query(`UPDATE workflow_runs SET lease_until = NULL WHERE id = $1 AND lease_token = $2::uuid`, [run.id, run.lease_token ?? null])
    return { status: 'waiting' }
  } else {
    run.status = 'running'
    run.wake_at = null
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

  for (let i = 0; i < MAX_STEPS_PER_ADVANCE; i++) {
    if (run.steps >= MAX_STEPS_PER_RUN) {
      await finish(run, 'failed', { error: 'step_limit' })
      return { status: 'failed' }
    }
    const node = nodes.get(run.current_node_id ?? '')
    const spec = node ? nodeSpec(node.type) : null
    if (!node || !spec || !NODE_EXECUTORS[node.type]) {
      await finish(run, 'failed', { error: node ? `unknown_node:${node.type}` : 'node_missing' })
      return { status: 'failed' }
    }
    lg.seq = run.steps
    lg.nodeId = node.id
    const now = new Date()

    if (node.disabled && !spec.trigger) {
      const ports = nodePorts(node)
      const port = ports.find(p => !ERROR_PORTS.has(p) && p !== 'timeout') ?? ports[0] ?? null
      await recordStep(run, node, 'skipped', port, null, { disabled: true }, null, now)
      lg.add({ kind: 'node', message: `${labelOf(node)} is turned off: skipped`, data: { port } })
      run.steps++
      const edge = port ? follow(graph, node, port, lg, nodes) : null
      if (!edge) {
        await finish(run, 'completed', { outcome: 'done' })
        return { status: 'completed' }
      }
      run.current_node_id = edge.to
      if (!(await save(run, true))) return { status: 'cancelled' }
      await lg.flush()
      continue
    }

    // Only a contact run has a contact; a node that reads one fails a run without it before it runs.
    const contact = run.subject_type === 'contact' ? await freshContact(run.subject_id) : NO_CONTACT
    if (!contact || (contact === NO_CONTACT && specNeedsContact(spec))) {
      lg.add({ level: 'error', kind: 'node', message: `${labelOf(node)} needs a contact and this run has none` })
      await finish(run, 'failed', { error: 'no_contact' })
      return { status: 'failed' }
    }
    const ctrl = new AbortController()
    const ctx = await nodeContext(run, l, node, contact, now, ctrl.signal)
    const attempts = (priv(run)._attempts ??= {})
    const attempt = attempts[node.id] ?? 1
    const pinned = run.is_test && node.pinned && nodePorts(node).includes(node.pinned.port) ? node.pinned : null
    lg.add({ kind: 'node', message: `${labelOf(node)} started${attempt > 1 ? ` (attempt ${attempt})` : ''}`, data: { type: node.type, attempt, input: ctx.config } })
    let result: NodeResult
    if (pinned) {
      result = { kind: 'next', port: pinned.port, output: pinned.output }
      lg.add({ kind: 'node', message: `Pinned output used (test run): the node did not run`, data: { port: pinned.port, pinnedFrom: pinned.runId ?? null } })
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
    const took = Date.now() - now.getTime()

    const failedWith = result.kind === 'fail' ? result.error : result.kind === 'next' && ERROR_PORTS.has(result.port) ? String(result.output?.error ?? result.port) : null
    const retry = node.settings?.retry
    if (failedWith !== null && !pinned && retry && retry.maxAttempts >= 2 && attempt < retry.maxAttempts && retryable(failedWith)) {
      await recordStep(run, node, 'error', result.kind === 'next' ? result.port : null, ctx.config, result.kind === 'next' ? result.output : null, failedWith, now, attempt)
      const delayS = Math.min(Math.max(1, retry.delaySeconds) * (retry.backoff === 'exponential' ? 2 ** (attempt - 1) : 1), MAX_RETRY_DELAY_S)
      const until = new Date(Date.now() + delayS * 1000).toISOString()
      attempts[node.id] = attempt + 1
      lg.add({ level: 'warn', kind: 'retry', message: `Attempt ${attempt} of ${retry.maxAttempts} failed (${failedWith}); trying again at ${until}`, data: { attempt, maxAttempts: retry.maxAttempts, error: failedWith, until }, durationMs: took })
      run.steps++
      run.status = 'waiting'
      run.wait = null
      run.wake_at = until
      return { status: (await save(run, false)) ? 'waiting' : 'cancelled' }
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
        await recordStep(run, node, isError || continued !== null ? 'error' : 'ok', result.port, ctx.config, result.output, error, now, attempt)
        lg.add({ level: isError ? 'warn' : 'info', kind: 'node', message: `${labelOf(node)} → ${result.port}${error ? ` (${error})` : ''}`, data: { port: result.port, output: result.output ?? null }, durationMs: took })
        applyOutput(run, node, result.output, result.vars, ctx.config)
        run.steps++
        if (await failIfContextTooLarge(run)) return { status: 'failed' }
        const edge = follow(graph, node, result.port, lg, nodes)
        if (!edge) {
          // An error exit that leads nowhere fails the run with the node's error; any other exit ends it.
          if (isError) await finish(run, 'failed', { error })
          else await finish(run, 'completed', { outcome: 'done' })
          return { status: isError ? 'failed' : 'completed' }
        }
        run.current_node_id = edge.to
        if (!(await save(run, true))) return { status: 'cancelled' }
        break
      }
      case 'wait': {
        await recordStep(run, node, 'waiting', null, ctx.config, result.output ?? result.wait, null, now, attempt)
        const events = [result.wait.event, ...(result.wait.events ?? [])].filter((e, i, a) => a.indexOf(e) === i)
        lg.add({ kind: 'wait', message: `Waiting for ${events.join(' or ')}${result.wait.timeoutAt ? ` until ${result.wait.timeoutAt}` : ''}`, data: { wait: result.wait, output: result.output ?? null }, durationMs: took })
        if (result.output) applyOutput(run, node, result.output, undefined, ctx.config)
        run.steps++
        if (await failIfContextTooLarge(run)) return { status: 'failed' }
        run.status = 'waiting'
        run.wait = { ...result.wait, nodeId: node.id, since: startedAt.toISOString() } as WaitSpec
        run.wake_at = result.wait.timeoutAt
        return { status: (await save(run, false)) ? 'waiting' : 'cancelled' }
      }
      case 'delay': {
        if (result.blocked) {
          // One step per reason, not one per retry.
          const prior = run.context.nodes[node.id] as { blocked?: string } | undefined
          if (prior?.blocked !== result.reason) {
            await recordStep(run, node, 'blocked', null, ctx.config, { reason: result.reason, until: result.until }, null, now, attempt)
            lg.add({ level: 'warn', kind: 'wait', message: `Held (${result.reason}) until ${result.until}`, data: { reason: result.reason, until: result.until } })
          }
          run.context.nodes[node.id] = { blocked: result.reason }
          run.status = 'waiting'
          run.wait = null
          run.wake_at = result.until
          return { status: (await save(run, false)) ? 'waiting' : 'cancelled' }
        }
        const until = Date.parse(result.until)
        await recordStep(run, node, 'ok', 'out', ctx.config, { until: result.until }, null, now, attempt)
        lg.add({ kind: 'wait', message: `Paused until ${result.until}`, data: { until: result.until }, durationMs: took })
        run.steps++
        run.context.nodes[node.id] = { until: result.until }
        const edge = follow(graph, node, 'out', lg, nodes)
        if (!edge) {
          await finish(run, 'completed', { outcome: 'done' })
          return { status: 'completed' }
        }
        run.current_node_id = edge.to
        if (!(until > now.getTime())) {
          if (!(await save(run, true))) return { status: 'cancelled' }
          break
        }
        run.status = 'waiting'
        run.wait = null
        run.wake_at = result.until
        return { status: (await save(run, false)) ? 'waiting' : 'cancelled' }
      }
      case 'end': {
        await recordStep(run, node, 'ok', null, ctx.config, { outcome: result.outcome, ...(result.output ?? {}) }, null, now, attempt)
        lg.add({ kind: 'node', message: `${labelOf(node)} ended the run: ${result.outcome}`, data: { outcome: result.outcome, output: result.output ?? null }, durationMs: took })
        run.steps++
        await finish(run, 'completed', { outcome: result.outcome })
        return { status: 'completed' }
      }
      case 'fail': {
        await recordStep(run, node, 'error', null, ctx.config, null, result.error, now, attempt)
        lg.add({ level: 'error', kind: 'node', message: `${labelOf(node)} failed: ${result.error}`, data: { error: result.error }, durationMs: took })
        run.steps++
        await finish(run, 'failed', { error: result.error })
        return { status: 'failed' }
      }
    }
    await lg.flush()
  }
  // Out of steps for this turn: stays running; the cron carries on.
  run.status = 'running'
  lg.add({ kind: 'run', message: `Paused after ${MAX_STEPS_PER_ADVANCE} steps in one turn; the cron carries on`, nodeId: null })
  return { status: (await save(run, false)) ? 'running' : 'cancelled' }
}
