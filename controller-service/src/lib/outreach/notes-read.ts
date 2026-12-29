import { NOTE_FIELDS, type NoteField } from './notes-fields'
import { ask, asData, DATA_RULE } from './workflows/nodes/ai-util'

// Facts copied out of the notes typed for a lead into the inputs they belong in, before the call: only into empty
// inputs the workflow has, and only what stands in the text. Every value the model gives is found in the notes again
// before it counts; what is not there is dropped and reported, never filled.

export interface NotesRead {
  /** Input name → the value to fill; only inputs that were empty. */
  found: Partial<Record<NoteField, string | number>>
  /** What the model gave that the notes do not hold: left out. */
  dropped: { name: NoteField; value: string }[]
  /** The model could not be reached: only the map link was read. */
  error?: string
}

export type AskFn = (o: { system: string; user: string; maxTokens: number; hint?: 'fast'; json?: boolean }) => Promise<string>

const MAX_NOTES = 4000
const MAX_ITEMS = 8
const TEXT_MAX: Partial<Record<NoteField, number>> = { address: 300, city: 100, hours: 160, owner_name: 100, rating_source: 40 }

const MAPS = /https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|maps\.google\.[a-z.]+|(?:www\.)?google\.[a-z.]+\/maps)\S*/i

/** The first Google Maps link in the text, without the punctuation that closes a sentence around it. */
export function mapsLinkIn(text: string): string {
  const m = text.match(MAPS)
  return m ? m[0].replace(/[).,;:!?'"\]]+$/, '').slice(0, 500) : ''
}

const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()

/** The value stands in the text, letters and digits in the same order (case, punctuation and spacing aside). */
export const inText = (value: string, text: string): boolean => {
  const v = norm(value)
  return !!v && ` ${norm(text)} `.includes(` ${v} `)
}

/** Every number the text writes: decimals as such, grouped thousands joined ("1,200", "1.200"), "2k" as 2000. */
export function numbersIn(text: string): Set<number> {
  const out = new Set<number>()
  for (const m of text.normalize('NFKC').matchAll(/(\d+(?:[.,]\d+)*)(\s*[kK]\b)?/g)) {
    const raw = m[1]
    const k = m[2] ? 1000 : 1
    out.add(Number(raw.replace(/[.,]/g, '')) * k)
    if (/^\d+[.,]\d+$/.test(raw)) out.add(Math.round(Number(raw.replace(',', '.')) * k * 100) / 100)
  }
  return out
}

const asText = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const asNum = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(/,/g, '')) : NaN
  return Number.isFinite(n) ? n : null
}
const isEmpty = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && !v.trim())

const SYSTEM = [
  'You copy facts about one business out of notes someone wrote before calling it. Copy each value exactly as the notes write it; never add, guess, translate, complete or reword anything.',
  'A fact the notes do not state is null, a list they do not give is [].',
  'Answer with this JSON only: {"address": string|null, "city": string|null, "hours": string|null, "owner_name": string|null, "rating": number|null, "rating_source": string|null, "review_count": number|null, "years_running": number|null, "since_year": number|null, "customers_like": string[], "services": string[]}.',
  'rating: the star rating, 0 to 5. rating_source: where that rating is from, as named (Google, Justdial). review_count: how many reviews or ratings. years_running: years in business when the notes give a number of years; since_year: the year it started when the notes give one.',
  'customers_like: what customers praise or like most, each a short phrase copied from the notes. services: the products or services offered, each copied. owner_name: the owner\'s or contact person\'s name.',
  DATA_RULE,
].join('\n')

/**
 * Reads the notes into the empty inputs among `names` (the workflow's inputs). `have` is the row as it stands; filled
 * inputs are never touched. Never throws: without the model only the map link is read.
 */
export async function readNotes(notes: string, have: Record<string, unknown>, names: readonly string[], o: { now?: Date; ask?: AskFn } = {}): Promise<NotesRead> {
  const text = String(notes ?? '').slice(0, MAX_NOTES)
  const want = new Set(NOTE_FIELDS.filter(f => names.includes(f) && isEmpty(have[f])))
  const out: NotesRead = { found: {}, dropped: [] }
  if (!text.trim() || !want.size) return out
  if (want.has('google_maps_url')) {
    const url = mapsLinkIn(text)
    if (url) out.found.google_maps_url = url
    want.delete('google_maps_url')
  }
  if (!want.size) return out
  let raw: Record<string, unknown>
  try {
    const reply = await (o.ask ?? ask)({ system: SYSTEM, user: asData(text, 'notes'), maxTokens: 600, hint: 'fast', json: true })
    const parsed = JSON.parse(reply.replace(/^```(?:json)?\s*|\s*```$/g, ''))
    raw = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return { ...out, error: 'notes_unread' }
  }
  const nums = numbersIn(text)
  const drop = (name: NoteField, value: unknown) => {
    const v = Array.isArray(value) ? value.join(', ') : String(value ?? '')
    if (v.trim()) out.dropped.push({ name, value: v.slice(0, 200) })
  }

  for (const f of ['address', 'city', 'hours', 'owner_name'] as const) {
    if (!want.has(f)) continue
    const v = asText(raw[f], TEXT_MAX[f] ?? 200)
    if (!v) continue
    if (inText(v, text)) out.found[f] = v
    else drop(f, raw[f])
  }

  const rating = asNum(raw.rating)
  let ratingKept = false
  if (want.has('google_rating') && rating !== null) {
    if (rating > 0 && rating <= 5 && nums.has(Math.round(rating * 100) / 100)) {
      out.found.google_rating = rating
      ratingKept = true
    } else drop('google_rating', raw.rating)
  }
  // A source alone says nothing: it travels with the rating it belongs to.
  const source = asText(raw.rating_source, TEXT_MAX.rating_source ?? 40)
  if (want.has('rating_source') && source && (ratingKept || !isEmpty(have.google_rating))) {
    if (inText(source, text)) out.found.rating_source = source
    else drop('rating_source', raw.rating_source)
  }

  const count = asNum(raw.review_count)
  if (want.has('review_count') && count !== null) {
    if (Number.isInteger(count) && count > 0 && nums.has(count)) out.found.review_count = count
    else drop('review_count', raw.review_count)
  }

  if (want.has('years_running')) {
    const years = asNum(raw.years_running)
    const since = asNum(raw.since_year)
    const year = (o.now ?? new Date()).getFullYear()
    if (years !== null) {
      if (Number.isInteger(years) && years > 0 && years <= 150 && nums.has(years)) out.found.years_running = years
      else drop('years_running', raw.years_running)
    } else if (since !== null) {
      // "since 2010" is in the text; the years are that year's distance, nothing more.
      if (Number.isInteger(since) && since >= 1850 && since < year && nums.has(since)) out.found.years_running = year - since
      else drop('years_running', raw.since_year)
    }
  }

  for (const f of ['customers_like', 'services'] as const) {
    if (!want.has(f) || !Array.isArray(raw[f])) continue
    const items = (raw[f] as unknown[]).map(i => asText(i, 120)).filter(Boolean)
    const kept = items.filter(i => inText(i, text))
    const lost = items.filter(i => !inText(i, text))
    if (kept.length) out.found[f] = [...new Set(kept)].slice(0, MAX_ITEMS).join('\n')
    if (lost.length) drop(f, lost)
  }
  return out
}
