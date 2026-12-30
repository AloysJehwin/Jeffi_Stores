import { costOfUnits, type Capability, type UnitType, type UsageUnits } from '@/lib/ai/billing'
import { outreachPool } from './db'

// What a call spent on AI: voice-service reports Claude tokens, speech-to-text seconds and text-to-speech characters
// with the terminal event (calls.py usage_report). It is priced at our cost from ai_price_list, stored on the call,
// added to the contact's agent run (spend and turns, like a WhatsApp turn) and logged to ai_usage (feature
// outreach_call) so Billing → Profitability sees it. Telephony is separate: costs/call-prices.ts fills cost_paise.
// A Gemini Live call reports its gateway units instead (`live`, infra/docs/plans/AI_GATEWAY_REALTIME.md "Metering live sessions").

export interface LiveUnit {
  capability: 'text' | 'audio'
  type: UnitType
  qty: number
  /** Another row of the same provider, e.g. `<model>:output` for the model's speech. */
  model?: string
}

export interface CallUsage {
  llm?: { provider: string; model: string; input: number; output: number; cacheRead: number; cacheWrite: number; requests: number }
  stt?: { provider: string; model: string; seconds: number }
  tts?: { provider: string; model: string; chars: number }
  live?: { provider: string; model: string; units: LiveUnit[]; costInr: number }
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)
const str = (v: unknown, d: string) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : d)
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

const LIVE_UNITS: Record<LiveUnit['capability'], readonly UnitType[]> = { text: ['token_1k_in', 'token_1k_out'], audio: ['audio_minute'] }

/** The live session's units the price list can price; anything else is dropped. */
function liveUnits(raw: unknown): LiveUnit[] {
  return (Array.isArray(raw) ? raw : []).flatMap((x): LiveUnit[] => {
    const u = obj(x)
    const c = u?.capability
    const capability = c === 'text' || c === 'audio' ? c : null
    if (!u || !capability || !LIVE_UNITS[capability].includes(u.type as UnitType) || !num(u.qty)) return []
    const model = str(u.model, '')
    return [{ capability, type: u.type as UnitType, qty: num(u.qty), ...(model ? { model } : {}) }]
  })
}

/** voice-service's usage report, normalised; null when there is nothing to price. */
export function readUsage(raw: unknown): CallUsage | null {
  const r = obj(raw)
  if (!r) return null
  const out: CallUsage = {}
  const l = obj(r.llm)
  if (l && (num(l.input) || num(l.output) || num(l.cacheRead) || num(l.cacheWrite))) {
    out.llm = { provider: str(l.provider, 'anthropic'), model: str(l.model, '*'), input: num(l.input), output: num(l.output), cacheRead: num(l.cacheRead), cacheWrite: num(l.cacheWrite), requests: num(l.requests) }
  }
  const s = obj(r.stt)
  if (s && num(s.seconds)) out.stt = { provider: str(s.provider, 'sarvam'), model: str(s.model, '*'), seconds: num(s.seconds) }
  const t = obj(r.tts)
  if (t && num(t.chars)) out.tts = { provider: str(t.provider, 'sarvam'), model: str(t.model, '*'), chars: num(t.chars) }
  const v = obj(r.live)
  const units = liveUnits(v?.units)
  if (v && units.length) out.live = { provider: str(v.provider, 'google'), model: str(v.model, '*'), units, costInr: num(v.costInr) }
  return out.llm || out.stt || out.tts || out.live ? out : null
}

interface Part {
  capability: Capability
  provider: string
  model: string
  units: UsageUnits[]
}

/** The priced parts of a call. Cache writes count 1.25× and cache reads 0.1× an input token (Anthropic's rates). */
export function usageParts(u: CallUsage): Part[] {
  const parts: Part[] = []
  if (u.llm) {
    const inK = (u.llm.input + 1.25 * u.llm.cacheWrite + 0.1 * u.llm.cacheRead) / 1000
    parts.push({ capability: 'text', provider: u.llm.provider, model: u.llm.model, units: [{ type: 'token_1k_in', qty: inK }, { type: 'token_1k_out', qty: u.llm.output / 1000 }] })
  }
  if (u.stt) parts.push({ capability: 'audio', provider: u.stt.provider, model: u.stt.model, units: [{ type: 'audio_minute', qty: u.stt.seconds / 60 }] })
  if (u.tts) parts.push({ capability: 'audio', provider: u.tts.provider, model: u.tts.model, units: [{ type: 'tts_1k_chars', qty: u.tts.chars / 1000 }] })
  // One part per capability; a unit keeps its own row (`<model>:output`).
  const live = u.live
  if (live) for (const capability of ['text', 'audio'] as const) {
    const units = live.units.filter(x => x.capability === capability).map(({ type, qty, model }) => ({ type, qty, ...(model ? { model } : {}) }))
    if (units.length) parts.push({ capability, provider: live.provider, model: live.model, units })
  }
  return parts
}

/** Prices and records a finished call's AI usage; returns its cost in paise, or null when it reported none. */
export async function recordCallUsage(call: { id: string; contact_id: string }, raw: unknown, callerTurns: number): Promise<number | null> {
  const usage = readUsage(raw)
  if (!usage) return null
  const pool = outreachPool()
  const parts = usageParts(usage)
  const costs = await Promise.all(parts.map(p => costOfUnits(p.capability, p.provider, p.model, p.units)))
  const paise = Math.round(costs.reduce((a, b) => a + b, 0) * 100)
  await pool.query(`UPDATE outreach_calls SET usage = $2::jsonb, ai_cost_paise = $3 WHERE id = $1`, [call.id, JSON.stringify(usage), paise])
  // The contact's open run, else its latest: a call is part of the agent's conversation with them.
  await pool.query(
    `UPDATE outreach_agent_runs SET turns = turns + $2, spend_paise = spend_paise + $3, last_channel = 'voice', last_turn_at = now(), updated_at = now()
      WHERE id = (SELECT id FROM outreach_agent_runs WHERE contact_id = $1 ORDER BY (ended_at IS NULL) DESC, started_at DESC LIMIT 1)`,
    [call.contact_id, Math.max(0, Math.round(callerTurns)), paise]
  )
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]
    await pool
      .query(
        `INSERT INTO ai_usage (feature, capability, provider, model, units, cost_inr, price_inr, wallet_ref, status, ref, actor)
         VALUES ('outreach_call', $1, $2, $3, $4::jsonb, $5, 0, NULL, 'ok', $6, 'voice')`,
        [p.capability, p.provider, p.model, JSON.stringify(p.units), Math.round(costs[i] * 10000) / 10000, `outreach_call:${call.id}`]
      )
      .catch(e => console.warn(`[outreach] ai_usage for call ${call.id} not recorded:`, (e as Error)?.message))
  }
  return paise
}
