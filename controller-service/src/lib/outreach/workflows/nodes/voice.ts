import { cancelJob, completeJob, createJob, failJob, getJobById, setJobStatus } from '../../agent/jobs'
import * as runs from '../../agent/runs'
import { dialJobCall } from '../../agent/runtime'
import { isFact, isNo } from '../../agent/outcomes'
import { getAgent, loadJobSkill } from '../../agent/skill/store'
import { outreachPool } from '../../db'
import { normalizeTurns } from '../../turns'
import { LANGUAGES } from '../../types'
import type { AgentAttachment, CallSpeech, JobContext } from '../../agent/types'
import { attachedAgent, compileCallAgent, compileCallSpeech, subNodes, type RenderSubNode } from '../attach'
import { callableWorkflow } from '../attach-workflow'
import { maskCallText, runWorkflowSet } from '../call-log'
import { callOutcomes, voiceEngineOf } from '../node-manifest/voice'
import { renderTemplateAsync } from '../template'
import { appendTurns, keepOf, loadMemory, memorySubject, memoryText } from './memory'
import { at, actorOf, agentInputs, callContext, errText, minutesOf, untilBookedCall } from './shared'
import type { NodeResult } from '../types'
import { isKeepWaiting, isReWait, stepKey, type NodeContext, type NodeExecutor } from './types'

export const jobSource = (ctx: NodeContext) => (ctx.run.source === 'test' ? ('test' as const) : ('api' as const))
// One job per execution of the node: `steps` moves on for a failed attempt, the blocked count for a held-back one (its job is
// cancelled when released), so a retry never meets a job a past attempt left behind. A replay of the same attempt reads the same ref.
export const jobRef = (ctx: NodeContext) => {
  const n = (ctx.run.context.nodes[ctx.node.id] as { blockedN?: unknown } | undefined)?.blockedN
  return `workflow:${ctx.run.id}:${ctx.node.id}:${stepKey(ctx)}${typeof n === 'number' && n > 0 ? `:b${n}` : ''}`
}
export const actor = (ctx: NodeContext) => ({ id: null, label: actorOf(ctx) })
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
      const booked = await untilBookedCall(ctx, id ? [id] : [])
      if (booked) return booked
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
export async function callTrace(callId: string | null, data: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!callId) return {}
  let row: Record<string, any> | undefined
  try {
    const r = await outreachPool().query(`SELECT duration_s, transcript, summary, error, recording_key, answered_at, callback_at FROM outreach_calls WHERE id = $1`, [callId])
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
  const background = await backgroundResults(callId)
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
    callbackAt: row.callback_at ? new Date(row.callback_at).toISOString() : null,
    ...(background.length ? { backgroundResults: background } : {}),
  }
}

/** What the call's background tools reported (agent/background.ts records each); one that finished after the call ended is not in the node's output but is here for call.last. */
async function backgroundResults(callId: string): Promise<Record<string, unknown>[]> {
  try {
    const r = await outreachPool().query(`SELECT data FROM outreach_events WHERE call_id = $1 AND kind = 'tool_background' ORDER BY id LIMIT 10`, [callId])
    return (r?.rows ?? []).map((x: { data?: Record<string, unknown> }) => ({ tool: String(x.data?.tool ?? ''), ok: x.data?.ok === true, text: maskCallText(String(x.data?.text ?? '')).slice(0, 300), told: x.data?.told === true }))
  } catch {
    return []
  }
}

const MEMORY_ROOM = 1000

/** The workflow memory an AI Agent with memory "workflow" reads; null without a subject to remember by. */
const agentMemory = (ctx: NodeContext, key: string | undefined) => memorySubject({ ...ctx, config: { key: key ?? '' } })

/** The instruction with what the workflow memory holds after it, inside the job's instruction limit. */
const withMemory = (instruction: string | undefined, memory: string): string | undefined => {
  const base = instruction ?? ''
  const room = MEMORY_ROOM - base.length - 40
  if (room < 100) return instruction
  return [base, `What was remembered from earlier:\n${memory.slice(-room)}`].filter(Boolean).join('\n\n')
}

