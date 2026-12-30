import { z } from 'zod'
import { shopperBye } from '../../prompt'
import { maskPhone } from '../guards'
import { isNo, isNotNow } from '../outcomes'
import * as runs from '../runs'
import type { InputSpec, ToolContext, ToolDef, ToolResult } from '../types'
import { ALL, setCall, str } from './common'
import { askTheTeam, wantsCall } from './team'

// Task-agent core tools (infra/docs/plans/OUTREACH_AGENTS.md §4): read the job, and close it with an outcome.

/** The job's agent version, for its declared inputs and outcomes (loaded late: the skill store and jobs import the catalog, which imports this file). */
async function metaOf(job: NonNullable<ToolContext['job']>) {
  const { loadJobSkill } = await import('../skill/store')
  return (await loadJobSkill(job))?.skill.meta ?? null
}

/** The outcomes a workflow's call node declared (exits: outcomes); they replace the agent's own list for that call. */
export const attachedOutcomes = (job: NonNullable<ToolContext['job']>): string[] | null => {
  const o = (job.context as { agent?: { outcomes?: string[] } } | undefined)?.agent?.outcomes
  return Array.isArray(o) && o.length ? o : null
}

/** An input as the LLM may see it: phone numbers and emails are masked. */
function show(spec: InputSpec | undefined, v: unknown): unknown {
  if (typeof v !== 'string') return v
  if (spec?.type === 'phone') return maskPhone(v)
  if (spec?.type === 'email') return v.replace(/^(.).*(@.*)$/, '$1•••$2')
  return v
}

const getJobArgs = z.object({})
export const getJob: ToolDef<typeof getJobArgs> = {
  name: 'getJob',
  description: "Read this job: the inputs it was created with, the order, checkout or product it is about, how many calls were tried and which outcomes you may record. Phone numbers are masked.",
  channels: ALL,
  effect: 'read',
  group: 'core',
  args: getJobArgs,
  inputSchema: { type: 'object', properties: {} },
  async run({ job, contact }) {
    if (!job) return { ok: false, error: 'no_job' }
    const meta = await metaOf(job)
    const inputs = Object.fromEntries(Object.entries(job.inputs).map(([k, v]) => [k, show(meta?.inputs[k], v)]))
    return {
      ok: true,
      data: {
        status: job.status,
        outcome: job.outcome,
        attempts: job.attempts,
        inputs,
        refs: job.refs,
        outcomes: attachedOutcomes(job) ?? meta?.outcomes ?? [],
        contact: { name: contact.owner_name, language: contact.language, phone: maskPhone(contact.phone), whatsappConsent: !!contact.consent_whatsapp_at },
      },
    }
  },
}

/** A call they were promised that nobody will make now: closing the job dropped it, or this outcome sends a step's workflow another way. None after a no. */
async function promiseOff({ call, job, now }: ToolContext, outcome: string, closed: boolean): Promise<Date | null> {
  if (!job || isNo(outcome)) return null
  if (!call?.workflow_run_id) return closed ? runs.droppedCallAt(job.id) : null
  const wouldRing = (o: string | null) => !o || isNotNow(o)
  return wouldRing(job.outcome) && !wouldRing(outcome) ? runs.callbackOn(call.id, now) : null
}

const setOutcomeArgs = z.object({ outcome: z.string().trim().regex(/^[a-z][a-z0-9_]{0,39}$/, 'a lowercase slug such as review_link_sent'), note: z.string().trim().max(300).optional() })
export const setOutcome: ToolDef<typeof setOutcomeArgs> = {
  name: 'setOutcome',
  description: 'Record how this job ended, using one of its outcomes (see getJob). This closes the job; on a call it ends the call, so say your goodbye first.',
  channels: ALL,
  effect: 'write',
  group: 'core',
  args: setOutcomeArgs,
  inputSchema: {
    type: 'object',
    properties: { outcome: str('one of the agent\'s outcome codes', 40), note: str('a short note for the team', 300) },
    required: ['outcome'],
  },
  voice: {
    description:
      'Record how this call ended, using one of its outcomes, and close it. It thanks them, says goodbye and hangs up for you, so never say goodbye yourself. Only when the call is done or they want to go; never because they asked something you cannot answer. If they speak over the goodbye and you talk on, record it again at the end: the same outcome, unless they changed their mind.',
  },
  async run(ctx, a): Promise<ToolResult> {
    const { job, call, language, actor, channel, now } = ctx
    if (!job) return { ok: false, error: 'no_job' }
    const outcomes = attachedOutcomes(job) ?? (await metaOf(job))?.outcomes ?? []
    if (outcomes.length && !outcomes.includes(a.outcome)) return { ok: false, error: 'unknown_outcome', data: { allowed: outcomes } }
    const voice = channel === 'voice'
    const bye = voice ? { say: shopperBye(language), end: true } : {}
    const data = { outcome: a.outcome }
    if (job.status === 'completed' && job.outcome === a.outcome && !(voice && a.note)) return { ok: true, ...bye, data }
    // They were promised a call and this settles nothing: the job stays open for that call. A workflow step rings again by itself.
    const promised = !job.ended_at && !call?.workflow_run_id && isNotNow(a.outcome) ? await runs.bookedCallAt([job.id]) : null
    if (promised) {
      if (call) await setCall(call.id, { summary: a.note ?? a.outcome })
      return { ok: true, ...bye, data: { ...data, open: true, callAt: promised.toISOString(), next: 'You promised them a call, so the job stays open. Record how it ends on that call.' } }
    }
    const { changeOutcome, completeJob } = await import('../jobs')
    const opts = { note: a.note, actor, now }
    // A call goes on when they speak over the goodbye: the last outcome counts, and the call ends again.
    const closed = await completeJob(job.id, a.outcome, opts)
    const done = closed ?? (voice ? await changeOutcome(job.id, a.outcome, opts) : null)
    if (!done) return { ok: false, error: 'job_closed', ...bye }
    const off = await promiseOff(ctx, a.outcome, !!closed)
    if (off) await askTheTeam(ctx, wantsCall(off))
    if (call) await setCall(call.id, { summary: a.note ?? a.outcome })
    return { ok: true, ...bye, data }
  },
}

export const JOB_TOOLS: ToolDef<any>[] = [getJob, setOutcome]
