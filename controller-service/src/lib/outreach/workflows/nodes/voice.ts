import { cancelJob, completeJob, createJob, failJob, setJobStatus } from '../../agent/jobs'
import * as runs from '../../agent/runs'
import { dialJobCall } from '../../agent/runtime'
import { getAgent, loadJobSkill } from '../../agent/skill/store'
import { outreachPool } from '../../db'
import { at, actorOf, agentInputs, errText, minutesOf } from './shared'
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
 * Hands the contact to an agent: a job for it (the agent's declared inputs filled from the contact, the node and the
 * trigger), started by the job runner like any other. The run waits for the job to finish.
 */
export const aiAgent: NodeExecutor = {
  async execute(ctx) {
    try {
      const agent = await getAgent(String(ctx.config.skillId ?? ''))
      if (!agent) return { kind: 'next', port: 'failed', output: { error: 'agent_not_found' } }
      const created = await createJob({
        skillId: String(ctx.config.skillId),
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

/**
 * One call with the chosen agent. The job is made and taken at once (so the job runner leaves it), its run opened, and
 * the call dialled through the runtime's own dialler: window, DND, test numbers, daily cap, concurrency and the live-call
 * check all apply. Then the run waits for the call to end.
 */
export const callPlace: NodeExecutor = {
  async execute(ctx) {
    const skillId = String(ctx.config.skillId ?? '')
    let agent: Awaited<ReturnType<typeof getAgent>>
    let created: Awaited<ReturnType<typeof createJob>>
    try {
      agent = await getAgent(skillId)
      if (!agent) return { kind: 'next', port: 'failed', output: { error: 'agent_not_found' } }
      created = await createJob({
        skillId,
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
      const r = await dialJobCall(ctx.contact, job, ctx.now)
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
      return { port: 'no_answer', output: { timedOut: true } }
    }
    const d = event.data
    const answered = d.answered === true
    if (jobId) {
      if (answered) await completeJob(jobId, 'call_ended', { actor: actorOf(ctx) }).catch(() => {})
      else await failJob(jobId, 'unreachable', 'call_unanswered').catch(() => {})
    }
    const output = { callId: d.callId ?? null, answered, outcome: d.outcome ?? null, status: d.status ?? null }
    return { port: answered ? 'answered' : d.status === 'failed' ? 'failed' : 'no_answer', output }
  },
}

