import type { ShowcaseReview } from './types'

// Reviews pasted as text (copied from Google Maps or Justdial, or typed): each with its name, stars, date and source
// as the text gives them, and its words unchanged. Nothing is made up: no name, no review; no stars given, none shown.
// A summary line ("4.4 ★ 1,024 ratings") is the rating, with the source the text names.

export interface PastedRating {
  rating: number
  count?: number
  source?: string
}

export interface PastedReviews {
  reviews: ShowcaseReview[]
  rating?: PastedRating
}

const SOURCES: [RegExp, string][] = [
  [/\bgoogle\b/i, 'Google'],
  [/\bjust\s?dial\b/i, 'Justdial'],
  [/\bfacebook\b/i, 'Facebook'],
  [/\bpracto\b/i, 'Practo'],
  [/\bzomato\b/i, 'Zomato'],
  [/\bswiggy\b/i, 'Swiggy'],
  [/\bsulekha\b/i, 'Sulekha'],
  [/\bindia\s?mart\b/i, 'IndiaMART'],
  [/\btrip\s?advisor\b/i, 'Tripadvisor'],
  [/\bmagicpin\b/i, 'magicpin'],
  [/\burban\s?company\b/i, 'Urban Company'],
  [/\byelp\b/i, 'Yelp'],
  [/\btrustpilot\b/i, 'Trustpilot'],
]
/** The places a rating may name, as they are written. */
export const REVIEW_SOURCES = SOURCES.map(([, name]) => name)

const sourceIn = (s: string) => SOURCES.find(([re]) => re.test(s))?.[1]
/** The place a text names ("Just Dial", "google maps"), as REVIEW_SOURCES writes it. */
export const reviewSourceIn = sourceIn

const AGO = /^(?:edited\s+)?(?:a|an|one|\d{1,2})\s+(?:second|minute|hour|day|week|month|year)s?\s+ago$/i
const DATE = /^(?:edited\s+)?(?:\d{1,2}\s+[a-z]{3,9},?\s+\d{4}|[a-z]{3,9}\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})$/i
const META = /^(?:local guide\b.*|\d[\d,]*\s+reviews?(?:\s*[·•]\s*\d[\d,]*\s+photos?)?)$/i
const CHROME = /^(?:like|share|more|less|helpful|report|reply|new|read more|show more|see original.*|translated by google.*|\d+ likes?|…|\.\.\.)$/i
const OWNER = /^response from the (?:owner|business)\b/i
const STARS = /^(?:([★\u2B50]{1,5})[☆✩]*|(\d(?:[.,]\d)?)\s*(?:\/\s*5|stars?|★|\u2B50|out of 5)?)$/i

const value = (s: string) => Number(s.replace(',', '.'))
const starsOf = (s: string): number | undefined => {
  const m = s.match(STARS)
  if (!m) return undefined
  const n = m[1] ? [...m[1]].length : value(m[2])
  return n >= 1 && n <= 5 ? n : undefined
}
const isDate = (s: string) => AGO.test(s) || DATE.test(s)

/** Stars and a date at the start of a line ("★★★★★ 2 months ago"), with what follows them. */
function leadIn(line: string): { rating?: number; date?: string; rest: string } | null {
  const m = line.match(/^([★\u2B50]{1,5}[☆✩]*|\d(?:[.,]\d)?\s*(?:\/\s*5|stars?|★))?\s*((?:edited\s+)?(?:a|an|one|\d{1,2})\s+(?:second|minute|hour|day|week|month|year)s?\s+ago)?\s*(.*)$/i)
  if (!m || (!m[1] && !m[2])) return null
  return { ...(m[1] ? { rating: starsOf(m[1].trim()) } : {}), ...(m[2] ? { date: m[2] } : {}), rest: m[3] }
}

