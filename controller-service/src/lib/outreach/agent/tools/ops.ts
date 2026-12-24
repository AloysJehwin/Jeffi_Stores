import { createHash } from 'node:crypto'
import { z } from 'zod'
import { recordEvent } from '../../events'
import { nameOf } from '../../lead-facts'
import { istStamp, LINES, spokenTime } from '../../prompt'
import { nextWindowTime } from '../../worker'
import { agentCallQuota, maskPhone, taskQuota, taskTime } from '../guards'
import * as runs from '../runs'
import type { ToolContext, ToolDef, ToolResult } from '../types'
import { outreachPool } from '../../db'
import { ALL, applyOptOut, callbackTime, callsAnyHour, isEngaged, moveOrAlready, nv, refusal, s, setCall, str, tryMove } from './common'
import { attachedOutcomes } from './jobs'

/**
 * Puts a hand-off or a question in front of the team: a store owner's in the owner inbox, where staff answer owners, anyone
 * else's in the bell. Never fails the call it came from.
 */
async function tellTeam({ contact, call }: Pick<ToolContext, 'contact' | 'call'>, kind: 'handoff' | 'question', text: string): Promise<void> {
  const question = kind === 'question'
  try {
    if (contact.kind === 'owner') {
      const [{ ownerRefOf }, { raiseOwnerTicket }] = await Promise.all([import('../../owners/ref'), import('../../owners/state')])
      const ref = ownerRefOf(contact)
      if (!ref) return
      await raiseOwnerTicket({ ...ref, phone: contact.phone, name: contact.owner_name, summary: `${question ? 'Asked on a call' : 'Handed off by the outreach agent'}: ${text}` })
      return
    }
    const { createAdminNotification } = await import('@/lib/shared/admin-notify')
    const who = nameOf(contact) || contact.owner_name || maskPhone(contact.phone)
    // One unread bell per contact for a hand-off, one per question.
    const id = question ? `${call?.id ?? contact.id}:${createHash('sha256').update(text.toLowerCase()).digest('hex').slice(0, 12)}` : contact.id
    await createAdminNotification({
      type: question ? 'outreach_question' : 'outreach_handoff',
      category: 'support',
      title: question ? `Question on a call: ${who}` : `Handed to the team: ${who}`,
      message: question ? `${text} They are waiting for our answer.` : text,
      link: call && !question ? `/outreach/calls/${call.id}` : `/workflows/contacts/${contact.id}`,
      entityType: question ? 'outreach_question' : 'outreach_contact',
      entityId: id,
      severity: 'warning',
    })
  } catch (e) {
    console.error(`[outreach] telling the team about a ${kind} failed for contact ${contact.id}:`, (e as Error)?.message)
  }
}

const CARRY_ON = 'The team has the question. If you have not said so yet, tell them in a few words that our team will check and get back to them. Then carry on where you were; do not end the call.'

/** A question the agent cannot answer: kept on the contact, shown to the team, and the call goes on. */
async function leaveQuestion(ctx: ToolContext, question: string): Promise<ToolResult> {
  const { contact, call, run, channel, actor } = ctx
  await recordEvent(contact.id, 'team_question', { callId: call?.id ?? null, actor, data: { question, channel, runId: run?.id ?? null } })
  await tellTeam(ctx, 'question', question)
  return { ok: true, data: { recorded: true, next: CARRY_ON } }
}

