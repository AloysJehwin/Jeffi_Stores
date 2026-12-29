import { getTool, MANDATORY_TOOLS } from '../../agent/catalog'
import { invokeTool, type InvokeOutcome } from '../../agent/invoke'
import { effectiveLimits, UNLIMITED_LIMITS } from '../../agent/limits'
import { bookedCallAt, onCallNow } from '../../agent/runs'
import { outreachPool } from '../../db'
import { sameBusinessFacts } from '../../lead-facts'
import { asLanguage } from '../../prompt'
import { LANGUAGES } from '../../types'
import { normalizePhone } from '../../phone'
import { maskCallText, runWorkflowSet } from '../call-log'
import { resolveRefs } from '../../agent/store/refs'
import { currentRunLog } from '../run-log'
import type { AgentChannel, InputSpec, JobContext, JobRow, ToolContext } from '../../agent/types'
import { EVENT_INPUTS, REF_KEYS } from '../trigger-inputs'
import type { NodeResult } from '../types'
import type { NodeContext, ReWait } from './types'

export type { JobContext }

export const NIL_UUID = '00000000-0000-0000-0000-000000000000'
export const MINUTE = 60_000

export const minutesOf = (v: unknown, fallback: number): number => {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) && n >= 0 ? n : fallback
}

export const at = (now: Date, minutes: number): Date => new Date(now.getTime() + minutes * MINUTE)

export const errText = (e: unknown): string => ((e as Error)?.message || 'error').slice(0, 300)

export const actorOf = (ctx: Pick<NodeContext, 'workflow'>): string => `workflow:${ctx.workflow.id}`

/**
 * The time a step gives its agents is up, but one of them has promised a call ("ring me on Monday"): the wait that goes on until
 * a day after it. Once per booking, so a call that never gets through does not hold the run. While that call is on, an hour more.
 * Null when there is neither.
 */
export async function untilBookedCall(ctx: Pick<NodeContext, 'run' | 'now'>, jobIds: string[]): Promise<ReWait | null> {
  if (!jobIds.length) return null
  const until = (t: Date): ReWait => ({ kind: 'wait', wait: { event: 'agent.finished', match: { jobId: jobIds }, timeoutAt: t.toISOString() } })
  const due = await bookedCallAt(jobIds, ctx.run.wait?.since ?? null).catch(() => null)
  if (due) return until(at(due > ctx.now ? due : ctx.now, 1440))
  return (await onCallNow(jobIds).catch(() => false)) ? until(at(ctx.now, 60)) : null
}

export const ASKED_TO_STOP = 'They asked not to be contacted again. '

/** Goes before what a step tells the team: somebody who asked, during this run, not to be contacted again is not to be rung by hand either. */
export const stopNote = (ctx: Pick<NodeContext, 'run' | 'contact'>): string => {
  const asked = ctx.contact.opted_out_at ? new Date(ctx.contact.opted_out_at).getTime() : NaN
  return asked >= new Date(ctx.run.started_at).getTime() ? ASKED_TO_STOP : ''
}

/**
 * A store tool reads the order, checkout, product and customer from the job's references. A workflow has no job, so a
 * run gets a stand-in whose references are resolved from the trigger's data (checked against the recipient's phone
 * like a real job's).
 */
async function standInJob(ctx: NodeContext): Promise<JobRow | null> {
  const data = ctx.run.context.trigger.data ?? {}
  const inputs: Record<string, unknown> = { ...data }
  const spec: Record<string, InputSpec> = {}
  for (const k of REF_KEYS) if (data[k] != null && EVENT_INPUTS[k]) spec[k] = EVENT_INPUTS[k]
  const refs = Object.keys(spec).length ? (await resolveRefs(inputs, spec, ctx.contact.phone)).refs : {}
  const now = ctx.now.toISOString()
  return {
    id: ctx.run.id,
    skill_id: ctx.workflow.id,
    skill_version_id: null,
    contact_id: ctx.contact.id,
    inputs,
    refs,
    context: {},
    source: 'event',
    source_ref: ctx.run.source_ref,
    status: 'active',
    outcome: null,
    due_at: now,
    attempts: 0,
    result: null,
    created_by: actorOf(ctx),
    created_at: ctx.run.started_at,
    updated_at: now,
    ended_at: null,
  }
}

/** A canvas tool answers a live call through the model, not straight to speech: the line a tool has for the caller goes along for it to use. */
function forModel(r: InvokeOutcome): InvokeOutcome {
  const { say, end: _end, redialLanguage: _redial, ...rest } = r
  if (!say) return r
  return r.ok ? { ...rest, data: { ...rest.data, note: say } } : { ...rest, error: `${r.error ?? 'failed'} (${say})` }
}

/**
 * One tool through invokeTool: the same args check, contact gate, quotas and audit as the agent's own calls. `as`: whose words
 * the tool acts on when not the workflow's own (the owner's WhatsApp answer counts as said in a chat).
 */
