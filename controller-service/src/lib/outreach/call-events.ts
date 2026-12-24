import { translateMany } from '@/lib/support/translate'
import { outreachPool } from './db'
import { recordEvent } from './events'
import { getProgramState } from './program-state'
import { getProgram } from './programs/_registry'
import { isTestNumber } from './reach'
import { asLanguage, isLanguage } from './prompt'
import { hungUpOnStop } from './last-words'
import { readVoiceSettings } from './session'
import { applyOptOut } from './tools'
import { normalizeTurns, type TranscriptTurn } from './turns'
import { onCallEnded } from './agent/runtime'
import { recordCallUsage } from './call-usage'
import { sanitizeCallMetrics } from './call-metrics'
import { activityLines, appendCallLog, endLine, turnLines, type CallEnd } from './workflows/call-log'
import { inCallingWindow, redialContact, retryOrFail } from './worker'
import type { CallOutcome, CallStatus, OutreachCall, OutreachContact, OutreachEvent } from './types'

// POST /api/internal/outreach/calls/{callId}/events (plan §8; shapes per voice-service's controller.py and calls.py).
// ringing / answered move the call row; transcript batches append; exactly one terminal event (no_answer, busy,
// voicemail, ended, error) closes it, and a repeat is acknowledged and ignored. `activity` (silences, errors) only goes
// to the run log, as does everything else for a workflow's call (workflows/call-log.ts). Then the contact: a call that went
// nowhere goes back on the retry path (no_answer in 4h, failed after the 3rd attempt), an engaged one keeps its
// status, and `ended` with redialLanguage rings back in that language.

export const EVENT_TYPES = ['ringing', 'answered', 'no_answer', 'busy', 'voicemail', 'transcript', 'activity', 'ended', 'error'] as const
export type CallEventType = (typeof EVENT_TYPES)[number]
const TERMINAL: Record<string, CallStatus> = { no_answer: 'no_answer', busy: 'busy', voicemail: 'voicemail', ended: 'completed', error: 'failed' }
const ENGAGED = new Set(['interested', 'building', 'preview_sent', 'published', 'claimed'])
const MAX_REDIALS_PER_HOUR = 2
const LAST_WORDS_MS = 4000 // voice-service gives an event 5 s

export { normalizeTurns, type TranscriptTurn }

export const RECORDING_KEY = /^(?:[A-Za-z0-9._-]+\/)*outreach\/recordings\/[0-9a-f-]{36}\.(mp3|ogg|opus|wav|m4a)$/

/** A short-lived signed URL for the call's recording (platform bucket), or null. */
export async function recordingUrl(key: string | null | undefined): Promise<string | null> {
  if (!key || !RECORDING_KEY.test(key)) return null
  try {
    const { presignPlatformObjectGet } = await import('@/lib/shared/s3')
    return await presignPlatformObjectGet(key, 15 * 60)
  } catch {
    return null
  }
}

export interface CallDetail {
  call: Omit<OutreachCall, 'provider_call_id' | 'recording_key'> & { transcript: TranscriptTurn[]; has_recording: boolean }
  recordingUrl: string | null
  events: OutreachEvent[]
}

export interface CallTranslation {
  to: 'en'
  turns: Array<string | null>
  at: string
}

/** English text per transcript turn, cached on the row until the turn count changes; null = call not found. */
export async function translateCallTranscript(callId: string): Promise<CallTranslation | null> {
  const pool = outreachPool()
  const r = await pool.query(`SELECT language, transcript, transcript_translation FROM outreach_calls WHERE id = $1`, [callId])
  const row = r.rows[0]
  if (!row) return null
  const texts = normalizeTurns(row.transcript).map(t => t.text)
  const cached = row.transcript_translation
  if (cached?.to === 'en' && cached.count === texts.length && Array.isArray(cached.turns)) return { to: 'en', turns: cached.turns, at: cached.at }
  if (!texts.length || !row.language || row.language === 'en') return { to: 'en', turns: texts, at: new Date().toISOString() }
  const turns = await translateMany(texts, 'en', row.language)
  const at = new Date().toISOString()
  if (turns.every(t => t == null)) return { to: 'en', turns, at } // gateway failed: don't cache
  await pool.query(`UPDATE outreach_calls SET transcript_translation = $2::jsonb WHERE id = $1`, [callId, JSON.stringify({ to: 'en', count: texts.length, turns, at })])
  return { to: 'en', turns, at }
}

