import { createHash } from 'crypto'
import { kindInWords } from '@/lib/site/themes/showcase/trades'
import type { UiStyleId } from '@/lib/site/studio/ui-styles'
import type { ShowcaseStat } from '@/lib/showcase/types'
import type { OutreachBrief } from './brief'

// The sketch's words from the brief, deterministic and pure (no AI, no invention): a clean profession and tagline, the
// description once, services from the offerings the owner listed, numbers from the highlights, and the stock-photo
// searches and palette for the kind of business. build/sketch-content.ts writes them; brief.ts businessWith uses them.

const clean = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '')
const cutEnd = (s: string) => clean(s).replace(/[\s.,;:!?\-–—…]+$/u, '')
export const capFirst = (s: string) => s.replace(/^\p{Ll}/u, c => c.toUpperCase())
const lowerFirst = (s: string) => (/^\p{Lu}\p{Ll}/u.test(s) && !/^(?:I|We)\b/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s)
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const firstSentence = (s: string) => clean(s).split(/(?<=[.!?])\s/)[0] ?? ''
const dedupe = (list: string[]) => list.filter((x, i) => list.findIndex(y => y.toLowerCase() === x.toLowerCase()) === i)

/** A description as one tidy sentence: capital first, one full stop at the end. */
export function sentence(s: string): string {
  const t = clean(s).replace(/[\s,;:\-–—…]+$/u, '')
  return t ? capFirst(/[.!?]$/.test(t) ? t : `${t}.`) : ''
}

const GENERIC_CATEGORY = /^(?:establishment|point of interest|business|local business|store|shop|service|services|company)$/i

/** The contact's category as a name ("car_dealer" -> "Car dealer"), '' when it says nothing. */
export function categoryName(c: string | null | undefined): string {
  const t = clean(String(c ?? '').replace(/_+/g, ' '))
  return !t || t.length > 60 || GENERIC_CATEGORY.test(t) ? '' : capFirst(t)
}