const optOutArgs = z.object({})
export const optOut: ToolDef<typeof optOutArgs> = {
  name: 'optOut',
  description: 'They asked not to be called or contacted again. Call immediately; the call ends.',
  channels: ALL,
  effect: 'write',
  mandatory: true,
  args: optOutArgs,
  inputSchema: { type: 'object', properties: {} },
  async run({ call, contact, language, now, channel }) {
    const voice = channel === 'voice'
    try {
      await applyOptOut(contact, call?.id ?? null, now, voice ? 'call' : 'whatsapp')
    } catch (e) {
      // Still hang up; the ended event re-applies the opt-out (call outcome opted_out).
      const detail = { error: (e as Error)?.message ?? 'error' }
      return voice ? { ok: false, say: LINES[language].optedOut, end: true, detail } : { ok: false, error: 'failed', detail }
    }
    // WhatsApp: the runtime sends the one confirmation, so this tool does not.
    return voice ? { ok: true, say: LINES[language].optedOut, end: true } : { ok: true, data: { optedOut: true } }
  },
}

const HAND_OFF_WHY = ['asked_for_person', 'upset', 'question', 'other'] as const
const handOffArgs = z.object({ reason: s(300), why: z.enum(HAND_OFF_WHY).optional() })
const handOffReason = str('why the team should take over', 300)
export const handOff: ToolDef<typeof handOffArgs> = {
  name: 'handOff',
  description:
    'Pass this lead to the team and stop. Use when they ask for a person, are upset, or ask about prices, payments or anything you cannot handle. After this you send nothing more until the team resumes. On a call, the call ends.',
  channels: ALL,
  effect: 'write',
  mandatory: true,
  args: handOffArgs,
  inputSchema: { type: 'object', properties: { reason: handOffReason }, required: ['reason'] },
  voice: {
    description:
      'Pass them to the team: this says so and hangs up. Only when they ask to talk to a person or are upset. Never for a question you cannot answer, such as a price: use askTeam and carry on with the call.',
    inputSchema: {
      type: 'object',
      properties: {
        reason: handOffReason,
        why: { type: 'string', enum: [...HAND_OFF_WHY], description: 'asked_for_person: they want to talk to a person. upset: they are angry or complaining. question: they only asked something you cannot answer (the call goes on). other: the team must take over now' },
      },
      required: ['reason', 'why'],
    },
  },
  async run(ctx, a) {
    const { contact, channel, actor, now, language } = ctx
    const voice = channel === 'voice'
    // Skills written before askTeam send price questions here: hanging up needs its reason, and a question is not one.
    if (voice && !a.why) return { ok: false, error: `why: say one of ${HAND_OFF_WHY.join(', ')}` }
    if (voice && a.why === 'question') return leaveQuestion(ctx, a.reason)
    await runs.handOff({ contactId: contact.id, reason: a.reason, channel, actor, now })
    // A workflow's own hand-off step has its team chat and alerts on the canvas.
    if (contact.kind === 'owner' || !actor.startsWith('workflow:')) await tellTeam(ctx, 'handoff', a.reason)
    return { ok: true, ...(voice ? { say: LINES[language].handedOff } : {}), end: true, data: { handedOff: true } }
  },
}

const askTeamArgs = z.object({ question: s(300) })
export const askTeam: ToolDef<typeof askTeamArgs> = {
  name: 'askTeam',
  description:
    'They asked something you have no answer to: a price, a payment, a contract, anything you were not told. It gives their question to our team, who will get back to them. The call goes on: say the team will check and get back to them, then carry on.',
  channels: ['voice'],
  effect: 'write',
  mandatory: true,
  args: askTeamArgs,
  inputSchema: { type: 'object', properties: { question: str('their question in English, with what the team needs to answer it', 300) }, required: ['question'] },
  run: (ctx, a) => leaveQuestion(ctx, a.question),
}