/** The admin call panel: the row minus provider internals, a signed recording URL, and the call's events. */
export async function getCallDetail(callId: string): Promise<CallDetail | null> {
  const pool = outreachPool()
  const r = await pool.query(`SELECT * FROM outreach_calls WHERE id = $1`, [callId])
  const row = r.rows[0] as OutreachCall | undefined
  if (!row) return null
  const ev = await pool.query(`SELECT * FROM outreach_events WHERE contact_id = $1 AND call_id = $2 ORDER BY id`, [row.contact_id, callId])
  const { provider_call_id: _pid, recording_key, ...rest } = row
  return {
    call: { ...rest, transcript: normalizeTurns(row.transcript), has_recording: !!recording_key },
    recordingUrl: await recordingUrl(recording_key),
    events: ev.rows,
  }
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null)
const str = (v: unknown, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

function eventTime(at: unknown, now: Date): Date {
  const t = typeof at === 'string' ? new Date(at) : null
  // Clock skew guard: an `at` far from now is not trusted.
  return t && !Number.isNaN(t.getTime()) && Math.abs(t.getTime() - now.getTime()) < 6 * 3600_000 ? t : now
}

export interface CallEventInput {
  type: string
  at?: unknown
  data?: unknown
}

export interface CallEventResult {
  status: number
  body: Record<string, unknown>
}

export async function handleCallEvent(callId: string, input: CallEventInput, now: Date = new Date()): Promise<CallEventResult> {
  const type = input.type as CallEventType
  if (!EVENT_TYPES.includes(type)) return { status: 400, body: { error: `Unknown event type: ${String(input.type)}` } }
  const data = input.data && typeof input.data === 'object' && !Array.isArray(input.data) ? (input.data as Record<string, unknown>) : {}
  const at = eventTime(input.at, now)
  const pool = outreachPool()
  const found = await pool.query(`SELECT id, contact_id, ended_at FROM outreach_calls WHERE id = $1`, [callId])
  const row = found.rows[0] as Pick<OutreachCall, 'id' | 'contact_id' | 'ended_at'> | undefined
  if (!row) return { status: 404, body: { error: 'Unknown call' } }

  if (type === 'transcript') {
    const turns = normalizeTurns(data.turns, 200)
    if (turns.length) {
      // A resent batch adds nothing: a turn is known by who, when and what.
      await pool.query(
        `UPDATE outreach_calls SET transcript = COALESCE(transcript, '[]'::jsonb) || COALESCE((
           SELECT jsonb_agg(t ORDER BY n) FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS new_turns(t, n)
            WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(transcript, '[]'::jsonb)) AS kept(k)
                               WHERE k->>'role' = t->>'role' AND k->>'at' = t->>'at' AND k->>'text' = t->>'text')), '[]'::jsonb)
          WHERE id = $1 AND ended_at IS NULL`,
        [callId, JSON.stringify(turns)]
      )
      await appendCallLog(callId, turnLines(callId, turns))
    }
    return { status: 200, body: { ok: true, turns: turns.length } }
  }

  if (type === 'activity') {
    const lines = activityLines(callId, data.items)
    await appendCallLog(callId, lines)
    return { status: 200, body: { ok: true, items: lines.length } }
  }

  if (type === 'ringing') {
    await pool.query(
      `UPDATE outreach_calls SET status = CASE WHEN status = 'queued' THEN 'ringing' ELSE status END,
              provider = COALESCE($2, provider), provider_call_id = COALESCE(provider_call_id, $3), started_at = COALESCE(started_at, $4)
        WHERE id = $1 AND ended_at IS NULL`,
      [callId, str(data.provider, 40), str(data.providerCallId, 200), at]
    )
    await recordEvent(row.contact_id, 'call_ringing', { callId, actor: 'voice' })
    await appendCallLog(callId, [{ stage: 'ringing', key: `ringing:${callId}`, at, message: 'Ringing' }])
    return { status: 200, body: { ok: true } }
  }

  if (type === 'answered') {
    await pool.query(
      `UPDATE outreach_calls SET status = CASE WHEN status IN ('queued', 'ringing') THEN 'in_progress' ELSE status END,
              answered_at = COALESCE(answered_at, $2), started_at = COALESCE(started_at, $2)
        WHERE id = $1 AND ended_at IS NULL`,
      [callId, at]
    )
    await recordEvent(row.contact_id, 'call_answered', { callId, actor: 'voice' })
    await appendCallLog(callId, [{ stage: 'answered', key: `answered:${callId}`, at, message: 'Answered' }])
    return { status: 200, body: { ok: true } }
  }

  // Terminal: the first one wins.
  const transcript = normalizeTurns(data.transcript)
  const reason = str(data.reason)
  const redial = type === 'ended' ? str(data.redialLanguage, 10) : null
  const metrics = sanitizeCallMetrics(data.metrics)
  const upd = await pool.query(
    `UPDATE outreach_calls SET status = $2, ended_at = $3, duration_s = COALESCE($4, duration_s),
            transcript = CASE WHEN jsonb_array_length($5::jsonb) > 0 THEN $5::jsonb ELSE transcript END,
            recording_key = COALESCE($6, recording_key), error = CASE WHEN $2 = 'failed' THEN COALESCE($7, error, 'error') ELSE error END,
            metrics = COALESCE($8::jsonb, metrics)
      WHERE id = $1 AND ended_at IS NULL RETURNING *`,
    [callId, TERMINAL[type], at, num(data.durationS), JSON.stringify(transcript), str(data.recordingKey, 300), reason, metrics ? JSON.stringify(metrics) : null]
  )
  const call = upd.rows[0] as OutreachCall | undefined
  const why = Object.fromEntries(
    (['hangupBy', 'endReason', 'providerCode', 'providerReason'] as const).flatMap(k => {
      const v = str(data[k], 200)
      return v ? [[k, v]] : []
    })
  ) as Pick<CallEnd, 'hangupBy' | 'endReason' | 'providerCode' | 'providerReason'>
  // Before the duplicate check and the workflow event: a replay only adds what is missing (turns that landed late).
  const ending: CallEnd = {
    status: TERMINAL[type] as CallEnd['status'],
    reason,
    ...why,
    providerStatus: str(data.providerStatus, 20),
    durationS: num(data.durationS),
    turns: transcript.length,
    hasRecording: !!(call?.recording_key ?? str(data.recordingKey, 300)),
    outcome: call?.outcome ?? null,
  }
  await appendCallLog(callId, [...turnLines(callId, transcript), endLine(callId, ending, at)])
  if (!call) return { status: 200, body: { ok: true, duplicate: true } }
  const aiCostPaise = await recordCallUsage(call, data.usage, transcript.filter(t => t.role === 'caller').length).catch(e => {
    console.warn(`[outreach] call ${callId} usage not priced:`, (e as Error)?.message)
    return null
  })
  await recordEvent(row.contact_id, `call_${type}`, {
    callId,
    actor: 'voice',
    data: {
      durationS: num(data.durationS),
      durationSource: str(data.durationSource, 20),
      providerStatus: str(data.providerStatus, 20),
      ...why,
      reason,
      turns: transcript.length,
      recording: !!call.recording_key,
      ...(aiCostPaise != null ? { aiCostPaise } : {}),
      ...(redial ? { redialLanguage: redial } : {}),
    },
  })
  const redialed = await settleContact(call, type, redial, now)
  // A lead's call on their Team WhatsApp timeline (refreshed when its flags land); never an error here.
  void import('@controller/lib/team-whatsapp/timeline').then(m => m.recordCallEntry(callId)).catch(() => {})
  // A language ring-back continues the same conversation, so nothing follows up yet.
  if (!redialed) {
    try {
      await onCallEnded(callId, type, now)
    } catch (e) {
      console.error('[outreach] onCallEnded failed:', (e as Error)?.message)
    }
    // A workflow's call node waits for this; fire and forget, never an error here.
    void import('./workflows/engine')
      .then(m => m.emitWorkflowEvent({ kind: 'call.ended', subjectType: 'contact', subjectId: row.contact_id, data: { callId, ...(call.workflow_run_id ? { runId: call.workflow_run_id } : {}), answered: !!call.answered_at && type !== 'voicemail', outcome: call.outcome ?? null, status: TERMINAL[type], ...(why.hangupBy ? { hangupBy: why.hangupBy } : {}), ...(why.endReason ? { endReason: why.endReason } : {}) }, dedupeKey: `call:${callId}:${type}` }))
      .catch(() => {})
  }
  return { status: 200, body: { ok: true } }
}

async function setOutcome(callId: string, outcome: CallOutcome) {
  await outreachPool().query(`UPDATE outreach_calls SET outcome = COALESCE(outcome, $2) WHERE id = $1`, [callId, outcome])
}

async function recentRedials(contactId: string, now: Date): Promise<number> {
  const r = await outreachPool().query(
    `SELECT count(*)::int AS n FROM outreach_events WHERE contact_id = $1 AND kind = 'redial' AND created_at > $2`,
    [contactId, new Date(now.getTime() - 3600_000)]
  )
  return r.rows[0]?.n ?? 0
}

async function tryRedial(contact: OutreachContact, call: OutreachCall, language: string, now: Date): Promise<boolean> {
  if (!isLanguage(language) || contact.opted_out_at || ['opted_out', 'suppressed', 'dnd'].includes(contact.status)) return false
  const state = await getProgramState(getProgram(contact.program) ? contact.program : 'showcase-offer').catch(() => null)
  if (!inCallingWindow(now, state) && !isTestNumber(state, contact.phone)) return false
  const sup = await outreachPool().query(`SELECT 1 FROM outreach_suppressions WHERE phone = $1`, [contact.phone])
  if (sup.rows.length) return false
  if ((await recentRedials(contact.id, now)) >= MAX_REDIALS_PER_HOUR) return false
  const { provider, settings } = await readVoiceSettings()
  const testMode = provider === 'twilio_test'
  if (testMode && !(state?.test_numbers ?? []).includes(contact.phone)) return false
  try {
    const next = await redialContact(contact, {
      language: asLanguage(language),
      actor: 'voice',
      from: testMode ? settings.twilioTest.from : settings.exotel.callerId,
      provider,
      test: testMode,
      fromCallId: call.id,
    })
    // A workflow step waiting on this call waits on the ring-back instead.
    await import('./workflows/engine').then(m => m.followRingBack(contact.id, call.id, next.callId)).catch(() => {})
    await appendCallLog(call.id, [{ stage: 'redial', key: `redial:${call.id}`, message: `Ringing back in ${language} as a new call`, data: { language, newCallId: next.callId } }])
    return true
  } catch {
    return false
  }
}

/** Opts out someone who hung up on "don't call me again". Waits LAST_WORDS_MS for the answer; one that comes later still counts. */
async function optOutOnLastWords(call: OutreachCall, contact: OutreachContact, now: Date): Promise<boolean> {
  const read = async () => {
    if (!(await hungUpOnStop(normalizeTurns(call.transcript)))) return false
    await applyOptOut(contact, call.id, now)
    await appendCallLog(call.id, [{ stage: 'activity', key: `stop:${call.id}`, message: 'Hung up asking not to be called again: opted out' }])
    return true
  }
  const stopped = read().catch(e => {
    console.warn(`[outreach] the last words of call ${call.id} were not read:`, (e as Error)?.message)
    return false
  })
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<false>(res => (timer = setTimeout(() => res(false), LAST_WORDS_MS)))
  return Promise.race([stopped, late]).finally(() => clearTimeout(timer))
}

/** The contact after a terminal event. Only the contact's latest call may move it. */
async function settleContact(call: OutreachCall, type: CallEventType, redial: string | null, now: Date): Promise<boolean> {
  const r = await outreachPool().query(`SELECT * FROM outreach_contacts WHERE id = $1`, [call.contact_id])
  const contact = r.rows[0] as OutreachContact | undefined
  if (!contact) return false
  if (contact.status !== 'opted_out' && contact.status !== 'suppressed') {
    if (call.outcome === 'opted_out') {
      await applyOptOut(contact, call.id, now)
      return false
    }
    if ((type === 'ended' || type === 'error') && (await optOutOnLastWords(call, contact, now))) {
      call.outcome = 'opted_out'
      return false
    }
  }
  if (contact.last_call_id && contact.last_call_id !== call.id) return false
  if (redial && (await tryRedial(contact, call, redial, now))) return true
  if (contact.status === 'calling') {
    if (type === 'ended') await setOutcome(call.id, 'incomplete')
    await retryOrFail(contact, now, { actor: 'voice', callId: call.id, reason: type === 'ended' ? 'incomplete' : type })
    return false
  }
  if (type === 'ended' && ENGAGED.has(contact.status)) {
    await setOutcome(call.id, contact.status === 'published' || contact.status === 'claimed' ? 'published' : 'interested')
  } else if (type === 'ended' && call.workflow_run_id) {
    // A workflow's call leaves the contact's status alone (state.ts), so its agent's tools say how it went.
    const moved = await outcomeFromTools(contact.id, call.id)
    if (moved) await setOutcome(call.id, moved)
  }
  return false
}

/** A site made live on the call, else a preview started (or a publish queued): what the agent's successful tools show. */
async function outcomeFromTools(contactId: string, callId: string): Promise<CallOutcome | null> {
  const r = await outreachPool().query(
    `SELECT data->>'tool' AS tool, (data->'detail'->>'queued') = 'true' AS queued, data ? 'custom' AS canvas FROM outreach_events
      WHERE contact_id = $1 AND call_id = $2 AND kind = 'tool_call' AND data->>'ok' = 'true' AND data->>'tool' IN ('startPreview', 'publishSite') ORDER BY id`,
    [contactId, callId]
  )
  const rows = r.rows as { tool: string; queued: boolean | null; canvas: boolean }[]
  const publishes = rows.filter(x => x.tool === 'publishSite')
  // A canvas step's own row never says "queued"; the publish it ran left one that does.
  const last = publishes.filter(x => !x.canvas).pop() ?? publishes.pop()
  if (last && !last.queued) return 'published'
  return rows.length ? 'interested' : null
}