// Where a noun phrase ends: a preposition or a relative word, or any punctuation.
const STOP = /\s+(?:in|at|near|across|around|for|from|with|to|since|based|located|offering|that|who|which|where|serving|specialis\w+|providing|selling)\b.*$|[,:;.—–(].*$/i
const upTo = (s: string) => cutEnd(s.replace(STOP, ''))
const np = (s: string) => {
  const x = upTo(s)
  return x && x.length <= 50 && x.split(' ').length <= 6 ? capFirst(x) : ''
}
const DETERMINERS = /^(?:(?:all\s+(?:kinds|types|sorts)\s+of|different\s+(?:kinds|types)\s+of)\s+|(?:a|an|the|all|our|many|various|different|every|any|good|quality)\s+)+/i
const objectOf = (s: string) => upTo(s).replace(/\s+(?:and|&|or)\s+.*$/i, '').replace(DETERMINERS, '').split(' ').slice(0, 3).join(' ')
const singular = (w: string) => (/ies$/i.test(w) && w.length > 4 ? w.slice(0, -3) + 'y' : /(?:sses|xes|ches|shes)$/i.test(w) ? w.slice(0, -2) : /(?:ss|us|is)$/i.test(w) || !/s$/i.test(w) || w.length < 4 ? w : w.slice(0, -1))

const BE = /^(?:we(?:'re|\s+are|\s+run|\s+own|\s+operate|\s+have|\s+manage)|i(?:'m|\s+am|\s+run|\s+own|\s+operate|\s+have)|this is|it(?:'s|\s+is))\s+(?:(?:a|an|the|your|our)\s+)?(.+)$/i
const SUBJECT = /^(?:we|i|they)\s+(?:(?:also|mainly|mostly|currently|proudly|basically|primarily|just|actually|only|specifically|really|generally|usually|largely)\s+){0,2}/i
const VERB = /^(re-?sell(?:s|ing)?|sell(?:s|ing)?|trad(?:e|es|ing)(?: in)?|deal(?:s|ing)? in|buy(?:s|ing)? (?:and|&) sell(?:s|ing)?|mak(?:e|es|ing)|manufactur(?:e|es|ing)|bak(?:e|es|ing)|craft(?:s|ing)?|repair(?:s|ing)?|fix(?:es|ing)?|servic(?:e|es|ing)|rent(?:s|ing)?(?: out)?|hir(?:e|es|ing)(?: out)?|teach(?:es|ing)?|train(?:s|ing)?|coach(?:es|ing)?)\s+(.+)$/i
// A bare verb with no subject is read as a verb only when it cannot be a noun ("Repair shop"); "Sells phones" can't.
const SAFE_BARE = /^(?:re-?sells?|sells?|deals? in|buys? (?:and|&) sells?|bakes?|manufactures?|teach(?:es)?|makes|trades in)$/i

function verbNoun(verb: string): string | null {
  const v = verb.toLowerCase()
  if (/^re-?sell/.test(v)) return 'reseller'
  if (/^(?:trad|deal|buy)/.test(v)) return 'dealer'
  if (/^sell/.test(v)) return 'seller'
  if (/^(?:mak|manufactur|bak|craft)/.test(v)) return 'maker'
  if (/^(?:repair|fix|servic)/.test(v)) return 'repair'
  if (/^(?:rent|hir)/.test(v)) return 'rental'
  if (/^(?:teach|train|coach)/.test(v)) return 'teacher'
  return null
}

function verbParts(t: string): { verb: string; rest: string } | null {
  const sub = t.match(SUBJECT)
  const m = (sub ? t.slice(sub[0].length) : t).match(VERB)
  if (!m) return null
  const gerund = /^[a-z-]+ing\b/i.test(m[1])
  return sub || gerund || SAFE_BARE.test(m[1].toLowerCase()) ? { verb: m[1], rest: m[2] } : null
}

/** What they do as a noun phrase ("Car reseller", "Family-run bakery"), '' when the words do not give one. */
export function deriveProfession(text: string): string {
  const t = firstSentence(text)
  if (!t) return ''
  const be = t.match(BE)
  if (be) return np(be[1])
  const v = verbParts(t)
  if (v) {
    const noun = verbNoun(v.verb)
    const obj = objectOf(v.rest)
    if (!noun || !obj) return ''
    const words = obj.split(' ')
    if (noun !== 'teacher') words[words.length - 1] = singular(words[words.length - 1])
    return capFirst(`${words.join(' ')} ${noun}`)
  }
  return !/^(?:we|i|they|our|my)\b/i.test(t) && t.split(' ').length <= 8 ? np(t) : ''
}

const KEYWORD = /\b(?:offer(?:s|ing)?|sell(?:s|ing)?|re-?sell(?:s|ing)?|provid(?:e|es|ing)|includ(?:e|es|ing)|such as|specialis(?:e|es|ing) in|serv(?:e|es|ing)|deal(?:s|ing)? in|stock(?:s|ing)?|mak(?:e|es|ing)|repair(?:s|ing)?|cover(?:s|ing)?)\s+(.+)$/i
const RANGE = /\b(?:range|ranges|kinds?|types?|categories|budgets?|segments?|sizes?|varieties|grades?|styles?)\b/i

function splitList(tail: string): string[] {
  const out: string[] = []
  for (const raw of tail.split(/\s*(?:,|;|\band\b|&|\bor\b|\/)\s*/i)) {
    let x = cutEnd(raw.replace(/\s+(?:in|at|near|across|around|for|from|with|to|since|within|by|on)\s+.*$/i, ''))
    x = cutEnd(x.replace(/^(?:also|even|many|various|different|all|a|an|the|our|some|more|including|like)\s+/i, ''))
    if (x.length >= 2 && x.length <= 40 && x.split(' ').length <= 4 && !out.some(o => o.toLowerCase() === x.toLowerCase())) out.push(x)
  }
  return out
}

/**
 * The offerings the owner listed ("cakes, pastries and cookies"; "cars across all ranges: budget, mid-range and
 * premium" gives Budget cars, Mid-range cars, Premium cars). Only what the words list; [] otherwise.
 */
export function offerings(text: string): string[] {
  const s = firstSentence(text)
  const colon = s.indexOf(':')
  let tail = ''
  let head = ''
  if (colon > 0) {
    head = s.slice(0, colon)
    tail = s.slice(colon + 1)
  } else {
    const m = s.match(KEYWORD)
    if (m) tail = m[1]
    else {
      const bare = s.length <= 120 && !SUBJECT.test(s) ? splitList(s) : []
      return bare.length >= 3 ? bare.slice(0, 6).map(capFirst) : []
    }
  }
  const items = splitList(tail)
  if (items.length < 2) return []
  let obj = ''
  if (head && RANGE.test(head)) {
    const v = verbParts(head.replace(/^\s+/, ''))
    const o = objectOf(v ? v.rest : head)
    obj = o.split(' ').length <= 2 && !/\b(?:come|comes|are|is|have|has|do|does)\b/i.test(o) ? o : ''
  }
  // "budget, mid-range and premium cars": the last item already names the object.
  const named = obj ? new RegExp(`\\b${obj.replace(/s$/i, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?\\b`, 'i') : null
  return items.slice(0, 6).map(i => capFirst(obj && !named!.test(i) ? `${i} ${obj}` : i))
}

// "Over 50 years of experience" -> 50+ / Years of experience.
const SINCE = /\b(?:since|established(?: in)?|founded(?: in)?|est\.?)\s+((?:19|20)\d{2})\b/i
const NUM = /(?:^|[^\w.,])(?:(over|more than|above|upwards of|nearly|almost|around|about|close to)\s+)?(\d[\d,]*(?:\.\d+)?)\s*(\+|%|k\b|lakhs?|crores?|million)?\s*(.*)$/i

export interface Highlight {
  raw: string
  stat?: ShowcaseStat
  /** A short line for the services list when it is not a number. */
  title?: string
}

function titleOf(t: string): string | undefined {
  if (!t) return undefined
  if (t.length <= 70) return capFirst(t)
  const c = cutEnd(t.split(/[,;:–—]| - /)[0] ?? '')
  return c.length >= 8 && c.length <= 70 ? capFirst(c) : undefined
}

export function parseHighlight(raw: string): Highlight {
  const h = cutEnd(raw)
  const since = h.match(SINCE)
  if (since) return { raw: h, stat: { value: since[1], label: 'Established' } }
  const m = h.match(NUM)
  if (m) {
    const q = (m[1] ?? '').toLowerCase()
    const n = m[2].replace(/,$/, '')
    const unit = (m[3] ?? '').toLowerCase()
    let label = cutEnd(m[4]).replace(/^of\s+/i, '')
    const before = cutEnd(h.slice(0, m.index ?? 0))
    if (before && /^\w+ed$/i.test(before) && label.split(' ').length <= 2) label = `${label} ${before.toLowerCase()}`
    const year = /^(?:19|20)\d{2}$/.test(n)
    if (/^\p{L}/u.test(label) && !/^[x×]\d/i.test(label) && label.length >= 2 && label.split(' ').length <= 6 && n.replace(/\D/g, '').length <= 9 && !(year && !unit) && !/^(?:am|pm|a\.m|p\.m|o'clock|th|st|nd|rd|to)\b/i.test(label)) {
      let value = unit === '%' || unit === '+' || unit === 'k' ? n + unit : unit ? `${n} ${unit.replace(/s$/, '')}` : n
      if (/^(?:over|more than|above|upwards of)$/.test(q) && !/[+%]$/.test(value)) value += '+'
      else if (/^(?:nearly|almost|around|about|close to)$/.test(q)) value = `~${value}`
      return { raw: h, stat: { value: value.slice(0, 30), label: capFirst(label).slice(0, 80) } }
    }
  }
  return { raw: h, title: titleOf(h) }
}

/** A number as one line for a services list ("50+ years of experience"), for a theme that draws no numbers. */
export const statLine = (s: ShowcaseStat) => `${s.value} ${s.label.charAt(0).toLowerCase()}${s.label.slice(1)}`

export interface SketchCopy {
  profession: string
  tagline: string
  about: string
  /** Service titles: the offerings listed, then the highlights that are not numbers. */
  services: string[]
  stats: ShowcaseStat[]
}

/** Whether words can stand on the page: any on an English site, on one in another language only what is in a script of its own (what was noted on the call is English). */
export const speaks = (s: string | null | undefined, english: boolean) => !!s && (english || /(?!\p{Script=Latin})\p{L}/u.test(s))

/**
 * The sketch's words. `english` false (a site in another language) skips what reads English patterns and what was noted
 * in English: the profession is the category's, the tagline a short first sentence, the services only the highlights.
 * The profession is the category's unless it names another kind of business than what they said, else the one their
 * words give. A `tagline` given (the one inferred from the call, build/reconcile.ts) is used as it is.
 */
export function sketchCopy(b: OutreachBrief, o: { category?: string | null; city?: string | null; english?: boolean; tagline?: string | null } = {}): SketchCopy {
  const english = o.english !== false
  const what = clean(b.whatTheyDo)
  const cat = categoryName(o.category)
  const derived = what && english ? deriveProfession(what) : ''
  const profession = clashes(cat, what) ? derived : cat || derived
  const hl = (b.highlights ?? []).map(parseHighlight)
  const stats = hl.flatMap(h => (h.stat ? [h.stat] : [])).filter((s, i, a) => a.findIndex(x => x.label.toLowerCase() === s.label.toLowerCase()) === i).slice(0, 4)
  const features = hl.flatMap(h => (!h.stat && h.title ? [h.title] : []))
  const leftovers = hl.filter(h => !h.stat && !h.title && h.raw).map(h => sentence(h.raw))
  const services = dedupe([...(english && what ? offerings(what) : []), ...features]).slice(0, 8)

  let tagline = cutEnd(clean(o.tagline))
  const aud = english && !tagline ? cutEnd(clean(b.audience).replace(/^(?:for|to)\s+/i, '')) : ''
  if (aud && aud.length <= 80 && !/^(?:we|our|i)\b/i.test(aud)) tagline = `For ${lowerFirst(aud)}`
  const told = speaks(what, english) ? what : ''
  const first = told ? cutEnd(firstSentence(told)) : ''
  const firstAsTagline = !tagline && !!first && first.length <= 70 && norm(first) !== norm(profession)
  if (firstAsTagline) tagline = capFirst(first)
  const city = clean(o.city)
  if (!tagline && english && city && !norm(profession).includes(norm(city))) tagline = `Serving ${city}`

  // The description once: what is left of it when its first sentence is already the tagline.
  const rest = firstAsTagline ? clean(told.slice(firstSentence(told).length)) : told
  let about = rest ? (english ? sentence(rest) : rest) : ''
  if (about && (norm(about) === norm(profession) || norm(about) === norm(tagline))) about = ''
  if (leftovers.length && english) about = [about, leftovers.join(' ')].filter(Boolean).join('\n\n')
  return { profession, tagline, about, services, stats }
}

// What kind of business it is: the stock-photo searches (hero, story, two more) and the palette that looks right with
// those photos. Searches are places and objects, never people or brands.
export interface Kind {
  test: RegExp
  palette?: string
  photos: [string, string, string, string]
}

const KINDS: Kind[] = [
  { test: /\b(?:cars?|auto(?:mobiles?|motive)?|vehicles?|motors?|garage|bikes?|two[- ]?wheelers?|scooters?|tyres?|tires?|showroom)\b/i, palette: 'ocean', photos: ['used car showroom', 'car interior', 'car dealership', 'cars parked'] },
  { test: /\b(?:bakery|bakeries|cakes?|pastr(?:y|ies)|sweets?|mithai|confectioner\w*)\b/i, palette: 'sand', photos: ['bakery counter', 'fresh baked bread', 'cake display', 'pastries'] },
  { test: /\b(?:cafe|café|coffee|restaurants?|tiffin|catering|caterers?|kitchen|biryani|pizza|bistro|dhaba|snacks?|juice)\b/i, palette: 'sand', photos: ['restaurant interior', 'plated food', 'cafe table', 'coffee cup'] },
  { test: /\b(?:saloo?ns?|parlou?r|spa|makeup|beauty|barber|hair|bridal|mehndi)\b/i, palette: 'blush', photos: ['salon interior', 'hair salon chair', 'spa treatment', 'beauty products'] },
  { test: /\b(?:boutique|sarees?|clothes|clothing|garments?|tailor\w*|stitching|fashion|textiles?|apparel|kurtas?)\b/i, palette: 'blush', photos: ['clothing boutique', 'fabric rolls', 'saree shop', 'clothes rack'] },
  { test: /\b(?:jewel\w*|gold|silver|ornaments?)\b/i, palette: 'sand', photos: ['jewellery shop', 'gold jewellery', 'jewellery display', 'necklace closeup'] },
  { test: /\b(?:yoga|gym|fitness|wellness|ayurved\w*|herbal|meditation|zumba|pilates)\b/i, palette: 'sage', photos: ['yoga studio', 'gym equipment', 'wellness spa', 'yoga mat'] },
  { test: /\b(?:clinics?|dental|dentists?|doctors?|hospitals?|physio\w*|diagnostics?|pharmac\w*|medicals?|dermat\w*)\b/i, palette: 'ocean', photos: ['medical clinic reception', 'dental clinic', 'stethoscope desk', 'pharmacy shelves'] },
  { test: /\b(?:school|coaching|tuition|classes|academy|institute|tutors?|training|learning|college)\b/i, palette: 'ocean', photos: ['classroom desks', 'books and notebooks', 'library shelves', 'school building'] },
  { test: /\b(?:furniture|interiors?|carpent\w*|timber|woodwork|sofas?|mattress\w*|handicrafts?|decor|curtains?)\b/i, palette: 'sand', photos: ['furniture showroom', 'wooden furniture', 'living room interior', 'carpenter workshop'] },
  { test: /\b(?:electronics|mobiles?|(?:smart|cell|i-?)?phones?|laptops?|computers?|appliances?|cctv|ipads?|gadgets?|refurbished|televisions?|tvs?|chargers?)\b/i, palette: 'mono-ink', photos: ['electronics store', 'smartphones display', 'laptop desk', 'workshop tools'] },
  { test: /\b(?:nursery|plants?|garden\w*|florists?|flowers?)\b/i, palette: 'sage', photos: ['plant nursery', 'garden plants', 'flower shop', 'potted plants'] },
  { test: /\b(?:grocery|groceries|kirana|supermarket|vegetables?|fruits?|provisions?|organic|farm\w*|dairy)\b/i, palette: 'sage', photos: ['grocery store shelves', 'fresh vegetables', 'fruit market', 'organic produce'] },
  { test: /\b(?:photograph\w*|videograph\w*|studio|events?|decorators?)\b/i, palette: 'mono-ink', photos: ['photography studio', 'camera equipment', 'wedding decor', 'event stage'] },
  { test: /\b(?:plumb\w*|electricians?|electricals?|painters?|cleaning|pest|contractors?|construction|ac repair)\b/i, palette: 'mono-ink', photos: ['home repair tools', 'plumbing pipes', 'electrical work', 'paint roller'] },
  { test: /\b(?:real estate|propert(?:y|ies)|builders?|apartments?|realtors?)\b/i, palette: 'ocean', photos: ['apartment building', 'modern house', 'house keys', 'city skyline'] },
  { test: /\b(?:lawyers?|advocates?|law|accountants?|tax|consult\w*|finance|insurance|architects?)\b/i, palette: 'mono-ink', photos: ['office desk', 'law books', 'meeting room', 'modern office'] },
  { test: /\b(?:travels?|tours?|taxi|cab|holidays?|trek\w*)\b/i, palette: 'ocean', photos: ['travel destination', 'road trip', 'airplane window', 'beach holiday'] },
  { test: /\b(?:pets?|vets?|veterinary|dogs?|cats?)\b/i, palette: 'sage', photos: ['pet shop', 'dog portrait', 'veterinary clinic', 'cat sitting'] },
  { test: /\b(?:books?|stationery|print\w*|press|gifts?)\b/i, palette: 'sand', photos: ['bookstore shelves', 'stationery desk', 'printing press', 'gift shop'] },
  { test: /\b(?:hardware|paints?|tiles?|sanitary|cement|steel|building materials)\b/i, palette: 'mono-ink', photos: ['hardware store', 'power tools', 'building materials', 'paint cans'] },
]

// Broad names for the kinds above, in the same order: a contact's category when their words give no profession.
const KIND_LABELS = ['Vehicles', 'Bakery and sweets', 'Food and drink', 'Beauty and salon', 'Fashion and clothing', 'Jewellery', 'Fitness and wellness', 'Healthcare', 'Education and coaching', 'Furniture and interiors', 'Electronics and mobiles', 'Plants and flowers', 'Grocery', 'Photography and events', 'Home services', 'Real estate', 'Professional services', 'Travel', 'Pets', 'Books and gifts', 'Hardware']

/** The kind `text` names most often (the first of a tie), -1 for none. */
function kindIndex(text: string): number {
  let best = -1
  let most = 0
  KINDS.forEach((k, i) => {
    const n = text.match(new RegExp(k.test.source, 'gi'))?.length ?? 0
    if (n > most) {
      best = i
      most = n
    }
  })
  return best
}

export const kindOf = (text: string): Kind | null => KINDS[kindIndex(text)] ?? null

/** A broad name for the kind of business `text` names ("Electronics and mobiles"), '' for none. */
export const kindLabel = (text: string): string => KIND_LABELS[kindIndex(clean(text))] ?? ''

/** The category names another kind of business than what they said ("Sweet shop" for one that sells phones). */
export function clashes(category: string | null | undefined, what: string | null | undefined): boolean {
  const a = kindIndex(categoryName(category))
  const b = kindIndex(clean(what))
  return a >= 0 && b >= 0 && a !== b
}

/** The words that say what kind of business it is: what they said when it names one, else the category with it. */
export function kindText(category: string | null | undefined, what: string | null | undefined): string {
  const w = clean(what)
  return kindIndex(w) >= 0 ? w : `${categoryName(category)} ${w}`.trim()
}

// The UI styles (lib/site/studio/ui-styles.ts) that suit each kind above, in the same order; one is picked per lead.
const KIND_STYLES: UiStyleId[][] = [
  ['poster', 'bazaar', 'minimalist'], // cars
  ['crafted', 'playful', 'soft'], // bakery
  ['crafted', 'editorial', 'playful'], // cafe, restaurant
  ['soft', 'luxury', 'glass'], // salon
  ['editorial', 'luxury', 'soft'], // boutique
  ['luxury', 'editorial', 'crafted'], // jewellery
  ['soft', 'minimalist', 'glass'], // yoga, wellness
  ['minimalist', 'soft', 'glass'], // clinics
  ['soft', 'bazaar', 'minimalist'], // school, coaching
  ['editorial', 'crafted', 'minimalist'], // furniture
  ['glass', 'minimalist', 'poster'], // electronics
  ['crafted', 'soft', 'playful'], // nursery, florists
  ['bazaar', 'playful', 'crafted'], // grocery
  ['editorial', 'luxury', 'glass'], // photography, events
  ['poster', 'bazaar', 'minimalist'], // trades
  ['luxury', 'minimalist', 'glass'], // real estate
  ['minimalist', 'editorial', 'luxury'], // lawyers, consultants
  ['glass', 'playful', 'editorial'], // travel
  ['playful', 'soft', 'crafted'], // pets
  ['editorial', 'crafted', 'playful'], // books, gifts
  ['bazaar', 'poster', 'brutalist'], // hardware
]
const DEFAULT_STYLES: UiStyleId[] = ['soft', 'crafted', 'minimalist']

/** The styles that suit the kind of business in `text` (a default set when it is no known kind). */
export const stylesFor = (text: string): UiStyleId[] => kindInWords(text)?.looks ?? KIND_STYLES[kindIndex(text)] ?? DEFAULT_STYLES

/** One of the fitting styles, fixed for this seed (the lead's id), so neighbouring shops of one kind are not all alike. */
export function uiStyleFor(text: string, seed: string): UiStyleId {
  const list = stylesFor(text)
  return list[parseInt(createHash('sha256').update(seed).digest('hex').slice(0, 8), 16) % list.length]
}

/** The palette id (a minimalist one) that suits the kind of business in `text`, if it is a known kind. */
export const kindPalette = (text: string): string | null => kindOf(text)?.palette ?? null

/**
 * Four stock searches (hero, story, two more), each a list of fallbacks, best first; null when there is nothing to
 * search for. A known kind has its own (what they said first, then the category); otherwise the category or what they
 * do, plain.
 */
export function photoQueries(category: string | null | undefined, whatTheyDo: string | undefined): string[][] | null {
  const cat = categoryName(category)
  const what = clean(whatTheyDo)
  // The Showcase kinds first (themes/showcase/trades.ts): a sweet shop searches sweets, not a bakery's bread.
  const named = kindInWords(what) ?? kindInWords(cat)
  if (named) return named.photos.map(q => [...q])
  const kind = kindOf(kindText(category, what))
  if (kind) {
    const p = kind.photos
    return [[p[0], p[2]], [p[1]], [p[2]], [p[3]]]
  }
  const noun = (cat || (what ? deriveProfession(what) : '')).toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter(Boolean).slice(0, 3).join(' ')
  return noun.length >= 3 ? [[`${noun} shop`, noun], [noun], [`${noun} display`], [`${noun} store`]] : null
}
