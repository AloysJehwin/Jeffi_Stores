import { randomUUID } from 'crypto'
import { outreachPool } from './db'
import { onDndList } from './dnd-checked'
import { recordEvent } from './events'
import { getProgramState, WINDOW_MAX, WINDOW_MIN } from './program-state'
import { isTestNumber } from './reach'
import { readVoiceSettings } from './session'
import { nextAttemptAt, InvalidTransitionError, transition } from './state'
import { placeCall, voiceServiceUrl, VoiceServiceError } from './voice-client'
import { appendCallLog, copyCallLink, dialFailureLine, dialingLine } from './workflows/call-log'
import type { OutreachContact, OutreachProgramState } from './types'

// Call plumbing shared by the workflow dialler (agent/runtime.ts), call-events and the admin's call-now: the calling
// window, placing and re-dialling, retries and the stale-call sweep. Compliance is enforced there, not only defaulted.

const IST_MS = 330 * 60_000
const DAY_MS = 86_400_000

const toMin = (hhmm: string) => {
  const [h, m] = String(hhmm).slice(0, 5).split(':').map(Number)
  return h * 60 + m
}
export const istMinutes = (d: Date) => Math.floor(((d.getTime() + IST_MS) % DAY_MS) / 60_000)

/** The instant `minute` minutes after IST midnight of `at`'s IST day, plus `days`. */
function istDayAt(at: Date, minute: number, days = 0): Date {
  const shifted = at.getTime() + IST_MS
  const midnight = shifted - (shifted % DAY_MS)
  return new Date(midnight + days * DAY_MS + minute * 60_000 - IST_MS)
}

export interface Window {
  start: string
  end: string
}
export const HARD_WINDOW: Window = { start: WINDOW_MIN, end: WINDOW_MAX }

/** The program's window clipped to the compliance bounds. */
export function effectiveWindow(state?: Pick<OutreachProgramState, 'window_start' | 'window_end'> | null): { start: number; end: number } {
  const start = Math.max(toMin(state?.window_start ?? WINDOW_MIN), toMin(WINDOW_MIN))
  const end = Math.min(toMin(state?.window_end ?? WINDOW_MAX), toMin(WINDOW_MAX))
  return { start, end }
}

export function inCallingWindow(at: Date, state?: Pick<OutreachProgramState, 'window_start' | 'window_end'> | null): boolean {
  const { start, end } = effectiveWindow(state)
  const m = istMinutes(at)
  return m >= start && m < end
}

/** `at` when it falls inside the window, else the next window opening. */
export function nextWindowTime(at: Date, state?: Pick<OutreachProgramState, 'window_start' | 'window_end'> | null): Date {
  if (inCallingWindow(at, state)) return at
  const { start } = effectiveWindow(state)
  return istMinutes(at) < start ? istDayAt(at, start) : istDayAt(at, start, 1)
}

export const istMidnight = (at: Date) => istDayAt(at, 0)

/** After an attempt that went nowhere: no_answer with the next try in RETRY_AFTER_HOURS (inside the window), or failed. */
export async function retryOrFail(
  contact: Pick<OutreachContact, 'id' | 'attempts'>,
  now: Date,
  opts: { actor: string; callId?: string | null; reason: string }
): Promise<'no_answer' | 'failed' | null> {
  const next = nextAttemptAt('no_answer', contact.attempts, now)
  try {
    if (next) {
      await transition(contact, 'no_answer', { actor: opts.actor, callId: opts.callId, data: { reason: opts.reason }, set: { next_attempt_at: nextWindowTime(next) } })
      return 'no_answer'
    }
    await transition(contact, 'failed', { actor: opts.actor, callId: opts.callId, data: { reason: opts.reason, attempts: contact.attempts } })
    return 'failed'
  } catch (e) {
    if (e instanceof InvalidTransitionError) return null
    throw e
  }
}

export interface DialOptions {
  language: string
  actor: string
  from: string
  provider: string
  test?: boolean
}