/**
 * What a call binds before it dials or answers (infra/docs/plans/WORKFLOW_BUILDER_NODES.md): the attached AI Agent and speech
 * engines, the agent's memory, and the call config the job is made from, the agent's fields laid over the call's own
 * (older calls kept them on the call). The tools are bound now: the media socket needs them the moment the call connects.
 */
export async function bindCall(ctx: NodeContext): Promise<{ skillId: string; attach: AgentAttachment | null; speech: CallSpeech | null; memory: string; call: NodeContext }> {
  const render: RenderSubNode = (n, cfg) => renderTemplateAsync(cfg, ctx.scope, n.type === 'tool.http' ? { keep: p => p.startsWith('secrets.') } : undefined)
  const [attach, speech] = await Promise.all([compileCallAgent(ctx.graph, ctx.node.id, render, { workflow: callableWorkflow }), compileCallSpeech(ctx.graph, ctx.node.id, render)])
  const over: Record<string, unknown> = {}
  if (attach?.context) over.context = attach.context
  if (attach?.inputs) over.inputs = attach.inputs
  if (attach?.language) over.language = attach.language
  if (attach?.instruction) over.instruction = attach.instruction
  let memory = ''
  if (attach?.memory === 'workflow') {
    const s = agentMemory(ctx, attach.memoryKey)
    const m = s ? await loadMemory(s).catch(() => null) : null
    memory = m ? memoryText(m) : ''
  }
  return { skillId: attach?.skillId ?? String(ctx.config.skillId ?? ''), attach, speech, memory, call: Object.keys(over).length ? { ...ctx, config: { ...ctx.config, ...over } } : ctx }
}

/** The call's job context: the agent's language and instruction win over the call node's; the attachment, speech and voice engine travel in it. */
export function attachedContext(ctx: NodeContext, attach: AgentAttachment | null, extra: { speech?: CallSpeech | null; memory?: string } = {}): JobContext {
  const engine = voiceEngineOf(ctx.config)
  const out: JobContext = { ...callContext(ctx), ...(extra.speech ? { speech: extra.speech } : {}), ...(engine ? { voiceEngine: engine } : {}) }
  if (attach) {
    // Context and inputs became the job's facts and inputs; the voice session never needs them twice.
    const { context: _c, inputs: _i, ...agent } = attach
    const language = (LANGUAGES as readonly string[]).includes(attach.language ?? '') ? attach.language : undefined
    if (attach.instruction) out.instruction = attach.instruction
    if (language) out.language = language
    out.agent = agent
  }
  if (extra.memory) out.instruction = withMemory(out.instruction, extra.memory)
  return out
}

/** After an answered call, an AI Agent with a Memory (or, on an older agent.voice, memory "workflow") keeps the call summary in it. */
async function rememberCall(ctx: NodeContext, summary: unknown) {
  const node = attachedAgent(ctx.graph, ctx.node.id)
  if (!node || typeof summary !== 'string' || !summary.trim()) return
  const mem = subNodes(ctx.graph, node.id, 'memory').find(n => !n.disabled)
  const c = (mem ? mem.config : node.config) ?? {}
  if (mem ? c.mode === 'none' : c.memory !== 'workflow') return
  const key = mem ? c.key : c.memoryKey
  const s = agentMemory(ctx, typeof key === 'string' ? key : '')
  if (s) await appendTurns(s, [{ role: 'assistant', text: `Call summary: ${summary.trim()}` }], mem ? keepOf(c.turns, 10) : 10, ctx.now).catch(() => {})
}

/**
 * What the call row holds now. The call.ended event carries the row as it was when the call closed; the lead's own move
 * (interested, published) is written just after, so the event alone misses it.
 */
async function callOutcomeOf(d: Record<string, unknown>): Promise<string> {
  const given = typeof d.outcome === 'string' ? d.outcome : ''
  if (typeof d.callId !== 'string') return given
  try {
    const r = await outreachPool().query(`SELECT outcome FROM outreach_calls WHERE id = $1`, [d.callId])
    const v = r?.rows?.[0]?.outcome
    return typeof v === 'string' && v ? v : given
  } catch {
    return given
  }
}

