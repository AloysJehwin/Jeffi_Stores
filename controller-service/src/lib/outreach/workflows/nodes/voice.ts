import { cancelJob, completeJob, createJob, failJob, setJobStatus } from '../../agent/jobs'
import * as runs from '../../agent/runs'
import { dialJobCall } from '../../agent/runtime'
import { getAgent, loadJobSkill } from '../../agent/skill/store'
import { outreachPool } from '../../db'
import { normalizeTurns } from '../../turns'
import { maskCallText } from '../call-log'
import { at, actorOf, agentInputs, callContext, errText, minutesOf } from './shared'
import type { NodeContext, NodeExecutor } from './types'

const jobSource = (ctx: NodeContext) => (ctx.run.source === 'test' ? ('test' as const) : ('api' as const))
// One job per execution of the node, so a retry after a block never meets the job a failed attempt left behind.
const jobRef = (ctx: NodeContext) => `workflow:${ctx.run.id}:${ctx.node.id}:${ctx.run.steps}`
const actor = (ctx: NodeContext) => ({ id: null, label: actorOf(ctx) })
const jobIdOf = (ctx: NodeContext): string | null => {
  const o = ctx.run.context.nodes[ctx.node.id] as { jobId?: unknown } | undefined
  return typeof o?.jobId === 'string' ? o.jobId : null
}

/**
 * Hands the recipient to an agent: a job for it (the agent's declared inputs filled from the node and the trigger's
 * data, the call context from the node), started by the job runner like any other. The run waits for the job to finish.
 */
export const aiAgent: NodeExecutor = {
  async execute(ctx) {
    try {
      const agent = await getAgent(String(ctx.config.skillId ?? ''))
      if (!agent) return { kind: 'next', port: 'failed', output: { error: 'agent_not_found' } }
      if (!ctx.contact.phone) return { kind: 'next', port: 'failed', output: { error: 'no_recipient' } }
      const created = await createJob({
        skillId: String(ctx.config.skillId),
        phone: ctx.contact.phone,
        contactId: ctx.contact.id,
        context: callContext(ctx),
        inputs: agentInputs(agent.resolved.skill.meta.inputs, ctx),
        source: jobSource(ctx),
        sourceRef: jobRef(ctx),
        actor: actor(ctx),
      })
      if (!created.job) return { kind: 'next', port: 'failed', output: { error: created.errors.join('; ') || 'job_not_created' } }
      return {
        kind: 'wait',
        wait: { event: 'agent.finished', match: { jobId: created.job.id }, timeoutAt: at(ctx.now, minutesOf(ctx.config.timeoutMinutes, 4320)).toISOString() },
        output: { jobId: created.job.id },
      }
    } catch (e) {
      return { kind: 'next', port: 'failed', output: { error: errText(e) } }
    }
  },
  async resume(ctx, event) {
    if (event === 'timeout') {
      const id = jobIdOf(ctx)
      if (id) await cancelJob(id, actorOf(ctx), 'workflow_timeout').catch(() => {})
      return { port: 'failed', output: { error: 'timeout' } }
    }
    const status = String(event.data.status ?? '')
    const output = { jobId: event.data.jobId ?? null, status, outcome: event.data.outcome ?? null }
    return { port: status === 'completed' ? 'done' : status === 'handed_off' ? 'handed_off' : 'failed', output }
  },
}

const callIdOf = (ctx: NodeContext): string | null => {
  const o = ctx.run.context.nodes[ctx.node.id] as { callId?: unknown } | undefined
  return typeof o?.callId === 'string' ? o.callId : null
}

// The engine keeps a step's output only up to 8000 characters, so a long call keeps its latest turns.
const TRANSCRIPT_BUDGET = 5500

/** What later nodes can use from the call (documented in node-manifest.ts). Phone numbers are masked. */
async function callTrace(callId: string | null, data: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!callId) return {}
  let row: Record<string, any> | undefined
  try {
    const r = await outreachPool().query(`SELECT duration_s, transcript, summary, error, recording_key, answered_at FROM outreach_calls WHERE id = $1`, [callId])
    row = r.rows[0]
  } catch {
    return {}
  }
  if (!row) return {}
  const answered = row.answered_at ? new Date(row.answered_at).getTime() : null
  const turns = normalizeTurns(row.transcript).map(t => {
    const at = t.at ? new Date(t.at).getTime() : NaN
    return {
      role: t.role,
      text: maskCallText(t.text).slice(0, 600),
      ...(answered != null && !Number.isNaN(at) ? { offsetS: Math.max(0, Math.round((at - answered) / 1000)) } : {}),
      ...(t.interrupted ? { interrupted: true } : {}),
    }
  })
  let first = turns.length
  for (let used = 0; first > 0; first--) {
    used += JSON.stringify(turns[first - 1]).length + turns[first - 1].text.length + 12
    if (used > TRANSCRIPT_BUDGET) break
  }
  const kept = turns.slice(first)
  return {
    callId,
    duration: row.duration_s ?? null,
    transcript: kept,
    transcriptText: kept.map(t => `${t.role === 'agent' ? 'Agent' : 'Caller'}: ${t.text}`).join('\n'),
    ...(first > 0 ? { transcriptTruncated: true } : {}),
    summary: row.summary ? maskCallText(String(row.summary)).slice(0, 800) : null,
    hangupBy: typeof data.hangupBy === 'string' ? data.hangupBy : null,
    endReason: typeof data.endReason === 'string' ? data.endReason : null,
    error: row.error ? maskCallText(String(row.error)).slice(0, 300) : null,
    hasRecording: !!row.recording_key,
  }
}