/** A line that can be a person's name: short, words only, no sentence. */
const nameLike = (s: string) => s.length >= 2 && s.length <= 40 && s.split(' ').length <= 5 && /\p{L}/u.test(s) && !/[.!?:;"“”]$/.test(s) && !isDate(s) && !META.test(s) && !CHROME.test(s) && starsOf(s) === undefined

/** A summary of many ratings: a rating to one decimal with a count of ratings or reviews. */
function summaryOf(line: string): Omit<PastedRating, 'source'> | null {
  if (line.length > 80) return null
  const r = line.match(/(?:^|[^\d])([1-5][.,]\d)(?![\d])/)
  const c = line.match(/(\d[\d,]*(?:\.\d+)?\s*[kK]?)\+?\s*(?:ratings?|reviews?|votes?)\b/i) ?? line.match(/\(\s*(\d[\d,]*)\s*\)/)
  if (!r || !c) return null
  const count = countOf(c[1])
  return { rating: value(r[1]), ...(count > 0 ? { count } : {}) }
}

const COUNT = /^(?:\(\s*(\d[\d,]*)\s*\)|(\d[\d,]*(?:\.\d+)?\s*[kK]?)\+?\s+(?:ratings?|reviews?|votes?))$/i
const countOf = (raw: string) => {
  const t = raw.replace(/,/g, '').trim()
  return /k$/i.test(t) ? Math.round(parseFloat(t) * 1000) : Math.round(Number(t))
}

/** A summary over lines: a bare rating ("4.6"), maybe a line of stars, then its count ("238 reviews", "(238)"). */
function summaryAt(lines: string[], i: number): (Omit<PastedRating, 'source'> & { span: number }) | null {
  if (!/^[1-5][.,]\d$/.test(lines[i] ?? '')) return null
  for (const j of [i + 1, i + 2]) {
    const m = (lines[j] ?? '').match(COUNT)
    if (m) return { rating: value(lines[i]), count: countOf(m[1] ?? m[2]), span: j - i }
    if (!/^[★\u2B50☆✩]+$/.test(lines[j] ?? '')) return null
  }
  return null
}

/** One line holding a whole review: "“Words” – Name, Google ★★★★★" or "Name (Justdial, 4/5): words". */
function inline(line: string): ShowcaseReview | null {
  const quoted = line.match(/^["“‘'](.{3,}?)["”’']\s*[-–—]\s*(.{2,80})$/)
  const named = !quoted && line.match(/^([^:()]{2,40}?)\s*(?:\(([^)]{1,60})\))?\s*:\s+(.{3,})$/)
  if (quoted) {
    const who = quoted[2]
    const name = who.split(/[,(|]/)[0].replace(/[★\u2B50☆]+/g, '').trim()
    const rating = starsOf(who.match(/[★\u2B50]{1,5}|\d(?:[.,]\d)?\s*(?:\/\s*5|stars?)/i)?.[0] ?? '')
    return nameLike(name) ? { name, quote: quoted[1].trim(), ...(rating ? { rating } : {}), ...(sourceIn(who) ? { source: sourceIn(who) } : {}) } : null
  }
  if (named && nameLike(named[1].trim())) {
    const meta = named[2] ?? ''
    const rating = starsOf(meta.match(/[★\u2B50]{1,5}|\d(?:[.,]\d)?\s*(?:\/\s*5|stars?)/i)?.[0] ?? '')
    return { name: named[1].trim(), quote: named[3].trim(), ...(rating ? { rating } : {}), ...(sourceIn(meta) ? { source: sourceIn(meta) } : {}) }
  }
  return null
}

type Draft = { name: string; rating?: number; date?: string; words: string[]; done?: boolean }

export function parsePastedReviews(input: string, max = 20): PastedReviews {
  const lines = String(input ?? '').slice(0, 50_000).replace(/\r\n?/g, '\n').split('\n').map(l => l.replace(/\s+/g, ' ').trim())
  const named = new Set(lines.filter(l => !CHROME.test(l)).map(sourceIn).filter(Boolean))
  const only = named.size === 1 ? [...named][0] : undefined
  const out: ShowcaseReview[] = []
  let rating: PastedRating | undefined
  let cur: Draft | null = null
  let owner = false
  const close = () => {
    const quote = cur?.words.join(' ').replace(/\s*(?:…|\.\.\.)\s*more$/i, '…').trim()
    if (cur && quote) out.push({ name: cur.name, quote, ...(cur.rating ? { rating: cur.rating } : {}), ...(cur.date ? { date: cur.date } : {}), ...(only ? { source: only } : {}) })
    cur = null
  }
  for (let i = 0; i < lines.length && out.length < max; i++) {
    const l = lines[i]
    if (!l) {
      owner = false
      if (cur?.words.length) cur.done = true
      continue
    }
    const over = !rating && !cur?.words.length ? summaryAt(lines, i) : null
    const sum = over ?? (!rating && !cur?.words.length ? summaryOf(l) : null)
    if (sum) {
      const source = sourceIn(l) ?? only
      rating = { rating: sum.rating, ...(sum.count ? { count: sum.count } : {}), ...(source ? { source } : {}) }
      i += over?.span ?? 0
      continue
    }
    if (OWNER.test(l)) {
      owner = true
      if (cur?.words.length) cur.done = true
      continue
    }
    if (CHROME.test(l) || META.test(l)) continue
    const next = lines[i + 1] ?? ''
    // A name: followed by "Local Guide · 12 reviews", by stars or by a date.
    if (nameLike(l) && !summaryAt(lines, i + 1) && (META.test(next) || starsOf(next) !== undefined || isDate(next) || !!leadIn(next)?.rating)) {
      close()
      owner = false
      cur = { name: l, words: [] }
      continue
    }
    if (cur && !cur.words.length) {
      const stars = starsOf(l)
      if (stars !== undefined && cur.rating === undefined) {
        cur.rating = stars
        continue
      }
      if (isDate(l) && !cur.date) {
        cur.date = l.replace(/^edited\s+/i, '')
        continue
      }
      const lead = leadIn(l)
      if (lead) {
        if (lead.rating && cur.rating === undefined) cur.rating = lead.rating
        if (lead.date && !cur.date) cur.date = lead.date.replace(/^edited\s+/i, '')
        if (lead.rest) cur.words.push(lead.rest)
        continue
      }
    }
    if (owner) continue
    const one = inline(l)
    if (one) {
      close()
      out.push({ ...one, ...(!one.source && only ? { source: only } : {}) })
      continue
    }
    if (cur && !cur.done) cur.words.push(l)
  }
  close()
  return { reviews: out.slice(0, max), ...(rating ? { rating } : {}) }
}
