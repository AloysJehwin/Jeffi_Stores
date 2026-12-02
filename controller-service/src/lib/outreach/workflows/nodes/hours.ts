// Business hours in India time (no daylight saving, so IST is a fixed +05:30). Import-free.

const IST_MIN = 330
const DAY_MS = 86_400_000
const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/

export const DEFAULT_DAYS: readonly string[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat']

/** Minutes since midnight for a 24-hour HH:MM; null for anything else. */
export function hhmmToMinutes(v: unknown): number | null {
  const m = HHMM.exec(String(v ?? '').trim())
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

/**
 * When `now` falls inside the hours, `now`; otherwise the next opening. Null when no day is chosen or the hours are
 * empty (closing not after opening). Looks a week ahead, so any chosen day is found.
 */
export function nextBusinessTime(now: Date, days: readonly string[], startMin: number, endMin: number): Date | null {
  const chosen = new Set(days.map(d => d.trim().toLowerCase()))
  if (!DAY_KEYS.some(d => chosen.has(d)) || !(endMin > startMin)) return null
  const ist = now.getTime() + IST_MIN * 60_000
  const dayStart = ist - (((ist % DAY_MS) + DAY_MS) % DAY_MS) // IST midnight, as a shifted instant
  const minuteOfDay = Math.floor((ist - dayStart) / 60_000)
  const dow = new Date(dayStart).getUTCDay()
  for (let d = 0; d <= 7; d++) {
    if (!chosen.has(DAY_KEYS[(dow + d) % 7])) continue
    if (d === 0 && minuteOfDay >= startMin && minuteOfDay < endMin) return now
    const opening = dayStart + d * DAY_MS + startMin * 60_000 - IST_MIN * 60_000
    if (opening > now.getTime()) return new Date(opening)
  }
  return null
}
