// When a recurring post runs: pure date math in the rule's time zone (Intl only), shared by the cron and the editor.

export type Cadence = 'daily' | 'weekly' | 'monthly'

export interface Schedule {
  cadence: Cadence
  weekdays?: number[] | null
  monthDay?: number | null
  timeOfDay: string
  timeZone: string
  startDate: string
  endDate?: string | null
}

export function validTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

function zonedParts(ms: number, tz: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(ms))
  const g = (t: string) => Number(parts.find(p => p.type === t)?.value)
  return { y: g('year'), m: g('month'), d: g('day'), h: g('hour'), mi: g('minute'), s: g('second') }
}

const offsetMs = (ms: number, tz: string) => {
  const p = zonedParts(ms, tz)
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000
}

/** The instant a wall-clock date and HH:MM falls on in `tz`. */
export function zonedTime(date: string, time: string, tz: string): Date {
  const [y, m, d] = date.split('-').map(Number)
  const [h, mi] = time.split(':').map(Number)
  const wall = Date.UTC(y, m - 1, d, h, mi)
  const first = wall - offsetMs(wall, tz)
  return new Date(wall - offsetMs(first, tz))
}

const pad = (n: number) => String(n).padStart(2, '0')

/** YYYY-MM-DD of an instant in `tz`. */
export function localDate(ms: number, tz: string): string {
  const p = zonedParts(ms, tz)
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`
}

function addDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + 1))
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}

export function runsOn(s: Schedule, date: string): boolean {
  const [y, m, d] = date.split('-').map(Number)
  if (s.cadence === 'daily') return true
  if (s.cadence === 'weekly') return (s.weekdays ?? []).includes(new Date(Date.UTC(y, m - 1, d)).getUTCDay())
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return d === Math.min(s.monthDay ?? 1, last)
}

/** The first run strictly after `after`, or null past the end date. */
export function nextRun(s: Schedule, after: Date): Date | null {
  if (!validTimeZone(s.timeZone)) return null
  const today = localDate(after.getTime(), s.timeZone)
  let date = s.startDate > today ? s.startDate : today
  for (let i = 0; i < 800; i++) {
    if (s.endDate && date > s.endDate) return null
    if (runsOn(s, date)) {
      const at = zonedTime(date, s.timeOfDay, s.timeZone)
      if (at.getTime() > after.getTime()) return at
    }
    date = addDay(date)
  }
  return null
}

/** The next `n` runs after `from`, stopping at `left` runs when a run count is set. */
export function upcomingRuns(s: Schedule, from: Date, n: number, left?: number | null): Date[] {
  const out: Date[] = []
  let at: Date | null = from
  const max = left == null ? n : Math.max(0, Math.min(n, left))
  while (out.length < max && at) {
    at = nextRun(s, at)
    if (at) out.push(at)
  }
  return out
}
