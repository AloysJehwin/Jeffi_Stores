import { createHash } from 'node:crypto'
import { outreachPool } from '../db'
import type { TranscriptTurn } from '../turns'
import { redact, redactString } from './redact'
import type { LogLevel } from './types'

// A workflow call's trace in its run log (kind 'call'): dialling, ringing, each turn, silences and errors, tools and
// how it ended. Written as the events arrive, so the run page shows it live; `dedupe_key` makes retries and replays
// no-ops. Calls no workflow placed are skipped. Phone numbers are masked; no recording link is ever stored.

export type CallStage = 'dialing' | 'ringing' | 'answered' | 'turn' | 'activity' | 'tool' | 'ended' | 'dial_failed' | 'dial_unconfirmed' | 'redial' | 'stale'

export interface CallLine {
  stage: CallStage
  /** Unique within the call: a repeat is not written again. */
  key: string
  message: string
  level?: LogLevel
  at?: Date | string
  data?: Record<string, unknown>
}

/** The step a call was dialled from. */
export interface CallLink {
  runId: string
  nodeId: string
  seq: number
}

const MAX_DATA = 8000

/** Phone numbers in free text, including ones spoken in groups ("98765 43210"). Not for ids or timestamps. */
export function maskCallText(s: string): string {
  return redactString(s, { maskPhones: true }).replace(/\p{Nd}(?:[\s\-.()]{0,2}\p{Nd}){9,}/gu, m => `••••${m.replace(/\P{Nd}/gu, '').slice(-4)}`)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TEXT_KEYS = new Set(['text', 'detail', 'message', 'say', 'error', 'reason', 'providerReason', 'summary'])

function mask(value: unknown, depth = 0, freeText = false): unknown {
  if (typeof value === 'string') return UUID.test(value) ? value : freeText ? maskCallText(value) : redactString(value, { maskPhones: true })
  if (value === null || typeof value !== 'object' || depth > 6) return value
  if (Array.isArray(value)) return value.map(v => mask(v, depth + 1, freeText))
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mask(v, depth + 1, freeText || TEXT_KEYS.has(k) || k === 'args')]))
}

export const clock = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/** SET fragment for a call or message being linked to the run in `param`: its workflow and version, kept after retention deletes the run. */
export const runWorkflowSet = (param: string) =>
  `workflow_id = (SELECT workflow_id FROM workflow_runs WHERE id = ${param}), workflow_version_id = (SELECT version_id FROM workflow_runs WHERE id = ${param})`

export async function linkCallToStep(callId: string, link: CallLink): Promise<void> {
  try {
    await outreachPool().query(`UPDATE outreach_calls SET workflow_run_id = $2, workflow_node_id = $3, workflow_seq = $4, ${runWorkflowSet('$2')} WHERE id = $1`, [
      callId,
      link.runId,
      link.nodeId,
      link.seq,
    ])
  } catch (e) {
    console.warn(`[workflow] call ${callId} not linked to its step:`, (e as Error)?.message)
  }
}

/** A ring-back belongs to the same step as the call it replaces. */
export async function copyCallLink(newCallId: string, fromCallId: string): Promise<void> {
  try {
    await outreachPool().query(
      `UPDATE outreach_calls n SET workflow_run_id = o.workflow_run_id, workflow_node_id = o.workflow_node_id, workflow_seq = o.workflow_seq,
              workflow_id = o.workflow_id, workflow_version_id = o.workflow_version_id
         FROM outreach_calls o WHERE n.id = $1 AND o.id = $2 AND o.workflow_run_id IS NOT NULL`,
      [newCallId, fromCallId]
    )
  } catch (e) {
    console.warn(`[workflow] call ${newCallId} not linked to its step:`, (e as Error)?.message)
  }
}

