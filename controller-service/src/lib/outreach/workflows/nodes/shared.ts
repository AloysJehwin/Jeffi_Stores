import { MANDATORY_TOOLS } from '../../agent/catalog'
import { invokeTool, type InvokeOutcome } from '../../agent/invoke'
import { effectiveLimits } from '../../agent/limits'
import { outreachPool } from '../../db'
import { asLanguage } from '../../prompt'
import { resolveRefs } from '../../agent/store/refs'
import { currentRunLog } from '../run-log'
import type { AgentChannel, InputSpec, JobRow, ToolContext } from '../../agent/types'
import { EVENT_INPUTS, REF_KEYS } from '../trigger-inputs'
import type { NodeResult } from '../types'
import type { NodeContext } from './types'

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
 * A shopper's store tools read the order, checkout, product and customer from the job's references. A workflow has no
 * job, so a store-event run gets a stand-in whose references are resolved from the trigger's data (checked against the
 * contact's phone like a real job's). A lead's run has none, like the Showcase lead run it replaces.
 */
async function standInJob(ctx: NodeContext): Promise<JobRow | null> {
  if (ctx.workflow.audience !== 'shopper') return null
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

/** One tool through invokeTool: the same args check, contact gate, quotas and audit as the agent's own calls. */
export async function callTool(ctx: NodeContext, name: string, args: unknown, channel: AgentChannel = 'follow_up'): Promise<InvokeOutcome> {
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
  try {
    const toolCtx: ToolContext = {
      channel,
      job: await standInJob(ctx),
      contact: ctx.contact,
      call: null,
      run: null,
      language: asLanguage(ctx.contact.language),
      now: ctx.now,
      actor: actorOf(ctx),
      limits: effectiveLimits(),
      scriptVersion: `workflow:${ctx.workflow.slug}`,
    }
    const out = await invokeTool({ ...toolCtx, name, args, allowed: [...ctx.allowedTools, ...MANDATORY_TOOLS] })
    note(out, false)
    return out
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
      `UPDATE outreach_messages SET workflow_run_id = $1
        WHERE id = (SELECT id FROM outreach_messages WHERE contact_id = $2 AND direction = 'out' AND workflow_run_id IS NULL AND created_at >= $3 ORDER BY created_at DESC LIMIT 1)`,
      [ctx.run.id, ctx.contact.id, since]
    )
    .catch(() => {})
}

/** The values an agent's declared inputs take: by role from the contact, then the node's own, then trigger data and vars. */
export function agentInputs(spec: Record<string, InputSpec>, ctx: NodeContext): Record<string, unknown> {
  const given = (ctx.config.inputs && typeof ctx.config.inputs === 'object' ? ctx.config.inputs : {}) as Record<string, unknown>
  const trigger = ctx.run.context.trigger.data ?? {}
  const c = ctx.contact as unknown as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const [name, s] of Object.entries(spec)) {
    let v: unknown
    if (s.role === 'contact') v = ctx.contact.phone
    else if (s.role === 'name') v = given[name] || ctx.contact.owner_name || ctx.contact.business_name
    else if (s.role === 'language') v = given[name] || ctx.contact.language
    else v = given[name] ?? trigger[name] ?? ctx.run.context.vars[name] ?? c[name]
    if (v !== undefined && v !== null && v !== '') out[name] = v
  }
  return out
}
