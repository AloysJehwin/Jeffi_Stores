// Dates for the flow and data nodes. India has no daylight saving, so IST is a fixed +05:30.

const IST_MIN = 330
const NAIVE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/

/** A date from an ISO string (with or without zone; none means IST), unix seconds or milliseconds. Null when unreadable. */
export function parseWhen(v: unknown): Date | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v
  const s = String(v ?? '').trim()
  if (!s) return null
  if (/^\d{10}$/.test(s)) return new Date(Number(s) * 1000)
  if (/^\d{13}$/.test(s)) return new Date(Number(s))
  const m = NAIVE.exec(s)
  if (m) {
    const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)) - IST_MIN * 60_000
    return Number.isNaN(t) ? null : new Date(t)
  }
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : d
}

/** The next HH:MM (24-hour, IST) strictly after `now`; null for a bad time. */
export function nextTimeOfDay(now: Date, hhmm: string): Date | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm ?? '').trim())
  if (!m) return null
  const ist = new Date(now.getTime() + IST_MIN * 60_000)
  const t = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), +m[1], +m[2]) - IST_MIN * 60_000
  return new Date(t <= now.getTime() ? t + 86_400_000 : t)
}

export const UNIT_MS: Record<string, number> = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 }

export const FORMATS = ['iso', 'date_ist', 'datetime_ist', 'time_ist', 'epoch'] as const

export function formatWhen(d: Date, format: string): string {
  switch (format) {
    case 'date_ist':
      return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' })
    case 'datetime_ist':
      return d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })
    case 'time_ist':
      return d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true })
    case 'epoch':
      return String(Math.floor(d.getTime() / 1000))
    default:
      return d.toISOString()
  }
}
