// IndiaMART, TradeIndia and JustDial write the time of an enquiry in Indian time without saying so, and take the hours of
// a request the same way.

const IST_MS = 330 * 60_000
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

function instant(y: number, mo: number, d: number, h: number, mi: number, s: number): Date | null {
  if (h > 23 || mi > 59 || s > 59) return null
  const t = new Date(Date.UTC(y, mo - 1, d, h, mi, s))
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? new Date(t.getTime() - IST_MS) : null
}

const DAY = [
  // 2021-12-08
  { re: /^(\d{4})-(\d{1,2})-(\d{1,2})/, pick: (m: RegExpMatchArray) => [+m[1], +m[2], +m[3]] },
  // 08-12-2021
  { re: /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/, pick: (m: RegExpMatchArray) => [+m[3], +m[2], +m[1]] },
  // 01-Jan-2022, 21 February 2025
  { re: /^(\d{1,2})[-\s]([a-z]{3})[a-z]*\.?[-,\s]+(\d{4})/i, pick: (m: RegExpMatchArray) => [+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]] },
]

/** The instant of a date and time as the three sites write them ("2021-12-08 12:47:25", "01-Jan-202209:00:00",
 *  "21 February 2025" with "16:03:12" apart); null when it is none. A day alone counts from midnight. */
export function parseIst(day: unknown, time?: unknown): Date | null {
  const text = `${typeof day === 'string' ? day.trim() : ''}`
  for (const { re, pick } of DAY) {
    const m = text.match(re)
    if (!m) continue
    const [y, mo, d] = pick(m)
    const rest = (typeof time === 'string' && time.trim() ? time : text.slice(m[0].length)).trim().replace(/^T/i, '')
    if (!rest) return instant(y, mo, d, 0, 0, 0)
    const t = rest.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([ap]m)?/i)
    if (!t) return null
    const pm = t[4]?.toLowerCase()
    const h = pm ? (+t[1] % 12) + (pm === 'pm' ? 12 : 0) : +t[1]
    return instant(y, mo, d, h, +t[2], +(t[3] ?? 0))
  }
  return null
}

const two = (n: number) => String(n).padStart(2, '0')
const onIndianClock = (d: Date) => new Date(d.getTime() + IST_MS)

/** IndiaMART prints its time format in two ways: 01-01-202216:30:00 and 01-Jan-202216:30:00 (no space in either). */
export type IndiamartTimeStyle = 'month' | 'digits'
export function indiamartTime(d: Date, style: IndiamartTimeStyle): string {
  const t = onIndianClock(d)
  const name = MONTHS[t.getUTCMonth()]
  const month = style === 'month' ? name[0].toUpperCase() + name.slice(1) : two(t.getUTCMonth() + 1)
  return `${two(t.getUTCDate())}-${month}-${t.getUTCFullYear()}${two(t.getUTCHours())}:${two(t.getUTCMinutes())}:${two(t.getUTCSeconds())}`
}

/** The Indian calendar day, YYYY-MM-DD. */
export const istDay = (d: Date): string => onIndianClock(d).toISOString().slice(0, 10)
/** The day after, YYYY-MM-DD. */
export const nextDay = (day: string): string => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
/** The first instant of an Indian calendar day. */
export const istMidnight = (day: string): Date => new Date(Date.parse(`${day}T00:00:00Z`) - IST_MS)
