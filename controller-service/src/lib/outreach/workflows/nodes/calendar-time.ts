// Time zone arithmetic and slot finding for the Calendar nodes. Pure; Intl reads the zones (India has no DST, others may).

export const DEFAULT_TZ = 'Asia/Kolkata'
const MIN = 60_000
const DAY = 86_400_000

export function validZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

interface Parts {
  y: number
  mo: number
  d: number
  h: number
  mi: number
  s: number
  dow: number
}

const DOW = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

/** The wall-clock parts of an instant in a zone. */
export function partsIn(ms: number, tz: string): Parts {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'short' })
  const p: Record<string, string> = {}
  for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second, dow: DOW.indexOf(p.weekday.toLowerCase().slice(0, 3)) }
}

const asUtc = (p: Pick<Parts, 'y' | 'mo' | 'd' | 'h' | 'mi' | 's'>): number => Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s)

/** The instant a wall-clock time has in a zone (the later one when a DST change repeats it). */
export function zonedToInstant(y: number, mo: number, d: number, h: number, mi: number, tz: string): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi, 0)
  let t = guess - (asUtc(partsIn(guess, tz)) - guess)
  t = guess - (asUtc(partsIn(t, tz)) - t)
  return t
}

const ISO_LOCAL = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/
const ISO_OFFSET = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i

/** An ISO time to an instant: with an offset or Z as written, without one as wall-clock time in `tz`. NaN when it is neither. */
export function parseWhen(v: string, tz: string): number {
  const t = v.trim()
  if (ISO_OFFSET.test(t)) return Date.parse(t.replace(' ', 'T'))
  const m = ISO_LOCAL.exec(t)
  if (!m) return NaN
  return zonedToInstant(+m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0), tz)
}

/** "09:00" -> minutes after midnight; null when it is not a time. */
export function minutesOfDay(v: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(v.trim())
  if (!m || +m[1] > 24 || +m[2] > 59 || (+m[1] === 24 && +m[2] > 0)) return null
  return +m[1] * 60 + +m[2]
}

const pad = (n: number) => String(n).padStart(2, '0')

/** An instant as local wall-clock text in a zone: 2026-12-08 17:00. */
export function localText(ms: number, tz: string): string {
  const p = partsIn(ms, tz)
  return `${p.y}-${pad(p.mo)}-${pad(p.d)} ${pad(p.h)}:${pad(p.mi)}`
}

export interface SlotQuery {
  /** Busy intervals [start, end) in ms, any order, may overlap. */
  busy: [number, number][]
  from: number
  days: number
  tz: string
  /** Minutes after local midnight. */
  workStart: number
  workEnd: number
  /** 'mon'..'sun'. */
  workDays: string[]
  slotMinutes: number
  count: number
  /** No slot starts before this instant. */
  notBefore?: number
}

/** The first `count` free slots inside working hours, each `slotMinutes` long, starting on slot boundaries from the day's work start. */
export function freeSlots(q: SlotQuery): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = []
  const busy = [...q.busy].sort((a, b) => a[0] - b[0])
  const slot = q.slotMinutes * MIN
  const first = partsIn(q.from, q.tz)
  const notBefore = Math.max(q.from, q.notBefore ?? 0)
  for (let i = 0; i <= q.days && out.length < q.count; i++) {
    // Walk the calendar days by date, not by 24 hours, so a DST change does not shift the day.
    const day = new Date(Date.UTC(first.y, first.mo - 1, first.d + i))
    const y = day.getUTCFullYear()
    const mo = day.getUTCMonth() + 1
    const d = day.getUTCDate()
    if (!q.workDays.includes(DOW[day.getUTCDay()])) continue
    const dayStart = zonedToInstant(y, mo, d, Math.floor(q.workStart / 60), q.workStart % 60, q.tz)
    const dayEnd = q.workEnd >= 1440 ? zonedToInstant(y, mo, d + 1, 0, 0, q.tz) : zonedToInstant(y, mo, d, Math.floor(q.workEnd / 60), q.workEnd % 60, q.tz)
    for (let t = dayStart; t + slot <= dayEnd && out.length < q.count; t += slot) {
      if (t < notBefore) continue
      if (busy.some(([s, e]) => s < t + slot && e > t)) continue
      out.push({ start: t, end: t + slot })
    }
  }
  return out
}

export const DAY_MS = DAY
export const MIN_MS = MIN