const scheduleCallbackArgs = z.object({ when: z.string().trim().min(1).max(64) })
export const scheduleCallback: ToolDef<typeof scheduleCallbackArgs> = {
  name: 'scheduleCallback',
  description: 'Book a call back at the time they asked for, then the call ends.',
  channels: ['voice', 'whatsapp', 'follow_up'],
  effect: 'call',
  args: scheduleCallbackArgs,
  inputSchema: {
    type: 'object',
    properties: { when: { type: 'string', description: 'ISO 8601 date-time in IST, e.g. 2026-11-25T17:00:00+05:30' } },
    required: ['when'],
  },
  async run(ctx, a) {
    const { call, contact, job, language, now, limits, actor, run, channel } = ctx
    const L = LINES[language]
    // The job of a workflow step that waits for this call. One handed to an agent has no such step, so its agent rings again.
    const step = job?.source_ref?.startsWith('workflow:') && (!call || call.workflow_run_id) ? job : null
    // The team took them over, or the job is closed and they asked over its goodbye: no agent rings them again, so the team does.
    if (contact.handoff_at || (job?.ended_at && !step)) {
      const at = callbackTime(a.when, now, true)
      return leaveQuestion(ctx, `They want a call back: ${at ? istStamp(at) : a.when}.`)
    }
    // A workflow re-dials by itself from the call's callback time: no dialler retry and no task, or the lead gets two calls.
    if (step) {
      if (!call) return { ok: false, error: 'no_call' }
      const at = callbackTime(a.when, now, await callsAnyHour(contact))
      if (!at) return { ok: false, say: L.callbackAskTime, error: 'bad_time', detail: { reason: 'bad_time', when: a.when } }
      await setCall(call.id, { outcome: 'callback', callback_at: at })
      // Asked for over the goodbye, after an outcome: the call back replaces it, unless the call has no exit for one.
      const exits = attachedOutcomes(step)
      if (step.status === 'completed' && (!exits || exits.includes('callback') || exits.includes('later'))) await (await import('../jobs')).changeOutcome(step.id, 'callback', { actor, now })
      return { ok: true, say: L.callback(spokenTime(at)), end: true, ...nv({ channel }, { callbackAt: at.toISOString() }), detail: { callbackAt: at.toISOString(), workflow: true } }
    }
    if (!isEngaged(contact) && !job) {
      // Before any interest: the dialler's own retry path (status callback + next_attempt_at).
      if (contact.attempts >= limits.maxCallAttempts) {
        await tryMove(contact.id, 'failed', call?.id ?? null, { data: { reason: 'callback_after_max_attempts' } }, actor)
        return { ok: false, say: L.callbackCapped, end: true, error: 'max_attempts', detail: { reason: 'max_attempts' } }
      }
      const at = callbackTime(a.when, now, await callsAnyHour(contact))
      if (!at) return { ok: false, say: L.callbackAskTime, error: 'bad_time', detail: { reason: 'bad_time', when: a.when } }
      if (!(await moveOrAlready(contact.id, 'callback', call?.id ?? null, { set: { next_attempt_at: at }, data: { callbackAt: at.toISOString() } }, actor))) {
        return { ok: false, error: 'not_allowed', detail: { reason: 'transition_refused', from: contact.status, to: 'callback' } }
      }
      // Already waiting on a callback: only the time changes.
      await outreachPool().query(`UPDATE outreach_contacts SET next_attempt_at = $2 WHERE id = $1 AND status = 'callback'`, [contact.id, at])
      if (call) await setCall(call.id, { outcome: 'callback', callback_at: at })
      return { ok: true, say: L.callback(spokenTime(at)), end: true, ...nv({ channel }, { callbackAt: at.toISOString() }), detail: { callbackAt: at.toISOString() } }
    }
    // An engaged contact, or an agent's job: a task of its run, counted against the agent's own call and task limits.
    const q = (await agentCallQuota(contact.id, limits, now)) ?? (await taskQuota(contact.id, limits))
    if (q) return { ...refusal(q, ctx, L.callbackCapped), ...(channel === 'voice' ? { end: true } : {}) }
    const at = callbackTime(a.when, now, await callsAnyHour(contact))
    if (!at) return { ok: false, say: L.callbackAskTime, error: 'bad_time', detail: { reason: 'bad_time', when: a.when } }
    if (!run) return { ok: false, error: 'no_run' }
    // "No, make it six": one call, at the time they said last.
    await runs.cancelTasks(contact.id, 'rebooked', 'call')
    await runs.scheduleTask({ runId: run.id, contactId: contact.id, kind: 'call', dueAt: at, reason: 'callback', createdBy: actor })
    // As a step's call does: its page and the KPIs read the promise there.
    if (call && job?.source_ref?.startsWith('workflow:')) await setCall(call.id, { outcome: 'callback', callback_at: at })
    return { ok: true, say: L.callback(spokenTime(at)), end: true, data: { callbackAt: at.toISOString() }, detail: { callbackAt: at.toISOString() } }
  },
}

