// Conversation timing that voice-service measures from the call audio (agent playback, caller speech), sent with the
// terminal call event as data.metrics and kept on outreach_calls.metrics. Milliseconds; the KPI views read it.

export interface CallMetrics {
  /** Agent audio played. */
  agentTalkMs: number
  /** Caller speech, from the voice activity detector. */
  callerTalkMs: number
  /** Longest agent stretch with no caller speech in between. */
  longestMonologueMs: number
  /** Gaps measured from the caller finishing to the agent starting. */
  replyCount: number
  replyP50Ms: number | null
  replyP90Ms: number | null
  /** The agent started while the caller was still speaking and both went on for 300 ms or more. */
  overTalks: number
  /** From the pick-up to the greeting's first audio. Optional, like the next: older calls carry neither. */
  greetingDelayMs?: number | null
  /** From the end of their hello to the same; null when they said nothing before the greeting. */
  helloReplyMs?: number | null
}

const CAP_MS = 6 * 3600_000
const MAX_COUNT = 10_000

const ms = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.round(v), CAP_MS) : null)
const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.round(v), MAX_COUNT) : null)

/** The metrics object from a terminal event, numbers only; null when it carries none. */
export function sanitizeCallMetrics(raw: unknown): CallMetrics | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  const agentTalkMs = ms(o.agentTalkMs)
  const callerTalkMs = ms(o.callerTalkMs)
  if (agentTalkMs == null && callerTalkMs == null) return null
  return {
    agentTalkMs: agentTalkMs ?? 0,
    callerTalkMs: callerTalkMs ?? 0,
    longestMonologueMs: ms(o.longestMonologueMs) ?? 0,
    replyCount: n(o.replyCount) ?? 0,
    replyP50Ms: ms(o.replyP50Ms),
    replyP90Ms: ms(o.replyP90Ms),
    overTalks: n(o.overTalks) ?? 0,
    greetingDelayMs: ms(o.greetingDelayMs),
    helloReplyMs: ms(o.helloReplyMs),
  }
}
