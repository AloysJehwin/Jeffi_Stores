import { cleanFacts, factStats, isFactLabel, shownFacts } from '@/lib/site/studio/facts'
import type { StudioFacts } from '@/lib/site/studio'
import type { ShowcaseReview, ShowcaseStat } from '@/lib/showcase/types'
import { cleanContent } from '@/lib/showcase/clean'
import { parsePastedReviews } from '@/lib/showcase/reviews-paste'
import { controlPlanePool } from '@/lib/tenant-registry'
import { corrections, jobName, otherBusinessThan, personSaid, saidBrief } from '../lead-facts'
import { readBrief, type OutreachBrief, type StoredBrief } from './brief'
import { speaks } from './sketch-copy'

// The real data a lead brings (its Google listing, how long it has run, its address and notes), kept on the contact
// (outreach_contacts.extra.facts) so every build reads the same. Sources, strongest first: what was stored, the lead
// row's own extra, then what a caller or workflow passes (the BuildSeed), which only fills gaps. Nothing here is invented.

export interface BuildFacts {
  rating?: number
  reviewCount?: number
  yearsRunning?: number
  address?: string
  mapsUrl?: string
  notes?: string
  /** Reviews pasted on the start form (the input `reviews`), as read (lib/showcase/reviews-paste.ts). */
  reviews?: ShowcaseReview[]
  /** Where rating and count were given when not Google: the start form's `rating_source`, or a summary in the pasted reviews. */
  ratingSource?: string
  /** Followers on a social page, as the notes or the start form give them ("2.3k followers on Instagram"). */
  followers?: number
  followersOn?: string
  /** Service titles the start form named (the input `services`), as written, at most 8. */
  services?: string[]
}