/** Exits for a call's own outcome that no declared one names, nearest first. An opt-out is a no, never a reason to ring or write again. */
const OUTCOME_FALLBACKS: Record<string, string[]> = { opted_out: ['not_interested', 'no', 'no_consent'], callback: ['later'] }

/**
 * The exit of a call in outcomes mode: a failure status first, then the outcome the agent set (setOutcome) unless an opt-out
 * took it back, then the call's own outcome (markOutcome, scheduleCallback, optOut) when an exit fits it, else "ended".
 * An opt-out takes back any yes or "later", whatever its name; a no stands, and so does what has happened.
 */
async function outcomePort(ctx: NodeContext, d: Record<string, unknown>, jobId: string | null): Promise<string> {
  const status = String(d.status ?? '')
  if (status === 'failed' || status === 'busy' || status === 'no_answer' || status === 'voicemail') return status
  const declared = callOutcomes(ctx.config)
  const recorded = jobId ? ((await getJobById(jobId).catch(() => null))?.outcome ?? '') : ''
  const fromEvent = await callOutcomeOf(d)
  const own = [fromEvent, ...(OUTCOME_FALLBACKS[fromEvent] ?? [])].find(o => declared.includes(o))
  const takenBack = !!own && fromEvent === 'opted_out' && !isNo(recorded) && !isFact(recorded)
  return declared.includes(recorded) && !takenBack ? recorded : own ?? 'ended'
}

/**
 * The call this attempt placed before a restart cut it short, newest first (a ring-back carries the step's link), and its end
 * when that came before the step was back to waiting (a new wait hears only what comes after it): as told to the inbox, else
 * as the call row has it.
 */
async function placedBefore(ctx: NodeContext): Promise<{ callId: string; told: Record<string, unknown> | null } | null> {
  const db = outreachPool()
  const r = await db.query(
    `SELECT id, ended_at, answered_at, status FROM outreach_calls WHERE workflow_run_id = $1 AND workflow_node_id = $2 AND workflow_seq = $3 AND contact_id = $4 ORDER BY created_at DESC LIMIT 1`,
    [ctx.run.id, ctx.node.id, ctx.run.steps, ctx.contact.id]
  )
  const row = r.rows?.[0]
  if (!row) return null
  const callId = String(row.id)
  if (!row.ended_at) return { callId, told: null }
  const e = await db.query(
    `SELECT data FROM workflow_events WHERE kind = 'call.ended' AND subject_type = 'contact' AND subject_id = $1::text AND data->>'callId' = $2::text ORDER BY id DESC LIMIT 1`,
    [ctx.contact.id, callId]
  )
  return { callId, told: (e.rows?.[0]?.data as Record<string, unknown> | undefined) ?? { callId, answered: !!row.answered_at, status: row.status ?? null } }
}

/**
 * One call with the chosen agent. The job is made and taken at once (so the job runner leaves it), its run opened, and
 * the call dialled through the runtime's own dialler: window, DND, test numbers, daily cap, concurrency and the live-call
 * check all apply. Then the run waits for the call to end.
 */
