import { formatDate } from '@jeffi/i18n'

// The map's opening hours ("Mo-Sa 10:00-20:00; Su off") in words. A form this does not know is not guessed at: then there
// are no words, and the map's own text is what can be shown.

/** From and to in minutes of the day; to may lie past midnight. */
type Span = readonly [number, number]
/** Monday first. [] is closed, null: nothing said about the day. */
type Week = (Span[] | null)[]

const DAY = 24 * 60
const DAYS = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su']
const ALL = DAYS.map((_, i) => i)
const DAY_WORD = /^(?:mo(?:n|nday)?|tu(?:e|es|esday)?|we(?:d|dnesday)?|th(?:u|ur|urs|ursday)?|fr(?:i|iday)?|sa(?:t|turday)?|su(?:n|nday)?)$/
/** "10:00", "10.00 am", "10 am", "24/7", a word, a dash or a separator. */
const TOKEN = /\s*(?:(\d{1,2})[:.](\d{2})(?:\s*([ap])\.?m\b\.?)?|(\d{1,2})\s*([ap])\.?m\b\.?|(24\/7)|([a-z]+)|([-–—])|([,;:]))\s*/iy
/** A shop that seems to be open longer than this over midnight ("09:00-08:00") has a typing error. */
const LONGEST_NIGHT = 16 * 60

type Token = { day: number } | { time: number } | { mark: 'always' | 'holiday' | 'off' | '-' | ',' | ';' | ':' }

function minutes(hour: string, minute = '0', half?: string): number | null {
  const h = Number(hour)
  const m = Number(minute)
  if (m > 59 || (half ? h < 1 || h > 12 : h > 24)) return null
  return (half ? (h % 12) + (half.toLowerCase() === 'p' ? 12 : 0) : h) * 60 + m
}

function tokens(text: string): Token[] | null {
  const out: Token[] = []
  TOKEN.lastIndex = 0
  while (TOKEN.lastIndex < text.length) {
    const m = TOKEN.exec(text)
    if (!m) return null
    if (m[1] || m[4]) {
      const time = m[1] ? minutes(m[1], m[2], m[3]) : minutes(m[4], '0', m[5])
      if (time == null) return null
      out.push({ time })
    } else if (m[6]) out.push({ mark: 'always' })
    else if (m[7]) {
      const w = m[7].toLowerCase()
      if (DAY_WORD.test(w)) out.push({ day: DAYS.indexOf(w.slice(0, 2)) })
      else if (w === 'ph' || w === 'sh') out.push({ mark: 'holiday' })
      else if (w === 'off' || w === 'closed') out.push({ mark: 'off' })
      else return null
    } else out.push({ mark: m[8] ? '-' : (m[9] as ',' | ';' | ':') })
  }
  return out
}

/** The ordinary week; hours of public and school holidays are left out. */
function readWeek(text: string): Week | null {
  const t = tokens(text)
  if (!t) return null
  const mark = (i: number) => (t[i] && 'mark' in t[i] ? (t[i] as { mark: string }).mark : null)
  const week: Week = ALL.map(() => null)
  let days: number[] = []
  let holiday = false
  let spans: Span[] | null = null
  let added = false
  // A rule ends at a semicolon, or where days follow its times: "Mo-Fr 09:00-18:00, Sa 10:00-14:00". After a semicolon the
  // later rule counts for its days; without one, a second time for the same day is not clear.
  const close = (more: boolean): boolean => {
    if (!spans) return !days.length && !holiday
    for (const d of days.length ? days : holiday ? [] : ALL) {
      if (added && spans.length && week[d]?.length) return false
      week[d] = spans
    }
    days = []
    holiday = false
    spans = null
    added = more
    return true
  }
  for (let i = 0; i < t.length; i++) {
    const k = t[i]
    if ('day' in k) {
      if (spans && !close(true)) return null
      const to = mark(i + 1) === '-' ? t[i + 2] : null
      if (!to) days.push(k.day)
      else if ('day' in to) {
        for (let d = k.day; ; d = (d + 1) % 7) {
          days.push(d)
          if (d === to.day) break
        }
        i += 2
      } else return null
    } else if ('time' in k) {
      const to = mark(i + 1) === '-' ? t[i + 2] : null
      if (!to || !('time' in to) || (spans && !spans.length)) return null
      const end = to.time > k.time ? to.time : to.time + DAY
      if (k.time >= DAY || (end > DAY && end - k.time > LONGEST_NIGHT) || spans?.some(([, until]) => k.time < until)) return null
      spans = [...(spans ?? []), [k.time, end]]
      i += 2
    } else if (k.mark === 'holiday') {
      if (spans && !close(true)) return null
      holiday = true
    } else if (k.mark === 'off' || k.mark === 'always') {
      if (spans) return null
      spans = k.mark === 'off' ? [] : [[0, DAY]]
    } else if (k.mark === ';') {
      if (!close(false)) return null
    } else if (k.mark === '-') return null
  }
  return close(false) && week.some(Boolean) ? week : null
}

// 1 January 2024 was a Monday.
const at = (day: number, minute = 0) => new Date(Date.UTC(2024, 0, 1 + day, 0, minute))

export interface HoursWords {
  locale: string
  closed: string
  /** Open day and night. */
  always: string
}

/** One row per run of days with the same hours: { days: "Mon–Sat", hours: "10:00 am–8:00 pm" }. Null: not readable. */
export function hoursRows(text: string | null | undefined, w: HoursWords): { days: string; hours: string }[] | null {
  const week = readWeek((text ?? '').trim())
  if (!week) return null
  const name = (d: number) => formatDate(at(d), w.locale, { weekday: 'short' }, 'UTC')
  const clock = (m: number) => formatDate(at(0, m), w.locale, { hour: 'numeric', minute: '2-digit' }, 'UTC')
  const say = (spans: Span[]) =>
    !spans.length ? w.closed : spans.some(([a, b]) => b - a === DAY) ? w.always : spans.map(([a, b]) => `${clock(a)}–${clock(b)}`).join(', ')
  const rows: { from: number; to: number; hours: string }[] = []
  week.forEach((spans, d) => {
    if (!spans) return
    const hours = say(spans)
    const last = rows.at(-1)
    if (last && last.to === d - 1 && last.hours === hours) last.to = d
    else rows.push({ from: d, to: d, hours })
  })
  return rows.map(r => ({ days: r.from === r.to ? name(r.from) : `${name(r.from)}–${name(r.to)}`, hours: r.hours }))
}

/** "Mon–Sat: 10:00 am–8:00 pm, Sun: closed", as a site's contact block reads typed hours (lib/site/hours.ts). Empty: not readable. */
export const hoursInEnglish = (text: string | null | undefined): string =>
  (hoursRows(text, { locale: 'en', closed: 'closed', always: 'open 24 hours' }) ?? []).map(r => `${r.days}: ${r.hours}`).join(', ')
