import type { ShowcaseStat } from '../../showcase/types'
import { REVIEW_SOURCES, reviewSourceIn } from '../../showcase/reviews-paste'
import type { StudioFacts } from './types'

// Facts that come from data, not from the model: a lead's Google rating and review count, the years the business has run.
// They reach the planner and the section writers as the only numbers they may state, the lint lets exactly these through
// (lint.ts), and they are drawn as Stats. A weak figure (a rating under 4, a handful of reviews) is not shown at all.
// A rating from a place we cannot name is shown without one, never as Google's.

/** The source of a rating given somewhere that is neither Google nor a place REVIEW_SOURCES knows. */
export const OTHER_SOURCE = 'other'

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')

function num(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v.replace(/,/g, '').trim()) : NaN
  return Number.isFinite(n) ? n : null
}

/** Facts from any shape (strings from a sheet included), each kept only when sensible. */
export function cleanFacts(v: unknown): StudioFacts | undefined {
  const r = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
  const out: StudioFacts = {}
  const rating = num(r.rating)
  if (rating !== null && rating >= 1 && rating <= 5) out.rating = Math.round(rating * 10) / 10
  const reviews = num(r.reviewCount)
  if (reviews !== null && reviews >= 1 && reviews <= 10_000_000) out.reviewCount = Math.round(reviews)
  const years = num(r.yearsRunning)
  if (years !== null && years >= 1 && years <= 150) out.yearsRunning = Math.round(years)
  const city = text(r.city, 80)
  if (city) out.city = city
  const given = text(r.source, 40)
  const source = given ? (reviewSourceIn(given) ?? OTHER_SOURCE) : undefined
  if (source && source !== 'Google' && (out.rating !== undefined || out.reviewCount !== undefined)) out.source = source
  return Object.keys(out).length ? out : undefined
}

/** The facts worth showing: a rating of 4 or more (from at least 5 reviews when the count is known), 10 or more reviews, 2 or more years. */
export function shownFacts(f: StudioFacts | undefined): StudioFacts | undefined {
  if (!f) return undefined
  const out: StudioFacts = {}
  if (f.rating !== undefined && f.rating >= 4 && (f.reviewCount === undefined || f.reviewCount >= 5)) out.rating = f.rating
  if (f.reviewCount !== undefined && f.reviewCount >= 10) out.reviewCount = f.reviewCount
  if (f.yearsRunning !== undefined && f.yearsRunning >= 2) out.yearsRunning = f.yearsRunning
  if (f.city && (out.yearsRunning !== undefined || out.rating !== undefined || out.reviewCount !== undefined)) out.city = f.city
  if (f.source && (out.rating !== undefined || out.reviewCount !== undefined)) out.source = f.source
  return out.rating !== undefined || out.reviewCount !== undefined || out.yearsRunning !== undefined ? out : undefined
}

const ratingText = (n: number) => n.toFixed(1)