export const callPlace: NodeExecutor = {
  async execute(ctx) {
    if (!ctx.contact.phone) return { kind: 'next', port: 'failed', output: { error: 'no_recipient' } }
    let created: Awaited<ReturnType<typeof createJob>>
    try {
      const b = await bindCall(ctx)
      const agent = await getAgent(b.skillId)
      if (!agent) return { kind: 'next', port: 'failed', output: { error: 'agent_not_found' } }
      created = await createJob({
        skillId: b.skillId,
        phone: ctx.contact.phone,
        contactId: ctx.contact.id,
        context: attachedContext(b.call, b.attach, b),
        inputs: agentInputs(agent.resolved.skill.meta.inputs, b.call),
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
    const waitOn = (callId: string): NodeResult => ({
      kind: 'wait',
      wait: { event: 'call.ended', events: ['call.ringback'], match: { callId }, timeoutAt: at(ctx.now, minutesOf(ctx.config.timeoutMinutes, 60)).toISOString() },
      output: { callId, jobId: job.id },
    })
    // The same attempt again (the controller restarted after its dial): it takes up the call it placed and rings nobody twice.
    // Not knowing takes the failed exit, never a second dial.
    if (!created.created) {
      let before: Awaited<ReturnType<typeof placedBefore>>
      try {
        before = await placedBefore(ctx)
      } catch (e) {
        return { kind: 'next', port: 'failed', output: { error: errText(e) } }
      }
      if (before) {
        if (!before.told) return waitOn(before.callId)
        const waiting = { ...ctx, run: { ...ctx.run, context: { ...ctx.run.context, nodes: { ...ctx.run.context.nodes, [ctx.node.id]: { callId: before.callId, jobId: job.id } } } } }
        const r = await callPlace.resume!(waiting, { kind: 'call.ended', subjectType: 'contact', subjectId: ctx.contact.id, data: before.told })
        return isKeepWaiting(r) || isReWait(r) ? waitOn(before.callId) : { kind: 'next', port: r.port, output: r.output ?? {} }
      }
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
      const r = await dialJobCall(ctx.contact, job, ctx.now, { runId: ctx.run.id, nodeId: ctx.node.id, seq: ctx.run.steps }, { unlimited: !!ctx.testRecipient })
      if ('callId' in r) {
        await outreachPool().query(`UPDATE outreach_calls SET workflow_run_id = $2, ${runWorkflowSet('$2')} WHERE id = $1`, [r.callId, ctx.run.id]).catch(() => {})
        return waitOn(r.callId)
      }
      await release('dial_' + ('reschedule' in r ? r.reason : r.fail))
      if ('reschedule' in r) return { kind: 'delay', until: r.reschedule.toISOString(), blocked: true, reason: r.detail ? `${r.reason}: ${r.detail}` : r.reason }
      // Not cleared for an advertising call (nobody at a screen ticked it): a quiet end with the reason, not a failure.
      if (r.fail === 'dnd' || r.fail === 'dnd_unchecked') return (await import('../dnd-gate')).dndEnd(ctx.run, r.fail, ctx.now)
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
      return { port: ctx.config.exits === 'outcomes' ? 'timeout' : 'no_answer', output: { timedOut: true, callbackAt: null, ...(await callTrace(callIdOf(ctx), {})) } }
    }
    // A language ring-back replaced the call: keep waiting, on the new one.
    if (event.kind === 'call.ringback') {
      const toCallId = String(event.data.toCallId ?? '')
      return toCallId ? { keepWaiting: true, match: { callId: toCallId }, progress: { callId: toCallId } } : { keepWaiting: true }
    }
    const d = event.data
    const outcomes = ctx.config.exits === 'outcomes'
    // Read before the job is closed below.
    const exit = outcomes ? await outcomePort(ctx, d, jobId) : null
    // A carrier voicemail picks up like a person (the provider reports in-progress), so it is never "answered".
    const answered = d.answered === true && d.status !== 'voicemail'
    if (jobId) {
      if (answered) await completeJob(jobId, 'call_ended', { actor: actorOf(ctx) }).catch(() => {})
      else await failJob(jobId, 'unreachable', 'call_unanswered').catch(() => {})
    }
    // With outcome exits, `outcome` is the exit taken, so later steps read the same thing the branch did.
    const outcome = exit && callOutcomes(ctx.config).includes(exit) ? exit : ((await callOutcomeOf(d)) || null)
    // The line went, on their side or ours, before the call reached an outcome: a workflow may call back and carry on.
    const cutOff = answered && !outcome && (d.hangupBy === 'caller' || d.hangupBy === 'system')
    const output = { callId: d.callId ?? null, answered, outcome, status: d.status ?? null, callbackAt: null, ...(cutOff ? { cutOff: true } : {}), ...(await callTrace(typeof d.callId === 'string' ? d.callId : null, d)) }
    if (answered) await rememberCall(ctx, (output as { summary?: unknown }).summary)
    return { port: exit ?? (answered ? 'answered' : d.status === 'failed' ? 'failed' : 'no_answer'), output }
  },
}