/** Writes lines to the run that placed the call. Never throws: the call flow does not depend on its log. */
export async function appendCallLog(callId: string, lines: CallLine[]): Promise<void> {
  if (!lines.length) return
  try {
    const pool = outreachPool()
    const found = await pool.query(
      `SELECT c.workflow_run_id, c.workflow_node_id, c.workflow_seq, c.answered_at, r.workflow_id
         FROM outreach_calls c JOIN workflow_runs r ON r.id = c.workflow_run_id WHERE c.id = $1`,
      [callId]
    )
    const link = found.rows?.[0]
    if (!link?.workflow_run_id) return
    const answered = link.answered_at ? new Date(link.answered_at).getTime() : null
    const params: unknown[] = []
    const values = lines.map(l => {
      const at = l.at ? new Date(l.at) : new Date()
      const when = Number.isNaN(at.getTime()) ? new Date() : at
      const offsetS = answered == null || l.stage === 'dialing' || l.stage === 'ringing' ? null : Math.max(0, Math.round((when.getTime() - answered) / 1000))
      const head = { call: l.stage, callId, at: when.toISOString(), ...(offsetS == null ? {} : { offsetS }) }
      let data: Record<string, unknown> = { ...(mask(redact(l.data ?? {})) as Record<string, unknown>), ...head }
      if (JSON.stringify(data).length > MAX_DATA) data = { ...head, truncated: true }
      const message = `${offsetS == null ? '' : `[${clock(offsetS)}] `}${maskCallText(l.message)}`.slice(0, 1000)
      const base = params.length
      params.push(link.workflow_run_id, link.workflow_id, link.workflow_seq, link.workflow_node_id, l.level ?? 'info', 'call', message, JSON.stringify(data), new Date(), l.key.slice(0, 200))
      return `(${Array.from({ length: 10 }, (_, i) => `$${base + i + 1}`).join(', ')})`
    })
    await pool.query(
      `INSERT INTO workflow_run_logs (run_id, workflow_id, seq, node_id, level, kind, message, data, created_at, dedupe_key) VALUES ${values.join(', ')}
       ON CONFLICT (run_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
      params
    )
  } catch (e) {
    console.warn(`[workflow] call ${callId} log not written:`, (e as Error)?.message)
  }
}

// ── lines ──

export function turnLines(callId: string, turns: TranscriptTurn[]): CallLine[] {
  return turns.map(t => ({
    stage: 'turn',
    key: `turn:${callId}:${createHash('sha1').update(`${t.role}|${t.at ?? ''}|${t.text}`).digest('hex')}`,
    at: t.at,
    message: `${t.role === 'agent' ? 'Agent' : 'Caller'}: ${t.text}${t.interrupted ? ' (cut off: the caller spoke over it)' : ''}`,
    data: { role: t.role, text: t.text, ...(t.interrupted ? { interrupted: true } : {}) },
  }))
}

const ERRORS = new Set(['llm_error', 'llm_timeout', 'stt_error', 'tts_error', 'pipeline_error', 'tool_failed', 'failure'])
const WARNINGS = new Set(['silence', 'dead_air', 'empty_reply', 'voicemail', 'max_duration'])

const text = (v: unknown, max = 300): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)

function activityMessage(kind: string, i: Record<string, unknown>): string {
  const detail = text(i.detail) ?? text(i.reason)
  const why = detail ? `: ${detail}` : ''
  const secs = (v: unknown) => (typeof v === 'number' ? (Math.max(0, v) / 1000).toFixed(1) : '?')
  switch (kind) {
    case 'answer':
      return `${typeof i.soundMs === 'number' ? `First sound after ${secs(i.soundMs)} s, answered` : 'Answered'} after ${secs(i.waitMs)} s (hearing ${secs(i.hearMs)}, thinking ${secs(i.thinkMs)}, speaking ${secs(i.voiceMs)})`
    case 'silence':
      return i.step === 'goodbye' ? 'Still silent: the agent said goodbye' : `Silence${typeof i.afterS === 'number' ? ` for ${i.afterS}s` : ''}: the agent checked they are there`
    case 'dead_air':
      return i.step === 'no_reply' ? 'No reply was produced: apologised and ended' : 'Reply running late: played a filler'
    case 'empty_reply':
      return 'The language model answered without words: asked again'
    case 'llm_error':
      return `Language model error${why}`
    case 'llm_timeout':
      return 'Language model timed out'
    case 'stt_error':
      return `Speech-to-text error${why}`
    case 'tts_error':
      return `Text-to-speech error${why}`
    case 'pipeline_error':
      return `Audio pipeline error${why}`
    case 'tool_failed':
      return `Tool ${text(i.tool, 80) ?? '?'} did not answer${why}`
    case 'tool_started':
      return i.step === 'background' ? `Tool ${text(i.tool, 80) ?? '?'} started behind the talk` : `Tool ${text(i.tool, 80) ?? '?'} running: the caller is on hold`
    case 'tool_finished':
      return `Tool ${text(i.tool, 80) ?? '?'} ${i.detail === 'timeout' ? 'timed out' : i.detail === 'failed' ? 'failed' : 'finished'}${i.step === 'background' ? ' behind the talk' : ''}`
    case 'failure':
      return `The call is failing${why}`
    case 'voicemail':
      return `Voicemail detected${why}`
    case 'max_duration':
      return 'Time limit reached: wrapping up'
    case 'redial':
      return `Switching language: will ring back in ${text(i.language, 10) ?? 'another language'}`
    default:
      return `${kind}${why}`
  }
}

export function dialingLine(callId: string, phone: string, provider: string, language: string): CallLine {
  return { stage: 'dialing', key: `dialing:${callId}`, message: `Dialing ••••${phone.slice(-4)} via ${provider} (${language})`, data: { provider, language } }
}

/** `refused`: voice-service answered no, so nothing rang. Otherwise the call may still go through. */
export function dialFailureLine(callId: string, e: { message?: string; refused?: boolean; status?: number; detail?: Record<string, unknown> }): CallLine {
  const why = e.message || 'error'
  const provider = [e.detail?.providerStatus, e.detail?.providerCode, e.detail?.providerReason].filter(Boolean).join(' ')
  return e.refused
    ? { stage: 'dial_failed', key: `dial_failed:${callId}`, level: 'error', message: `Dial failed: ${why}${provider ? ` · provider: ${provider}` : ''}`, data: { ...(e.detail ?? {}), status: e.status, message: why } }
    : { stage: 'dial_unconfirmed', key: `dial_unconfirmed:${callId}`, level: 'warn', message: `Dial not confirmed: ${why} (the call may still go through)`, data: { message: why } }
}

export interface CallTool {
  tool: string
  args: unknown
  ok: boolean
  say?: string
  end?: boolean
  redialLanguage?: string
  error?: string
  durationMs: number
}

/** A tool the agent used on the line, and what came of it. */
export function toolLine(callId: string, t: CallTool, at: Date): CallLine {
  return {
    stage: 'tool',
    key: `tool:${callId}:${t.tool}:${at.getTime()}`,
    at,
    level: t.ok ? 'info' : 'warn',
    message: `Tool ${t.tool}: ${t.ok ? 'done' : `refused or failed${t.error ? ` (${t.error})` : ''}`}${t.end ? ', ends the call' : ''}`,
    data: Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined)),
  }
}

/** voice-service `activity` items: silences, errors and other things that happened on the line. */
export function activityLines(callId: string, items: unknown): CallLine[] {
  if (!Array.isArray(items)) return []
  return items.slice(0, 100).flatMap((raw): CallLine[] => {
    if (!raw || typeof raw !== 'object') return []
    const i = raw as Record<string, unknown>
    const kind = text(i.kind, 40)
    if (!kind) return []
    const at = text(i.at, 40)
    const took = kind === 'answer' ? Object.fromEntries(['soundMs', 'waitMs', 'hearMs', 'thinkMs', 'voiceMs'].map(k => [k, i[k]]).filter(([, v]) => typeof v === 'number')) : {}
    const extra = { reason: text(i.reason), detail: text(i.detail), tool: text(i.tool, 80), step: text(i.step, 40), language: text(i.language, 10) }
    return [{
      stage: 'activity',
      key: `act:${callId}:${kind}:${at ?? ''}:${extra.tool ?? extra.step ?? ''}`,
      at,
      level: ERRORS.has(kind) ? 'error' : WARNINGS.has(kind) ? 'warn' : 'info',
      message: activityMessage(kind, i),
      data: { kind, ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v)), ...took },
    }]
  })
}

export interface CallEnd {
  status: 'completed' | 'no_answer' | 'busy' | 'voicemail' | 'failed'
  reason?: string | null
  hangupBy?: string | null
  endReason?: string | null
  providerStatus?: string | null
  providerCode?: string | null
  providerReason?: string | null
  durationS?: number | null
  turns: number
  hasRecording: boolean
  outcome?: string | null
}

const END_HEAD: Record<CallEnd['status'], string> = { completed: 'Call ended', no_answer: 'No answer', busy: 'Line busy', voicemail: 'Reached voicemail', failed: 'Call failed' }
const WHO: Record<string, string> = { caller: 'the caller hung up', agent: 'the agent hung up', system: 'ended by the system', operator: 'ended by an operator' }

export function endLine(callId: string, e: CallEnd, at: Date): CallLine {
  const why = e.endReason ?? (e.reason && e.reason !== e.status ? e.reason : null)
  const provider = [e.providerStatus, e.providerCode, e.providerReason].filter(Boolean).join(' ')
  const parts = [
    `${END_HEAD[e.status]}${e.durationS ? ` after ${clock(e.durationS)}` : ''}`,
    e.hangupBy ? WHO[e.hangupBy] : null,
    why ? `reason: ${why}` : null,
    provider ? `provider: ${provider}` : null,
  ]
  return {
    stage: 'ended',
    key: `ended:${callId}`,
    at,
    level: e.status === 'failed' ? 'error' : e.status === 'completed' ? 'info' : 'warn',
    message: parts.filter(Boolean).join(' · '),
    data: Object.fromEntries(Object.entries(e).filter(([, v]) => v !== null && v !== undefined && v !== '')),
  }
}