/**
 * One call with the chosen agent. The job is made and taken at once (so the job runner leaves it), its run opened, and
 * the call dialled through the runtime's own dialler: window, DND, test numbers, daily cap, concurrency and the live-call
 * check all apply. Then the run waits for the call to end.
 */
export const callPlace: NodeExecutor = {
  async execute(ctx) {
    const skillId = String(ctx.config.skillId ?? '')
    if (!ctx.contact.phone) return { kind: 'next', port: 'failed', output: { error: 'no_recipient' } }
    let agent: Awaited<ReturnType<typeof getAgent>>
    let created: Awaited<ReturnType<typeof createJob>>
    try {
      agent = await getAgent(skillId)
      if (!agent) return { kind: 'next', port: 'failed', output: { error: 'agent_not_found' } }
      created = await createJob({
        skillId,
        phone: ctx.contact.phone,
        contactId: ctx.contact.id,
        context: callContext(ctx),
        inputs: agentInputs(agent.resolved.skill.meta.inputs, ctx),
        source: jobSource(ctx),
        sourceRef: jobRef(ctx),
        dueAt: at(ctx.now, 10),
        actor: actor(ctx),
      })
    } catch (e) {
      return { kind: 'next', port: 'failed', output: { error: errText(e) } }
    }
    const job = created.job
    if (!job) return { kind: 'next', port: 'failed', output: { error: created.errors.join('; ') || 'job_not_created' } }
    const release = async (reason: string) => {
      await outreachPool().query(`UPDATE outreach_agent_runs SET status = 'stopped', updated_at = $2, ended_at = $2 WHERE job_id = $1 AND status = 'active'`, [job.id, ctx.now]).catch(() => {})
      await cancelJob(job.id, actorOf(ctx), reason, ctx.now).catch(() => {})
    }
    try {
      await setJobStatus(job.id, 'active', { attempts: 1, now: ctx.now })
      const skill = await loadJobSkill(job)
      if (!skill) {
        await release('agent_missing')
        return { kind: 'next', port: 'failed', output: { error: 'agent_not_found' } }
      }
      const run = await runs.createRun({ contactId: ctx.contact.id, skillVersionId: skill.versionId, skillRef: skill.ref, jobId: job.id })
      if (run.job_id !== job.id) {
        // The contact is already in another agent run: one at a time.
        await release('contact_in_run')
        return { kind: 'delay', until: at(ctx.now, 15).toISOString(), blocked: true, reason: 'contact_in_agent_run' }
      }
      const r = await dialJobCall(ctx.contact, job, ctx.now, { runId: ctx.run.id, nodeId: ctx.node.id, seq: ctx.run.steps })
      if ('callId' in r) {
        await outreachPool().query(`UPDATE outreach_calls SET workflow_run_id = $2 WHERE id = $1`, [r.callId, ctx.run.id]).catch(() => {})
        return {
          kind: 'wait',
          wait: { event: 'call.ended', match: { callId: r.callId }, timeoutAt: at(ctx.now, minutesOf(ctx.config.timeoutMinutes, 60)).toISOString() },
          output: { callId: r.callId, jobId: job.id },
        }
      }
      await release('dial_' + ('reschedule' in r ? r.reason : r.fail))
      if ('reschedule' in r) return { kind: 'delay', until: r.reschedule.toISOString(), blocked: true, reason: r.reason }
      return { kind: 'next', port: 'failed', output: { error: r.fail } }
    } catch (e) {
      await release('error')
      return { kind: 'next', port: 'failed', output: { error: errText(e) } }
    }
  },
  async resume(ctx, event) {
    const jobId = jobIdOf(ctx)
    if (event === 'timeout') {
      if (jobId) await failJob(jobId, 'timeout', 'workflow_timeout').catch(() => {})
      return { port: 'no_answer', output: { timedOut: true, ...(await callTrace(callIdOf(ctx), {})) } }
    }
    const d = event.data
    const answered = d.answered === true
    if (jobId) {
      if (answered) await completeJob(jobId, 'call_ended', { actor: actorOf(ctx) }).catch(() => {})
      else await failJob(jobId, 'unreachable', 'call_unanswered').catch(() => {})
    }
    const output = { callId: d.callId ?? null, answered, outcome: d.outcome ?? null, status: d.status ?? null, ...(await callTrace(typeof d.callId === 'string' ? d.callId : null, d)) }
    return { port: answered ? 'answered' : d.status === 'failed' ? 'failed' : 'no_answer', output }
  },
}