export async function callTool(ctx: NodeContext, name: string, args: unknown, channel: AgentChannel = 'follow_up', as?: string): Promise<InvokeOutcome> {
  const started = Date.now()
  const note = (out: InvokeOutcome | null, threw: boolean) => {
    try {
      const log = currentRunLog()
      if (!log) return
      const ok = !!out?.ok
      const error = out ? out.error : 'failed'
      log.add({
        level: threw ? 'error' : ok ? 'info' : 'warn',
        kind: 'tool',
        message: `${name} → ${ok ? 'ok' : error ?? 'failed'}`,
        durationMs: Date.now() - started,
        data: { tool: name, args, ok, error: ok ? null : error ?? 'failed', data: out?.data ?? null, ...(out?.detail ? { detail: out.detail } : {}) },
      })
    } catch {
      /* logging never breaks a run */
    }
  }
  // On an agent's live call, a tool that works on calls runs as that call: what the caller said counts as said on the call.
  const live = ctx.liveCall && getTool(name)?.channels.includes('voice') ? ctx.liveCall : null
  try {
    const toolCtx: ToolContext = {
      channel: live ? 'voice' : channel,
      job: await standInJob(ctx),
      contact: ctx.contact,
      call: live,
      run: null,
      language: asLanguage(ctx.contact.language),
      now: ctx.now,
      actor: live ? 'voice' : as ?? actorOf(ctx),
      limits: ctx.testRecipient ? UNLIMITED_LIMITS : effectiveLimits(),
      scriptVersion: `workflow:${ctx.workflow.slug}`,
      ...(ctx.testRecipient ? { unlimited: true } : {}),
    }
    const out = await invokeTool({ ...toolCtx, name, args, allowed: [...ctx.allowedTools, ...MANDATORY_TOOLS] })
    note(out, false)
    return live ? forModel(out) : out
  } catch (e) {
    // A store lookup or the contact gate failing is the tool failing: the node takes its error exit, it does not throw.
    console.error(`[workflow] tool ${name} could not run:`, errText(e))
    note(null, true)
    return { status: 200, ok: false, error: 'failed' }
  }
}

/** A tool's outcome as the node's exit: ok, or error with the refusal code. */
export const fromTool = (out: InvokeOutcome): NodeResult =>
  out.ok ? { kind: 'next', port: 'ok', output: { ok: true, ...(out.data ?? {}) } } : { kind: 'next', port: 'error', output: { ok: false, error: out.error ?? 'failed' } }

/** Ties the contact's newest outbound message since `since` to the run (the send functions take no run id). */
export async function attributeMessage(ctx: NodeContext, since: Date): Promise<void> {
  await outreachPool()
    .query(
      `UPDATE outreach_messages SET workflow_run_id = $1, ${runWorkflowSet('$1')}
        WHERE id = (SELECT id FROM outreach_messages WHERE contact_id = $2 AND direction = 'out' AND workflow_run_id IS NULL AND created_at >= $3 ORDER BY created_at DESC LIMIT 1)`,
      [ctx.run.id, ctx.contact.id, since]
    )
    .catch(() => {})
}

/** The values an agent's declared inputs take: by role from the node and the trigger's data, then the node's own and vars. */
export function agentInputs(spec: Record<string, InputSpec>, ctx: NodeContext): Record<string, unknown> {
  const given = (ctx.config.inputs && typeof ctx.config.inputs === 'object' ? ctx.config.inputs : {}) as Record<string, unknown>
  const trigger = ctx.run.context.trigger.data ?? {}
  const out: Record<string, unknown> = {}
  for (const [name, s] of Object.entries(spec)) {
    let v: unknown
    if (s.role === 'contact') v = ctx.contact.phone
    else if (s.role === 'name') v = given[name] || trigger.owner_name || trigger.name
    else if (s.role === 'language') v = given[name] || ctx.config.language || ctx.contact.language
    else v = given[name] ?? trigger[name] ?? ctx.run.context.vars[name]
    if (v !== undefined && v !== null && v !== '') out[name] = v
  }
  return out
}

const FACT_CAP = 300
const FACT_KEYS = 40
const INSTRUCTION_CAP = 1000

const isFilled = (o: unknown): o is Record<string, unknown> => !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o as object).length > 0

/** Everything the agent is told about this call: the node's context (else the whole input), instruction and language. */
export function callContext(ctx: NodeContext): JobContext {
  const own = normalizePhone(ctx.contact.phone)
  const source: Record<string, unknown> = isFilled(ctx.config.context) ? (ctx.config.context as Record<string, unknown>) : { ...(ctx.run.context.trigger.data ?? {}) }
  const facts: JobContext['facts'] = {}
  for (const [rawKey, raw] of Object.entries(source)) {
    if (Object.keys(facts).length >= FACT_KEYS) break
    const key = rawKey.trim()
    if (!key || raw === undefined || raw === null) continue
    let v: string | number | boolean
    if (typeof raw === 'boolean') v = raw
    else if (typeof raw === 'number') {
      if (!Number.isFinite(raw)) continue
      const p = normalizePhone(raw)
      v = p && p !== own ? maskCallText(String(raw)) : raw
    } else {
      let t = typeof raw === 'string' ? raw : JSON.stringify(raw)
      t = (t ?? '').trim().slice(0, FACT_CAP)
      if (!t) continue
      const p = normalizePhone(t)
      v = p && p === own ? t : maskCallText(t)
    }
    if (v === '') continue
    facts[key] = v
  }
  const instruction = String(ctx.config.instruction ?? '').trim().slice(0, INSTRUCTION_CAP)
  const language = (LANGUAGES as readonly string[]).includes(ctx.config.language) ? (ctx.config.language as string) : undefined
  // A call named for another business than the lead row takes no listing numbers or place: they may be the row's.
  return { facts: sameBusinessFacts(ctx.contact, facts), ...(instruction ? { instruction } : {}), ...(language ? { language } : {}), ...(ctx.testRecipient ? { testRecipient: true, testSince: ctx.run.started_at } : {}) }
}