// The numbers' words, in the languages a Showcase may be written in; English for any other.
interface FactWords {
  google: string
  reviews: string
  /** The rating and the count where the place has no name. */
  rated: string
  counted: string
  years: string
  yearsIn: (city: string) => string
}
const ENGLISH: FactWords = { google: 'on Google', reviews: 'Google reviews', rated: 'rating', counted: 'reviews', years: 'years in business', yearsIn: c => `years in ${c}` }
const WORDS: Record<string, FactWords> = {
  hi: { google: 'Google पर', reviews: 'Google रिव्यू', rated: 'रेटिंग', counted: 'रिव्यू', years: 'साल का अनुभव', yearsIn: c => `साल से ${c} में` },
  ta: { google: 'Google-இல்', reviews: 'Google ரிவ்யூக்கள்', rated: 'ரேட்டிங்', counted: 'ரிவ்யூக்கள்', years: 'வருட அனுபவம்', yearsIn: c => `வருடங்களாக ${c}-இல்` },
  te: { google: 'Google లో', reviews: 'Google రివ్యూలు', rated: 'రేటింగ్', counted: 'రివ్యూలు', years: 'ఏళ్ల అనుభవం', yearsIn: c => `ఏళ్లుగా ${c}లో` },
  kn: { google: 'Google ನಲ್ಲಿ', reviews: 'Google ವಿಮರ್ಶೆಗಳು', rated: 'ರೇಟಿಂಗ್', counted: 'ವಿಮರ್ಶೆಗಳು', years: 'ವರ್ಷಗಳ ಅನುಭವ', yearsIn: c => `ವರ್ಷಗಳಿಂದ ${c} ನಲ್ಲಿ` },
  ml: { google: 'Google-ൽ', reviews: 'Google റിവ്യൂകൾ', rated: 'റേറ്റിംഗ്', counted: 'റിവ്യൂകൾ', years: 'വർഷത്തെ പരിചയം', yearsIn: c => `വർഷമായി ${c}-ൽ` },
  mr: { google: 'Google वर', reviews: 'Google रिव्ह्यू', rated: 'रेटिंग', counted: 'रिव्ह्यू', years: 'वर्षांचा अनुभव', yearsIn: c => `वर्षांपासून ${c} मध्ये` },
  bn: { google: 'Google-এ', reviews: 'Google রিভিউ', rated: 'রেটিং', counted: 'রিভিউ', years: 'বছরের অভিজ্ঞতা', yearsIn: c => `বছর ধরে ${c}-এ` },
  gu: { google: 'Google પર', reviews: 'Google રિવ્યૂ', rated: 'રેટિંગ', counted: 'રિવ્યૂ', years: 'વર્ષનો અનુભવ', yearsIn: c => `વર્ષથી ${c}માં` },
  pa: { google: 'Google ਤੇ', reviews: 'Google ਰਿਵਿਊ', rated: 'ਰੇਟਿੰਗ', counted: 'ਰਿਵਿਊ', years: 'ਸਾਲਾਂ ਦਾ ਤਜਰਬਾ', yearsIn: c => `ਸਾਲਾਂ ਤੋਂ ${c} ਵਿੱਚ` },
}
const wordsOf = (language?: string): FactWords => WORDS[language ?? ''] ?? ENGLISH

// A rating's words name where it was given: "on Justdial", "Justdial reviews" (the Google words with the place in).
const onSource = (words: string, source?: string) => (source ? words.replace('Google', source) : words)
const ratedOn = (w: FactWords, source?: string) => (source === OTHER_SOURCE ? w.rated : onSource(w.google, source))
const countedOn = (w: FactWords, source?: string) => (source === OTHER_SOURCE ? w.counted : onSource(w.reviews, source))

/** A label factStats wrote, in any language and for any source. */
export const isFactLabel = (label: string) =>
  [ENGLISH, ...Object.values(WORDS)].some(w => {
    const [before, after] = w.yearsIn('\n').split('\n')
    const sourced = ['Google', ...REVIEW_SOURCES].some(s => label === onSource(w.google, s) || label === onSource(w.reviews, s))
    return sourced || label === w.rated || label === w.counted || label === w.years || (label.length > before.length + after.length && label.startsWith(before) && label.endsWith(after))
  })

/** The numbers as short phrases, exactly as they may be written on the page. */
export const factPhrases = (f: StudioFacts | undefined, language?: string): string[] => factStats(f, language).map(s => `${s.value} ${s.label}`)

/** The same numbers as Stats for the numbers band. */
export function factStats(f: StudioFacts | undefined, language?: string): ShowcaseStat[] {
  const s = shownFacts(f)
  if (!s) return []
  const w = wordsOf(language)
  return [
    ...(s.rating !== undefined ? [{ value: `${ratingText(s.rating)}★`, label: ratedOn(w, s.source) }] : []),
    ...(s.reviewCount !== undefined ? [{ value: String(s.reviewCount), label: countedOn(w, s.source) }] : []),
    ...(s.yearsRunning !== undefined ? [{ value: `${s.yearsRunning}+`, label: s.city ? w.yearsIn(s.city) : w.years }] : []),
  ]
}

/** The prompt line that hands the facts over, or '' when there are none. */
export function factsText(f: StudioFacts | undefined, language?: string): string {
  const p = factPhrases(f, language)
  return p.length ? `Real facts from data, the only numbers you may state, written exactly like this: ${p.join('; ')}.` : ''
}

/** The digits the lint lets through (as written without commas): the shown facts' numbers. */
export function factNumbers(f: StudioFacts | undefined): Set<string> {
  const s = shownFacts(f)
  const out = new Set<string>()
  if (!s) return out
  if (s.rating !== undefined) {
    out.add(ratingText(s.rating))
    if (Number.isInteger(s.rating)) out.add(String(s.rating))
  }
  if (s.reviewCount !== undefined) out.add(String(s.reviewCount))
  if (s.yearsRunning !== undefined) out.add(String(s.yearsRunning))
  return out
}
