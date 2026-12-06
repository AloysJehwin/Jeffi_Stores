import { cancelJob, createJob, setJobStatus } from '../../agent/jobs'
import * as runs from '../../agent/runs'
import { getAgent, loadJobSkill } from '../../agent/skill/store'
import { outreachPool } from '../../db'
import { recordEvent } from '../../events'
import { claimInboundCall, inboundCallOf } from '../../inbound-calls'
import type { OutreachContact } from '../../types'
import { compileCallAgent } from '../attach'
import { callableWorkflow } from '../attach-workflow'
import { renderTemplateAsync } from '../template'
import type { NodeResult } from '../types'
import { at, actorOf, agentInputs, errText, minutesOf } from './shared'
import type { NodeExecutor } from './types'
import { actor, attachedContext, callPlace, jobRef, jobSource } from './voice'

const MAX_CALL_WORKFLOWS = 10
const failed = (error: string): NodeResult => ({ kind: 'next', port: 'failed', output: { error } })
const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '')

const callTrigger: NodeExecutor = {
  async execute(ctx) {
    return { kind: 'next', port: 'out', output: { ...(ctx.run.context.trigger.data ?? {}) } }
  },
}

/**
 * Takes an inbound call for the attached agent: a job and agent run like call.place's, then the call is bound to this
 * step, last, so voice-service finds the agent the moment the route says connect. No dial and no channel gate: the
 * caller rang us. Then the run waits for the call to end and leaves by call.place's exits.
 */
export const callAnswer: NodeExecutor = {
  async execute(ctx) {
    const callId = String(ctx.config.callId ?? '').trim()
    const timeoutAt = at(ctx.now, minutesOf(ctx.config.timeoutMinutes, 60)).toISOString()
    if (ctx.dry ?? !!ctx.run.is_dry) {
      return { kind: 'wait', wait: { event: 'call.ended', match: { callId: `dry:${ctx.run.id}:${ctx.node.id}` }, timeoutAt }, output: { dry: true, ok: true, sent: false, wouldAnswer: { callId: callId || null } } }
    }
    if (!ctx.contact.id || !ctx.contact.phone) return failed('no_recipient')
    let created: Awaited<ReturnType<typeof createJob>>
    try {
      const call = await inboundCallOf(callId)
      if (!call || call.contactId !== ctx.contact.id) return failed('no_inbound_call')
      if (call.ended) return failed('caller_hung_up')
      if (call.runId && call.runId !== ctx.run.id) return failed('call_taken')
      const attach = await compileCallAgent(ctx.graph, ctx.node.id, (n, cfg) => renderTemplateAsync(cfg, ctx.scope, n.type === 'tool.http' ? { keep: p => p.startsWith('secrets.') } : undefined), { workflow: callableWorkflow })
      const skillId = attach?.skillId ?? String(ctx.config.skillId ?? '')
      const agent = await getAgent(skillId)
      if (!agent) return failed('agent_not_found')
      created = await createJob({
        skillId,
        phone: ctx.contact.phone,
        contactId: ctx.contact.id,
        context: attachedContext(ctx, attach),
        inputs: agentInputs(agent.resolved.skill.meta.inputs, ctx),
        source: jobSource(ctx),
        sourceRef: jobRef(ctx),
        dueAt: at(ctx.now, 10),
        actor: actor(ctx),
      })
    } catch (e) {
      return failed(errText(e))
    }
    const job = created.job
    if (!job) return failed(created.errors.join('; ') || 'job_not_created')
    const release = async (reason: string) => {
      await outreachPool().query(`UPDATE outreach_agent_runs SET status = 'stopped', updated_at = $2, ended_at = $2 WHERE job_id = $1 AND status = 'active'`, [job.id, ctx.now]).catch(() => {})
      await cancelJob(job.id, actorOf(ctx), reason, ctx.now).catch(() => {})
    }
    try {
      await setJobStatus(job.id, 'active', { attempts: 1, now: ctx.now })
      const skill = await loadJobSkill(job)
      if (!skill) {
        await release('agent_missing')
        return failed('agent_not_found')
      }
      const run = await runs.createRun({ contactId: ctx.contact.id, skillVersionId: skill.versionId, skillRef: skill.ref, jobId: job.id })
      if (run.job_id !== job.id) {
        // The caller is in another agent's run; the call cannot wait for it, so the route falls back.
        await release('contact_in_run')
        return failed('contact_in_agent_run')
      }
      if (!(await claimInboundCall(callId, ctx.contact.id, { runId: ctx.run.id, nodeId: ctx.node.id, seq: ctx.run.steps }))) {
        await release('call_gone')
        return failed('call_taken')
      }
      await recordEvent(ctx.contact.id, 'inbound_call_answered', { callId, actor: actorOf(ctx), data: { jobId: job.id, runId: ctx.run.id } }).catch(() => {})
      return { kind: 'wait', wait: { event: 'call.ended', match: { callId }, timeoutAt }, output: { callId, jobId: job.id } }
    } catch (e) {
      await release('error')
      return failed(errText(e))
    }
  },
  resume: (ctx, event) => callPlace.resume!(ctx, event),
}

/** A trigger.call number filter: empty matches any; else the last 10 digits must agree. */
export function callNumberMatches(filter: unknown, to: string): boolean {
  const want = digits(filter).slice(-10)
  return !want || digits(to).slice(-10) === want
}

async function bound(callId: unknown): Promise<boolean> {
  const r = await outreachPool().query(`SELECT 1 FROM outreach_calls WHERE id = $1 AND workflow_run_id IS NOT NULL`, [String(callId ?? '')])
  return !!r.rows[0]
}

/**
 * Starts a run (source 'event', source_ref call:<id>) of each active workflow whose trigger.call accepts the number called,
 * oldest first, until one binds the call. Runs advance inline, so a call.answer early in the graph binds before this
 * returns. Never throws; returns how many runs started.
 */
export async function startCallTriggeredRuns(contact: OutreachContact, data: Record<string, unknown>, to: string): Promise<number> {
  try {
    const r = await outreachPool().query(
      `SELECT w.id, v.graph FROM workflows w JOIN workflow_versions v ON v.id = w.current_version_id
        WHERE w.scope = 'outreach' AND w.status = 'active' AND w.archived_at IS NULL
          AND v.graph->'nodes' @> '[{"type": "trigger.call"}]'::jsonb ORDER BY w.created_at LIMIT ${MAX_CALL_WORKFLOWS}`
    )
    const { startRun } = await import('../runs')
    let started = 0
    for (const row of r.rows ?? []) {
      const trigger = (row.graph?.nodes ?? []).find((n: { type: string }) => n.type === 'trigger.call')
      if (!trigger || !callNumberMatches(trigger.config?.number, to)) continue
      const res = await startRun({ workflowId: row.id, subject: { type: 'contact', id: contact.id }, source: 'event', sourceRef: `call:${data.callId}`, triggerData: data }).catch(() => null)
      if (res && 'run' in res) started++
      if (await bound(data.callId)) break
    }
    return started
  } catch (e) {
    console.error('[workflow] call trigger failed:', (e as Error)?.message)
    return 0
  }
}

export const INBOUND_EXECUTORS: Record<string, NodeExecutor> = {
  'trigger.call': callTrigger,
  'call.answer': callAnswer,
}
