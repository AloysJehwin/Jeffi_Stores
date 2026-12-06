// The functions our expressions add to JSONata. Plain TypeScript, no imports, safe in the browser.

export const DEFAULT_TZ = 'Asia/Kolkata'
const MAX_TEXT = 65536

export function toDate(v: unknown): Date | null {
  if (v == null || v === '') return null
  let d: Date
  if (v instanceof Date) d = v
  else if (typeof v === 'number' || (typeof v === 'string' && /^\d{9,}$/.test(v.trim()))) {
    const n = Number(v)
    d = new Date(n < 1e11 ? n * 1000 : n)
  } else d = new Date(String(v))
  return Number.isNaN(d.getTime()) ? null : d
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const TOKENS = /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|hh|h|mm|m|ss|s|A|a/g
const p2 = (n: number) => String(n).padStart(2, '0')

/** `$date(ts, 'DD MMM YYYY, hh:mm A', 'Asia/Kolkata')`; tokens as in Moment, `[text]` is literal. Undefined for a bad date. */
export function dateFn(ts: unknown, fmt?: unknown, tz?: unknown): string | undefined {
  const d = toDate(ts)
  if (!d) return undefined
  const zone = typeof tz === 'string' && tz ? tz : DEFAULT_TZ
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'long' }).formatToParts(d)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  const Y = Number(get('year'))
  const M = Number(get('month'))
  const D = Number(get('day'))
  const H = Number(get('hour')) % 24
  const mi = Number(get('minute'))
  const S = Number(get('second'))
  const wd = DAYS.indexOf(get('weekday'))
  const h12 = H % 12 === 0 ? 12 : H % 12
  const f = typeof fmt === 'string' && fmt ? fmt : 'YYYY-MM-DD HH:mm'
  return f.replace(TOKENS, (m, lit?: string) => {
    if (lit !== undefined) return lit
    switch (m) {
      case 'YYYY': return String(Y)
      case 'YY': return String(Y).slice(-2)
      case 'MMMM': return MONTHS[M - 1]
      case 'MMM': return MONTHS[M - 1].slice(0, 3)
      case 'MM': return p2(M)
      case 'M': return String(M)
      case 'DD': return p2(D)
      case 'D': return String(D)
      case 'dddd': return DAYS[wd]
      case 'ddd': return DAYS[wd].slice(0, 3)
      case 'HH': return p2(H)
      case 'H': return String(H)
      case 'hh': return p2(h12)
      case 'h': return String(h12)
      case 'mm': return p2(mi)
      case 'm': return String(mi)
      case 'ss': return p2(S)
      case 's': return String(S)
      case 'A': return H < 12 ? 'AM' : 'PM'
      default: return H < 12 ? 'am' : 'pm'
    }
  })
}

const UNIT_MS: Record<string, number> = { s: 1e3, sec: 1e3, second: 1e3, m: 6e4, min: 6e4, minute: 6e4, h: 36e5, hr: 36e5, hour: 36e5, d: 864e5, day: 864e5, w: 6048e5, week: 6048e5 }

/** `$addTime(ts, 2, 'days')` as an ISO time (UTC). Units: seconds, minutes (default), hours, days, weeks, months, years. */
export function addTimeFn(ts: unknown, n: unknown, unit?: unknown): string | undefined {
  const d = toDate(ts)
  const k = Number(n)
  if (!d || !Number.isFinite(k)) return undefined
  const u = String(unit ?? 'minutes').toLowerCase().replace(/s$/, '')
  if (u === 'month' || u === 'mo' || u === 'year' || u === 'y') {
    const out = new Date(d)
    out.setUTCMonth(out.getUTCMonth() + Math.trunc(k) * (u.startsWith('y') ? 12 : 1))
    return Number.isNaN(out.getTime()) ? undefined : out.toISOString()
  }
  const ms = UNIT_MS[u]
  if (!ms) throw new Error(`$addTime: unknown unit "${String(unit)}"`)
  const out = new Date(d.getTime() + k * ms)
  return Number.isNaN(out.getTime()) ? undefined : out.toISOString()
}

/** The last four digits of a phone number ('' when it has none). */
export const last4Fn = (phone: unknown): string => (phone == null ? '' : String(phone).replace(/\D/g, '').slice(-4))

/** $parseJson: text to a value; undefined when it is not JSON. A value passes through. ($json is the previous node's output.) */
export function jsonFn(text: unknown): unknown {
  if (text == null) return undefined
  if (typeof text !== 'string') return text
  if (text.length > MAX_TEXT) throw new Error('$parseJson: text is too long')
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** `Sharma Sweets & Co.` to `sharma-sweets-co`. */
export const slugFn = (text: unknown): string =>
  text == null
    ? ''
    : String(text)
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 200)

export const FUNCTIONS: Record<string, (...a: any[]) => unknown> = { date: dateFn, addTime: addTimeFn, last4: last4Fn, parseJson: jsonFn, slug: slugFn }
