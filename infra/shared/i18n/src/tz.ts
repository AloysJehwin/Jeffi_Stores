// A store's calendar and clock in any IANA zone, read through Intl so daylight-saving rules come from the runtime.
// Days are 'YYYY-MM-DD'. Never step through days by adding 24 hours: a day can last 23 or 25.
const DAY_MS = 86400000
const YMD = /^(\d{4})-(\d{2})-(\d{2})$/
// Zone names only. Offsets such as '+05:30' are refused because Postgres reads them with the opposite sign.
const ZONE_NAME = /^[A-Za-z][\w+/-]*$/

export type ZonedParts = { year: number; month: number; day: number; hour: number; minute: number; weekday: number }

type WallClock = { year: number; month: number; day: number; hour: number; minute: number; second: number }

const formatters = new Map<string, Intl.DateTimeFormat>()

// Throws a RangeError for a zone the runtime does not know.
function formatterFor(tz: string): Intl.DateTimeFormat {
  let formatter = formatters.get(tz)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    })
    formatters.set(tz, formatter)
  }
  return formatter
}

function wallClock(tz: string, ms: number): WallClock {
  const parts: Record<string, string> = {}
  for (const { type, value } of formatterFor(tz).formatToParts(ms)) parts[type] = value
  return {
    year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
    // An engine that writes midnight as 24 still means the start of that day.
    hour: Number(parts.hour) % 24, minute: Number(parts.minute), second: Number(parts.second),
  }
}

// How far the zone's clock is ahead of UTC at that instant, to the second.
function offsetAt(tz: string, ms: number): number {
  const w = wallClock(tz, ms)
  return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second) - Math.floor(ms / 1000) * 1000
}

function parseYmd(ymd: string): number {
  const match = YMD.exec(ymd)
  const ms = match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : NaN
  if (!match || new Date(ms).toISOString().slice(0, 10) !== ymd) throw new RangeError(`Not a calendar date: ${ymd}`)
  return ms
}

export function isValidTimeZone(tz: string): boolean {
  if (typeof tz !== 'string' || !ZONE_NAME.test(tz)) return false
  try {
    formatterFor(tz)
    return true
  } catch {
    return false
  }
}

/** The zone's wall clock at `at`. weekday runs from 0 for Sunday to 6 for Saturday, as Date#getDay. */
export function zonedParts(tz: string, at: Date): ZonedParts {
  const { year, month, day, hour, minute } = wallClock(tz, at.getTime())
  return { year, month, day, hour, minute, weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay() }
}

export function zonedToday(tz: string, now: Date = new Date()): string {
  const { year, month, day } = wallClock(tz, now.getTime())
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/**
 * The calendar day of a DATE column. node-postgres makes it midnight on the server (UTC, or IST on a laptop), so twelve
 * hours on it is that same day in UTC, for any reader.
 */
export function calendarDay(value: Date | string): string {
  if (typeof value === 'string' && YMD.test(value)) return value
  return new Date(new Date(value).getTime() + DAY_MS / 2).toISOString().slice(0, 10)
}

/** 0-23. */
export function zonedHour(tz: string, now: Date = new Date()): number {
  return wallClock(tz, now.getTime()).hour
}

/** The first instant of that day in the zone: local midnight, or the clock change itself where one skips midnight. */
export function startOfZonedDay(tz: string, ymd: string): Date {
  const midnight = parseYmd(ymd) // local midnight read as if it were UTC
  const before = offsetAt(tz, midnight - DAY_MS)
  const after = offsetAt(tz, midnight + DAY_MS)
  let first = NaN
  for (const offset of new Set([before, offsetAt(tz, midnight), after])) {
    const at = midnight - offset
    // When clocks go back over midnight it happens twice; the earlier one starts the day.
    if (offsetAt(tz, at) === offset && (Number.isNaN(first) || at < first)) first = at
  }
  if (!Number.isNaN(first)) return new Date(first)
  // Midnight was skipped: the change lies between midnight read at the old offset and at the new one.
  let lo = midnight - after
  let hi = midnight - before
  while (hi - lo > 1000) {
    const mid = lo + Math.floor((hi - lo) / 2000) * 1000
    if (offsetAt(tz, mid) === after) hi = mid
    else lo = mid
  }
  return new Date(hi)
}

/** Calendar arithmetic: a day counts once whatever its length, so clock changes never shift the result. */
export function addZonedDays(tz: string, ymd: string, days: number): string {
  formatterFor(tz) // an unknown zone throws here, as in the other helpers
  return new Date(parseYmd(ymd) + Math.trunc(days) * DAY_MS).toISOString().slice(0, 10)
}

// A typed time as a date-time picker holds it: 'YYYY-MM-DDTHH:MM', seconds optional.
const WALL_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/
const pad2 = (n: number) => String(n).padStart(2, '0')

/** The zone's clock at `at` as a typed time: 'YYYY-MM-DDTHH:MM'. */
export function zonedWallTime(tz: string, at: Date): string {
  const w = wallClock(tz, at.getTime())
  return `${String(w.year).padStart(4, '0')}-${pad2(w.month)}-${pad2(w.day)}T${pad2(w.hour)}:${pad2(w.minute)}`
}

/**
 * The instant the zone's clock reads `wall` ('YYYY-MM-DDTHH:MM', seconds optional), daylight saving included. A time
 * that a clock change skips or repeats gets one of the two offsets around it. Throws a RangeError for any other value.
 */
export function fromZonedWallTime(tz: string, wall: string): Date {
  const m = WALL_TIME.exec(wall)
  if (!m) throw new RangeError(`Not a typed time: ${wall}`)
  const read = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], m[6] ? +m[6] : 0)
  // The offset at the time read as UTC, then at the moment that gives: a change between the two is caught.
  return new Date(read - offsetAt(tz, read - offsetAt(tz, read)))
}
