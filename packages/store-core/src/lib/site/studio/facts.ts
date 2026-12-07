import type { ShowcaseStat } from '../../showcase/types'
import type { StudioFacts } from './types'

// Facts that come from data, not from the model: a lead's Google rating and review count, the years the business has run.
// They reach the planner and the section writers as the only numbers they may state, the lint lets exactly these through
// (lint.ts), and they are drawn as Stats. A weak figure (a rating under 4, a handful of reviews) is not shown at all.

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
  return out.rating !== undefined || out.reviewCount !== undefined || out.yearsRunning !== undefined ? out : undefined
}

const ratingText = (n: number) => n.toFixed(1)

/** The numbers as short phrases, exactly as they may be written on the page. */
export function factPhrases(f: StudioFacts | undefined): string[] {
  const s = shownFacts(f)
  if (!s) return []
  return [
    ...(s.rating !== undefined ? [`${ratingText(s.rating)}★ on Google`] : []),
    ...(s.reviewCount !== undefined ? [`${s.reviewCount} Google reviews`] : []),
    ...(s.yearsRunning !== undefined ? [`${s.yearsRunning}+ years ${s.city ? `in ${s.city}` : 'in business'}`] : []),
  ]
}

/** The same numbers as Stats for the numbers band. */
export function factStats(f: StudioFacts | undefined): ShowcaseStat[] {
  const s = shownFacts(f)
  if (!s) return []
  return [
    ...(s.rating !== undefined ? [{ value: `${ratingText(s.rating)}★`, label: 'on Google' }] : []),
    ...(s.reviewCount !== undefined ? [{ value: String(s.reviewCount), label: 'Google reviews' }] : []),
    ...(s.yearsRunning !== undefined ? [{ value: `${s.yearsRunning}+`, label: `years ${s.city ? `in ${s.city}` : 'in business'}` }] : []),
  ]
}

/** The prompt line that hands the facts over, or '' when there are none. */
export function factsText(f: StudioFacts | undefined): string {
  const p = factPhrases(f)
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