const rec = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : typeof v === 'number' ? String(v) : '')
const https = (v: unknown) => {
  const s = text(v, 500)
  return /^https:\/\/[a-z0-9.-]+(?::\d+)?(?:[/?#]\S*)?$/i.test(s) ? s : ''
}

const PAGES: [RegExp, string][] = [
  [/\binsta(?:gram)?\b/i, 'Instagram'],
  [/\bfacebook\b|\bfb\b/i, 'Facebook'],
  [/\byou\s?tube\b/i, 'YouTube'],
  [/\blinked\s?in\b/i, 'LinkedIn'],
  [/\btwitter\b|^x$/i, 'X'],
]
const COUNT = /(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)\s*(k|m|lakhs?|lacs?|l)?\b\+?/i
const SCALE: Record<string, number> = { k: 1e3, m: 1e6, l: 1e5, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5 }
const countOf = (m: RegExpExecArray) => Math.round(parseFloat(m[1].replace(/,/g, '')) * (SCALE[(m[2] ?? '').toLowerCase()] ?? 1))
const pageIn = (s: string) => PAGES.find(([re]) => re.test(s))?.[1]

/** Service titles from a list, or from text with one per line (else split by commas or semicolons); a bullet or list
 *  number before one is dropped, repeats too. */
export function servicesIn(v: unknown): string[] {
  const lines = typeof v === 'string' ? v.split(/\r?\n/) : []
  const parts: unknown[] = Array.isArray(v) ? v : lines.length > 1 ? lines : typeof v === 'string' ? v.split(/[,;]/) : []
  const out: string[] = []
  for (const p of parts) {
    const t = text(p, 120).replace(/^(?:[-*\u2022\u00b7]+|\d{1,2}[.)])\s*/, '').trim()
    if (t && !out.some(o => o.toLowerCase() === t.toLowerCase())) out.push(t)
  }
  return out.slice(0, 8)
}

/** A follower count with its page: a start-form value ("2.3k on Instagram"), else the first the notes state with the word. */
export function followersIn(given: unknown, on: unknown, notes: string): Pick<BuildFacts, 'followers' | 'followersOn'> {
  const one = (n: number, page?: string) => (n >= 1 && n <= 1e9 ? { followers: n, ...(page ? { followersOn: page } : {}) } : {})
  const v = text(given, 80)
  const m = v ? COUNT.exec(v) : null
  if (m) return one(countOf(m), pageIn(text(on, 40)) ?? pageIn(v))
  // Sentence by sentence (a decimal point is not an end), so the page named is the count's own.
  for (const part of notes.split(/[;|\n]+|\.(?!\d)/)) {
    const said = new RegExp(`${COUNT.source}\\s*(?:followers|subscribers|fans)\\b`, 'i').exec(part)
    if (said) return one(countOf(said), pageIn(part))
  }
  return {}
}

/** Facts from any one source's keys (either spelling: seed names or the sheet's snake_case). */
export function readFacts(src: unknown): BuildFacts {
  const r = rec(src)
  const nums = cleanFacts({ rating: r.rating ?? r.google_rating, reviewCount: r.reviewCount ?? r.review_count, yearsRunning: r.yearsRunning ?? r.years_running })
  const out: BuildFacts = { ...(nums?.rating !== undefined ? { rating: nums.rating } : {}), ...(nums?.reviewCount !== undefined ? { reviewCount: nums.reviewCount } : {}), ...(nums?.yearsRunning !== undefined ? { yearsRunning: nums.yearsRunning } : {}) }
  const address = text(r.address, 300)
  const mapsUrl = https(r.mapsUrl ?? r.google_maps_url)
  const notes = text(r.notes, 400)
  if (address) out.address = address
  if (mapsUrl) out.mapsUrl = mapsUrl
  if (notes) out.notes = notes
  Object.assign(out, followersIn(r.followers, r.followersOn ?? r.followers_on, text(r.notes, 2000)))
  const services = servicesIn(r.services)
  if (services.length) out.services = services
  // Pasted text is read once; what is stored is the list it gave.
  const pasted = typeof r.reviews === 'string' ? parsePastedReviews(r.reviews) : null
  const reviews = cleanContent({ reviews: pasted ? pasted.reviews : r.reviews }).reviews
  if (reviews.length) out.reviews = reviews
  if (pasted?.rating && out.rating === undefined && out.reviewCount === undefined) {
    const named = cleanFacts({ rating: pasted.rating.rating, reviewCount: pasted.rating.count, source: pasted.rating.source })
    if (named?.rating !== undefined) out.rating = named.rating
    if (named?.reviewCount !== undefined) out.reviewCount = named.reviewCount
    if (named?.source) out.ratingSource = named.source
  } else if (out.rating !== undefined || out.reviewCount !== undefined) {
    const source = cleanFacts({ rating: 5, source: r.ratingSource ?? r.rating_source })?.source
    if (source) out.ratingSource = source
  }
  return out
}

/** The reviews the start form gave for the lead, whether or not they still count. */
export const pastedReviews = (c: { extra?: unknown }, seed?: unknown): ShowcaseReview[] => readFacts(rec(c.extra).facts).reviews ?? readFacts(seed ?? {}).reviews ?? []

/** `over` on top of `base`: a value that is there replaces; a rating or count comes with its own source or none. */
export const mergeFacts = (base: BuildFacts, over: BuildFacts): BuildFacts => {
  const out: BuildFacts = { ...base, ...Object.fromEntries(Object.entries(over).filter(([, v]) => v !== undefined && v !== '')) }
  if ((over.rating !== undefined || over.reviewCount !== undefined) && !over.ratingSource) delete out.ratingSource
  if (over.followers !== undefined && !over.followersOn) delete out.followersOn
  return out
}

type FactsContact = { phone?: string | null; business_name?: string | null; address?: string | null; category?: string | null; city?: string | null; extra?: unknown }

/**
 * Without what described the business, trade or place a person has since corrected: another business or trade drops
 * the listing's numbers, notes and services (they were another lead's, or a template's example), another business or
 * place its address and map link.
 */
export function currentFacts(c: FactsContact, f: BuildFacts): BuildFacts {
  const stale = corrections(c)
  const out = { ...f }
  if (stale.trade || stale.name) {
    delete out.notes
    delete out.rating
    delete out.reviewCount
    delete out.ratingSource
    delete out.yearsRunning
    delete out.reviews
    delete out.followers
    delete out.followersOn
    delete out.services
  }
  if (stale.place || stale.name) {
    delete out.mapsUrl
    if (!personSaid(c, 'address')) delete out.address
  }
  return out
}

/**
 * What a contact holds: its stored facts over its lead row (address column, extra.notes, extra.google_maps_url,
 * extra.google_rating…), and over all of them the numbers a person said (extra.saidFacts: the years on a call).
 */
export function contactFacts(c: FactsContact): BuildFacts {
  const extra = rec(c.extra)
  const said = personSaid(c, 'address') && c.address ? readFacts({ address: c.address }) : {}
  return mergeFacts(currentFacts(c, mergeFacts(mergeFacts(readFacts({ address: c.address, ...extra }), readFacts(extra.facts)), said)), readFacts(extra.saidFacts))
}

/**
 * The brief with its gaps filled from what came with the lead: its category, address and opening hours, else those a run
 * was given (`given`). The site has or gets all of it, so none of it is asked for. What a person said wins, and what
 * described a business, trade or place they corrected is left out, as is what they asked us not to show.
 */
export function heldBrief(c: FactsContact, given?: unknown): StoredBrief {
  const run = rec(given)
  if (otherBusinessThan(c, jobName(run))) return saidBrief(c)
  const { whatTheyDo, address, hours, ...rest } = readBrief(c.extra)
  const extra = rec(c.extra)
  const stale = corrections(c)
  const moved = stale.place || stale.name
  const left: readonly string[] = rest.leaveOut ?? []
  const held = {
    whatTheyDo: stale.name && !personSaid(c, 'whatTheyDo') ? '' : whatTheyDo || text(c.category, 120) || text(run.category, 120),
    address: address || contactFacts(c).address || (moved ? '' : text(run.address, 300)),
    hours: hours || (moved ? '' : text(extra.hours ?? extra.opening_hours, 160) || text(run.hours ?? run.opening_hours, 160)),
  }
  return { ...rest, ...Object.fromEntries(Object.entries(held).filter(([k, v]) => v && !left.includes(k))) }
}

/** What an agent may count as known: what they told us (`known`), and beside it what came with the lead (`onFile`). */
export function knownFacts(c: FactsContact, given?: unknown): { known: Omit<OutreachBrief, 'language'>; onFile: Pick<OutreachBrief, 'whatTheyDo' | 'address' | 'hours'> } {
  const known = saidBrief(c)
  const held = heldBrief(c, given)
  return { known, onFile: Object.fromEntries((['whatTheyDo', 'address', 'hours'] as const).filter(k => held[k] && !known[k]).map(k => [k, held[k]])) }
}

/** The numbers as the studio takes them (with the city), only those worth showing. */
export function studioFactsOf(f: BuildFacts, city?: string | null): StudioFacts | undefined {
  return shownFacts(cleanFacts({ rating: f.rating, reviewCount: f.reviewCount, source: f.ratingSource, yearsRunning: f.yearsRunning, city: city ?? undefined }))
}

/** Fewer followers than this say little: not shown. */
const FOLLOWERS_SHOWN = 500
const compact = (n: number) => {
  const [x, unit] = n >= 1e6 ? [n / 1e6, 'M'] : n >= 1e3 ? [n / 1e3, 'k'] : [n, '']
  return `${x >= 10 || !unit ? Math.round(x) : Math.round(x * 10) / 10}${unit}`
}
const FOLLOWER_LABEL = /^(?:followers|subscribers)(?: on (?:Instagram|Facebook|YouTube|LinkedIn|X))?$/

/** The follower count as a stat ("2.3k followers on Instagram"), on an English site only. */
export function followerStats(f: BuildFacts, language?: string | null): ShowcaseStat[] {
  if (language || !f.followers || f.followers < FOLLOWERS_SHOWN) return []
  const word = f.followersOn === 'YouTube' ? 'subscribers' : 'followers'
  return [{ value: compact(f.followers), label: f.followersOn ? `${word} on ${f.followersOn}` : word }]
}

/** The numbers as Stats ("4.6★ on Google", "312 Google reviews", "12+ years in Madurai", "2.3k followers on Instagram"), in the site's language (a locale code). */
export const factStatsOf = (f: BuildFacts, city?: string | null, language?: string | null): ShowcaseStat[] => [
  ...factStats(studioFactsOf(f, city), language ?? undefined),
  ...followerStats(f, language),
]

/** The highlights' own numbers, noted in English, on a site in another language: the years in its words, any other only when it was noted in them. */
export const ownStatsIn = (own: ShowcaseStat[], language: string | null): ShowcaseStat[] =>
  !language ? own : own.flatMap(s => (/year/i.test(s.label) ? factStats(cleanFacts({ yearsRunning: s.value }), language) : speaks(s.label, false) ? [s] : []))

/** The fact stats first, then the highlights' own where they say something else (no second years line), at most four. */
export function mergeStats(facts: ShowcaseStat[], own: ShowcaseStat[]): ShowcaseStat[] {
  const years = (s: ShowcaseStat) => /year/i.test(s.label) || (isFactLabel(s.label) && s.value.endsWith('+'))
  const hasYears = facts.some(years)
  const rest = own.filter(s => !(hasYears && years(s)) && !facts.some(f => f.label.toLowerCase() === s.label.toLowerCase()))
  return [...facts, ...rest].slice(0, 4)
}

/** A stat the listing's numbers made (factStats), not the owner's own. */
export const isFactStat = (s: ShowcaseStat) => isFactLabel(s.label) || FOLLOWER_LABEL.test(s.label)

/** A designed site's numbers again: the listing's as known now (`stats`), then the owner's own; false when nothing changed. */
export async function refreshFactStats(site: { id: string; content?: { stats?: ShowcaseStat[] } | null }, stats: ShowcaseStat[]): Promise<boolean> {
  const have = site.content?.stats ?? []
  const next = mergeStats(stats, have.filter(s => !isFactStat(s)))
  if (JSON.stringify(next) === JSON.stringify(have)) return false
  const r = await controlPlanePool().query(
    `UPDATE showcase_sites SET content = COALESCE(content, '{}'::jsonb) || jsonb_build_object('stats', $2::jsonb), updated_at = now()
     WHERE id = $1 AND COALESCE(content->'stats', '[]'::jsonb) = $3::jsonb`,
    [site.id, JSON.stringify(next), JSON.stringify(have)]
  )
  return (r.rowCount ?? 0) > 0
}

/** Pasted reviews on a site that has none yet, so the first link shows them. */
export async function writeReviews(siteId: string, reviews: ShowcaseReview[] | undefined): Promise<void> {
  if (!reviews?.length) return
  await controlPlanePool().query(
    `UPDATE showcase_sites SET content = COALESCE(content, '{}'::jsonb) || jsonb_build_object('reviews', $2::jsonb), updated_at = now()
     WHERE id = $1 AND (CASE WHEN jsonb_typeof(content->'reviews') = 'array' THEN jsonb_array_length(content->'reviews') ELSE 0 END) = 0`,
    [siteId, JSON.stringify(reviews)]
  )
}

/** Pasted reviews off a site once they turn out to be another business's: only while it shows exactly them. */
export async function dropReviews(siteId: string, reviews: ShowcaseReview[]): Promise<void> {
  if (!reviews.length) return
  await controlPlanePool().query(`UPDATE showcase_sites SET content = content || '{"reviews": []}'::jsonb, updated_at = now() WHERE id = $1 AND content->'reviews' = $2::jsonb`, [siteId, JSON.stringify(reviews)])
}

/** Writes the fact stats into the site's numbers when it has none yet (never over stats already there). */
export async function writeFactStats(siteId: string, stats: ShowcaseStat[]): Promise<void> {
  if (!stats.length) return
  await controlPlanePool().query(
    `UPDATE showcase_sites SET content = COALESCE(content, '{}'::jsonb) || jsonb_build_object('stats', $2::jsonb), updated_at = now()
     WHERE id = $1 AND (CASE WHEN jsonb_typeof(content->'stats') = 'array' THEN jsonb_array_length(content->'stats') ELSE 0 END) = 0`,
    [siteId, JSON.stringify(stats)]
  )
}