export async function place(contact: OutreachContact, callId: string, opts: DialOptions, revert: boolean): Promise<{ callId: string; providerCallId: string }> {
  const pool = outreachPool()
  try {
    const r = await placeCall({ callId, to: contact.phone, from: opts.from, language: opts.language })
    await pool.query(
      `UPDATE outreach_calls SET provider_call_id = COALESCE(provider_call_id, $2), started_at = COALESCE(started_at, now()) WHERE id = $1`,
      [callId, r.providerCallId]
    )
    await recordEvent(contact.id, 'call_placed', { callId, actor: opts.actor, data: { language: opts.language, test: !!opts.test, provider: opts.provider } })
    return { callId, providerCallId: r.providerCallId }
  } catch (e) {
    const err = e instanceof VoiceServiceError ? e : new VoiceServiceError((e as Error)?.message || 'error', 0)
    if (err.refused) {
      // voice-service refused, so nothing rang: not an attempt.
      await pool.query(`UPDATE outreach_calls SET status = 'failed', ended_at = now(), error = $2 WHERE id = $1 AND ended_at IS NULL`, [
        callId,
        `dial_failed: ${err.message}`.slice(0, 500),
      ])
      await recordEvent(contact.id, 'dial_failed', { callId, actor: opts.actor, data: { status: err.status, error: err.message, ...err.detail } })
      if (revert) {
        await transition(contact, 'queued', {
          actor: opts.actor,
          callId,
          data: { reason: 'dial_failed' },
          set: { attempts: contact.attempts, next_attempt_at: new Date(Date.now() + 10 * 60_000) },
        }).catch(() => {})
      }
    } else {
      // No answer from voice-service: the call may still ring. Its events, or the stale sweep, settle it.
      await recordEvent(contact.id, 'dial_unconfirmed', { callId, actor: opts.actor, data: { error: err.message } })
    }
    throw err
  }
}

/** Dials a contact: a call row, the move to `calling` (one more attempt), then voice-service. */
export async function dialContact(contact: OutreachContact, opts: DialOptions): Promise<{ callId: string; providerCallId: string }> {
  const pool = outreachPool()
  const callId = randomUUID()
  await pool.query(`INSERT INTO outreach_calls (id, contact_id, provider, language, status) VALUES ($1, $2, $3, $4, 'queued')`, [
    callId,
    contact.id,
    opts.provider,
    opts.language,
  ])
  try {
    await transition(contact, 'calling', {
      actor: opts.actor,
      callId,
      data: { language: opts.language, test: !!opts.test },
      set: { attempts: contact.attempts + 1, last_call_id: callId, next_attempt_at: null },
    })
  } catch (e) {
    await pool.query(`DELETE FROM outreach_calls WHERE id = $1`, [callId]).catch(() => {})
    throw e
  }
  return place(contact, callId, opts, true)
}

/** The ring-back after switchLanguage: same conversation, so no status move and no extra attempt. */
export async function redialContact(contact: OutreachContact, opts: DialOptions & { fromCallId: string }): Promise<{ callId: string; providerCallId: string }> {
  const pool = outreachPool()
  const callId = randomUUID()
  await pool.query(`INSERT INTO outreach_calls (id, contact_id, provider, language, status) VALUES ($1, $2, $3, $4, 'queued')`, [
    callId,
    contact.id,
    opts.provider,
    opts.language,
  ])
  await copyCallLink(callId, opts.fromCallId)
  await pool.query(`UPDATE outreach_contacts SET last_call_id = $2, language = $3, updated_at = now() WHERE id = $1`, [contact.id, callId, opts.language])
  await recordEvent(contact.id, 'redial', { callId, actor: opts.actor, data: { fromCallId: opts.fromCallId, language: opts.language } })
  await appendCallLog(callId, [dialingLine(callId, contact.phone, opts.provider, opts.language)])
  try {
    return await place(contact, callId, opts, false)
  } catch (e) {
    await appendCallLog(callId, [dialFailureLine(callId, e as VoiceServiceError)])
    throw e
  }
}

/** Calls with no terminal event long after they should have ended: failed, and the contact back on the retry path. */
export async function sweepStaleCalls(now: Date): Promise<number> {
  const pool = outreachPool()
  const r = await pool.query(
    `UPDATE outreach_calls SET status = 'failed', ended_at = $1, error = COALESCE(error, 'stale: no terminal event')
      WHERE ended_at IS NULL
        AND ((answered_at IS NULL AND created_at < $1::timestamptz - interval '20 minutes')
          OR (answered_at IS NOT NULL AND answered_at < $1::timestamptz - interval '40 minutes'))
      RETURNING id, contact_id, answered_at, workflow_run_id`,
    [now]
  )
  for (const row of r.rows as { id: string; contact_id: string; answered_at: string | null; workflow_run_id: string | null }[]) {
    await recordEvent(row.contact_id, 'call_stale', { callId: row.id, actor: 'worker' })
    await appendCallLog(row.id, [{ stage: 'stale', key: `stale:${row.id}`, level: 'error', message: 'No result ever came back from the voice service: marked failed' }])
    const c = await pool.query(`SELECT id, status, attempts, last_call_id FROM outreach_contacts WHERE id = $1`, [row.contact_id])
    const contact = c.rows[0]
    if (contact?.status === 'calling' && contact.last_call_id === row.id) {
      await retryOrFail(contact, now, { actor: 'worker', callId: row.id, reason: 'stale' })
    }
    // A workflow step waiting on this call ends with it, same event as a real error end (a late real one dedupes against it).
    await import('./workflows/engine')
      .then(m => m.emitWorkflowEvent({ kind: 'call.ended', subjectType: 'contact', subjectId: row.contact_id, data: { callId: row.id, ...(row.workflow_run_id ? { runId: row.workflow_run_id } : {}), answered: !!row.answered_at, outcome: null, status: 'failed', endReason: 'stale' }, dedupeKey: `call:${row.id}:error` }))
      .catch(() => {})
  }
  return r.rows.length
}