const placeCallArgs = z.object({})
export const placeCall: ToolDef<typeof placeCallArgs> = {
  name: 'placeCall',
  description: 'Call them now, when they ask for a call on WhatsApp. The call goes out within a minute, inside calling hours (09:30 to 20:30 IST); outside them it waits for the next window.',
  channels: ['whatsapp', 'follow_up'],
  effect: 'call',
  args: placeCallArgs,
  inputSchema: { type: 'object', properties: {} },
  async run(ctx) {
    const { contact, now, limits, actor, run } = ctx
    if (!isEngaged(contact)) return refusal('not_engaged', ctx)
    if (contact.dnd_status === 'dnd') return refusal('dnd', ctx)
    const q = (await agentCallQuota(contact.id, limits, now)) ?? (await taskQuota(contact.id, limits))
    if (q) return refusal(q, ctx)
    if (!run) return refusal('no_run', ctx)
    const due = (await callsAnyHour(contact)) ? now : nextWindowTime(now)
    await runs.scheduleTask({ runId: run.id, contactId: contact.id, kind: 'call', dueAt: due, reason: 'requested', createdBy: actor })
    return { ok: true, data: { callAt: due.toISOString() }, detail: { dueAt: due.toISOString() } }
  },
}

const scheduleFollowUpArgs = z
  .object({
    when: z.string().trim().min(1).max(64).optional(),
    in_hours: z.number().min(0.25).max(720).optional(),
    instruction: s(500),
    reason: z.string().trim().max(120).optional(),
  })
  .refine(a => (a.when === undefined) !== (a.in_hours === undefined), { message: 'give exactly one of when or in_hours' })
export const scheduleFollowUp: ToolDef<typeof scheduleFollowUpArgs> = {
  name: 'scheduleFollowUp',
  description: 'Wake yourself later on WhatsApp with a note to yourself on what to do. Give exactly one of when or in_hours. At least 15 minutes ahead, at most 30 days.',
  channels: ALL,
  effect: 'write',
  args: scheduleFollowUpArgs,
  inputSchema: {
    type: 'object',
    properties: {
      when: { type: 'string', description: 'ISO 8601 date-time, e.g. 2026-11-25T17:00:00+05:30' },
      in_hours: { type: 'number', minimum: 0.25, maximum: 720, description: 'hours from now' },
      instruction: str('what to do when you wake up, written to yourself', 500),
      reason: str('a short label for the team', 120),
    },
    required: ['instruction'],
  },
  async run(ctx, a) {
    const { contact, now, limits, actor, run } = ctx
    const asked = a.when !== undefined ? new Date(a.when) : new Date(now.getTime() + (a.in_hours as number) * 3_600_000)
    const at = taskTime(asked, now, limits)
    if (!at) return refusal('bad_time', ctx)
    const q = await taskQuota(contact.id, limits)
    if (q) return refusal(q, ctx)
    if (!run) return refusal('no_run', ctx)
    await runs.scheduleTask({ runId: run.id, contactId: contact.id, kind: 'whatsapp_turn', dueAt: at, reason: a.reason ?? null, instruction: a.instruction, createdBy: actor })
    return { ok: true, data: { scheduledFor: at.toISOString() }, detail: { dueAt: at.toISOString() } }
  },
}
