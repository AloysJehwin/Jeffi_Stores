import 'server-only'
import { query, queryMany } from '@/lib/shared/db'
import { DEFAULT_INBOX_SETTINGS, type InboxSettings } from './inbox-types'

// The store's WhatsApp inbox AI settings, in its own site_settings (one store, one set).

const KEYS = {
  aiEnabled: 'wa_ai_enabled',
  autoReply: 'wa_ai_auto_reply',
  autoReplyAfterMinutes: 'wa_ai_auto_reply_after_minutes',
  threshold: 'wa_ai_auto_reply_threshold',
  hours: 'wa_ai_business_hours',
  followUpHours: 'wa_ai_followup_hours',
  greetingEnabled: 'wa_greeting_enabled',
  greetingText: 'wa_greeting_text',
  greetingIdleDays: 'wa_greeting_idle_days',
  awayEnabled: 'wa_away_enabled',
  awayText: 'wa_away_text',
  awayCooldownHours: 'wa_away_cooldown_hours',
} as const

const TEXT_MAX = 1000
const int = (raw: unknown, lo: number, hi: number, fallback: number) => {
  const n = Number(raw)
  return raw !== undefined && raw !== '' && raw !== null && Number.isFinite(n) ? clamp(Math.round(n), lo, hi) : fallback
}
const cleanText = (raw: unknown) => String(raw ?? '').trim().slice(0, TEXT_MAX)

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

function parseHours(raw: string | undefined): InboxSettings['hours'] {
  if (raw === undefined) return DEFAULT_INBOX_SETTINGS.hours
  if (!raw || raw === 'null') return null
  try {
    const h = JSON.parse(raw)
    const days = Array.isArray(h?.days) ? [...new Set<number>(h.days.map(Number).filter((d: number) => d >= 0 && d <= 6))].sort() : []
    if (!days.length || !HHMM.test(h?.start) || !HHMM.test(h?.end)) return DEFAULT_INBOX_SETTINGS.hours
    return { days, start: h.start, end: h.end }
  } catch {
    return DEFAULT_INBOX_SETTINGS.hours
  }
}

export async function getInboxSettings(): Promise<InboxSettings> {
  const rows = await queryMany<{ key: string; value: string | null }>(
    `SELECT key, value FROM site_settings WHERE key = ANY($1::text[])`,
    [Object.values(KEYS)]
  ).catch(() => [])
  const v = Object.fromEntries(rows.map(r => [r.key, r.value ?? '']))
  const threshold = Number(v[KEYS.threshold])
  const followUp = Number(v[KEYS.followUpHours])
  const dg = DEFAULT_INBOX_SETTINGS.greeting!
  const da = DEFAULT_INBOX_SETTINGS.away!
  return {
    aiEnabled: v[KEYS.aiEnabled] !== 'false',
    autoReply: v[KEYS.autoReply] === 'true',
    autoReplyAfterMinutes: Number(v[KEYS.autoReplyAfterMinutes]) > 0 ? clamp(Math.round(Number(v[KEYS.autoReplyAfterMinutes])), 1, 1440) : DEFAULT_INBOX_SETTINGS.autoReplyAfterMinutes,
    threshold: Number.isFinite(threshold) && v[KEYS.threshold] ? clamp(threshold, 0.5, 0.99) : DEFAULT_INBOX_SETTINGS.threshold,
    hours: parseHours(v[KEYS.hours]),
    followUpHours: Number.isFinite(followUp) && v[KEYS.followUpHours] !== undefined && v[KEYS.followUpHours] !== '' ? clamp(Math.round(followUp), 0, 24 * 14) : DEFAULT_INBOX_SETTINGS.followUpHours,
    greeting: { enabled: v[KEYS.greetingEnabled] === 'true', text: cleanText(v[KEYS.greetingText]) || dg.text, idleDays: int(v[KEYS.greetingIdleDays], 1, 365, dg.idleDays) },
    away: { enabled: v[KEYS.awayEnabled] === 'true', text: cleanText(v[KEYS.awayText]) || da.text, cooldownHours: int(v[KEYS.awayCooldownHours], 1, 168, da.cooldownHours) },
  }
}

export async function saveInboxSettings(next: InboxSettings): Promise<InboxSettings> {
  const hours = next.hours ? parseHours(JSON.stringify(next.hours)) : null
  const values: Record<string, string> = {
    [KEYS.aiEnabled]: next.aiEnabled === false ? 'false' : 'true',
    [KEYS.autoReply]: next.autoReply ? 'true' : 'false',
    [KEYS.autoReplyAfterMinutes]: String(clamp(Math.round(Number(next.autoReplyAfterMinutes) || DEFAULT_INBOX_SETTINGS.autoReplyAfterMinutes), 1, 1440)),
    [KEYS.threshold]: String(clamp(Number(next.threshold) || DEFAULT_INBOX_SETTINGS.threshold, 0.5, 0.99)),
    [KEYS.hours]: hours ? JSON.stringify(hours) : 'null',
    [KEYS.followUpHours]: String(clamp(Math.round(Number(next.followUpHours) || 0), 0, 24 * 14)),
  }
  // Omitted greeting/away keep their stored values.
  if (next.greeting) {
    values[KEYS.greetingEnabled] = next.greeting.enabled ? 'true' : 'false'
    values[KEYS.greetingText] = cleanText(next.greeting.text)
    values[KEYS.greetingIdleDays] = String(int(next.greeting.idleDays, 1, 365, DEFAULT_INBOX_SETTINGS.greeting!.idleDays))
  }
  if (next.away) {
    values[KEYS.awayEnabled] = next.away.enabled ? 'true' : 'false'
    values[KEYS.awayText] = cleanText(next.away.text)
    values[KEYS.awayCooldownHours] = String(int(next.away.cooldownHours, 1, 168, DEFAULT_INBOX_SETTINGS.away!.cooldownHours))
  }
  for (const [key, value] of Object.entries(values)) {
    await query(
      `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [key, value]
    )
  }
  return getInboxSettings()
}

/** Whether `at` falls inside the business hours (IST). */
export function withinHours(hours: InboxSettings['hours'], at = new Date()): boolean {
  if (!hours) return true
  const ist = new Date(at.getTime() + 330 * 60_000)
  const day = ist.getUTCDay()
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes()
  const [sh, sm] = hours.start.split(':').map(Number)
  const [eh, em] = hours.end.split(':').map(Number)
  const start = sh * 60 + sm
  const end = eh * 60 + em
  if (!hours.days.includes(day)) return false
  return start <= end ? mins >= start && mins < end : mins >= start || mins < end
}