export async function callCounts(program: string, now: Date): Promise<{ today: number; active: number }> {
  const r = await outreachPool().query(
    `SELECT count(*) FILTER (WHERE c.created_at >= $2 AND (c.error IS NULL OR c.error NOT LIKE 'dial_failed%'))::int AS today,
            count(*) FILTER (WHERE c.ended_at IS NULL)::int AS active
       FROM outreach_calls c JOIN outreach_contacts k ON k.id = c.contact_id
      WHERE k.program = $1`,
    [program, istMidnight(now)]
  )
  return { today: r.rows[0]?.today ?? 0, active: r.rows[0]?.active ?? 0 }
}

export interface WorkerRun {
  swept: number
}

export class CallNowError extends Error {
  constructor(message: string, public status: number) {
    super(message)
    this.name = 'CallNowError'
  }
}

const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

/**
 * An admin rings one lead now: the dialler's compliance checks for this contact (window, DND, suppression, opt-out,
 * test mode, concurrency), without its schedule or daily cap. It counts as an attempt.
 */
export async function callContactNow(contactId: string, actor: string, now: Date = new Date()): Promise<{ callId: string }> {
  if (!voiceServiceUrl()) throw new CallNowError('voice-service is not configured (VOICE_SERVICE_URL)', 503)
  const pool = outreachPool()
  const contact = (await pool.query(`SELECT * FROM outreach_contacts WHERE id = $1`, [contactId])).rows[0] as OutreachContact | undefined
  if (!contact) throw new CallNowError('Contact not found', 404)
  if (!['queued', 'no_answer', 'callback'].includes(contact.status)) throw new CallNowError(`A contact in status ${contact.status.replace(/_/g, ' ')} cannot be called; requeue it first`, 409)
  if (contact.opted_out_at) throw new CallNowError('This contact opted out', 409)
  if (await onDndList(contact)) throw new CallNowError('This number is on the DND registry, so it cannot be called', 409)
  if ((await pool.query(`SELECT 1 FROM outreach_suppressions WHERE phone = $1`, [contact.phone])).rows.length) {
    throw new CallNowError('This number is on the suppression list', 409)
  }
  if (contact.last_call_id && (await pool.query(`SELECT 1 FROM outreach_calls WHERE id = $1 AND ended_at IS NULL`, [contact.last_call_id])).rows.length) {
    throw new CallNowError('A call to this contact is already in progress', 409)
  }
  const state = await getProgramState(contact.program)
  if (!inCallingWindow(now, state) && !isTestNumber(state, contact.phone)) {
    const w = effectiveWindow(state)
    throw new CallNowError(`Calls go out only between ${hhmm(w.start)} and ${hhmm(w.end)} IST`, 409)
  }
  const { provider, settings } = await readVoiceSettings()
  const testMode = provider === 'twilio_test'
  if (testMode && ![...(state.test_numbers ?? []), ...settings.testNumbers].includes(contact.phone)) {
    throw new CallNowError("Calls go through the Twilio test line, which only rings the program's test numbers", 409)
  }
  if (!testMode && contact.dnd_status !== 'clear') throw new CallNowError("This number's DND status has not been checked yet", 409)
  const { active } = await callCounts(contact.program, now)
  if (active >= state.concurrency) throw new CallNowError(`All ${state.concurrency} call slots are busy; try again in a minute`, 409)
  const from = testMode ? settings.twilioTest.from : settings.exotel.callerId
  try {
    const r = await dialContact(contact, { language: contact.language ?? 'en', actor, from, provider, test: testMode })
    await recordEvent(contact.id, 'call_now', { callId: r.callId, actor })
    return { callId: r.callId }
  } catch (e) {
    if (e instanceof VoiceServiceError) throw new CallNowError(e.message, e.status === 503 ? 503 : 502)
    throw e
  }
}

/**
 * The cron's call housekeeping. Lists are no longer dialled from here: workflows (executions) place their own calls
 * through the runtime's dialler, and call-events retries what they placed. Only the stale-call sweep remains.
 */
export async function runOutreachWorker(now: Date = new Date()): Promise<WorkerRun> {
  return { swept: await sweepStaleCalls(now) }
}
