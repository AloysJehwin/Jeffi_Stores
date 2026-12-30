import { createHash } from 'crypto'
import { cleanBusiness } from '@/lib/showcase/clean'
import { publicText } from '@/lib/showcase/public-text'
import type { ShowcaseBusiness } from '@/lib/showcase/types'
import type { StudioFacts, StudioInferred } from '@/lib/site/studio'
import { wrongScript } from '@/lib/site/studio/script-check'
import { clashes, kindText, sketchCopy, speaks, uiStyleFor } from './sketch-copy'

// The progressive brief a call fills in, kept on the contact (outreach_contacts.extra.brief) so a language-switch
// redial or a WhatsApp follow-up carries it over. Pure: merging, what is still missing, and what the sketch and the
// studio take from it.

export interface OutreachBrief {
  whatTheyDo?: string
  audience?: string
  highlights?: string[]
  contact?: { phone?: string; email?: string; whatsapp?: string }
  hours?: string
  address?: string
  style?: string
  /** The language the site's words are written in (English when unset). */
  language?: string
}

/**
 * What the consistency pass (build/reconcile.ts) inferred for what the call did not collect, kept apart from the brief
 * (outreach_contacts.extra.inferred): never a fact and never the owner's words, and only for the brief it was made from
 * (`brief`, its briefHash). What a person said always wins over it.
 */
export interface InferredBrief {
  profession?: string
  /** The kind of business as the site names it, on a site in another language than English. */
  kind?: string
  audience?: string
  mood?: string
  tagline?: string
  about?: string
  offerings?: { title: string; description?: string }[]
  standout?: string[]
  brief?: string
}

/** A detail that can come with the lead unasked, so they can also have it taken off. */
export type LeftOut = 'address' | 'hours'

/**
 * What is stored: the brief, change requests made before the full design (folded into the next build), the name and
 * place a person gave (lead-facts.ts), and what they asked us not to show (no value, never asked for again).
 */
export type StoredBrief = OutreachBrief & { changes?: string[]; said?: { businessName?: string; city?: string }; leaveOut?: LeftOut[] }

/** The order the caller asks in. `language` is never asked for. */
export const ASK_ORDER = ['whatTheyDo', 'audience', 'highlights', 'contact', 'hours', 'address', 'style'] as const satisfies readonly (keyof OutreachBrief)[]

const MAX = { whatTheyDo: 600, audience: 400, hours: 160, address: 300, style: 200, language: 20, highlight: 160, change: 300 }
const HIGHLIGHTS = 8
const CHANGES = 5

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const SAID = new Set<string>(['whatTheyDo', 'audience', 'style'])
const rec = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

function union(a: unknown, b: unknown, max: number, cap: number): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const v of [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : typeof b === 'string' ? [b] : [])]) {
    const s = text(v, max)
    if (s && !seen.has(s.toLowerCase())) {
      seen.add(s.toLowerCase())
      out.push(s)
    }
  }
  return out.slice(-cap)
}

/** The stored brief as read from the contact's extra (anything malformed dropped). */
export function readBrief(extra: unknown): StoredBrief {
  return mergeBriefs({}, rec(rec(extra).brief) as StoredBrief)
}

/** `partial` onto `base`: a non-empty value replaces, highlights and changes accumulate, contact merges per channel. */
export function mergeBriefs(base: StoredBrief, partial: Partial<StoredBrief>): StoredBrief {
  const p = rec(partial)
  const out: StoredBrief = {}
  const leaveOut = (['address', 'hours'] as const).filter(k => !text(p[k], MAX[k]) && [base.leaveOut, p.leaveOut].some(l => Array.isArray(l) && l.includes(k)))
  for (const k of ['whatTheyDo', 'audience', 'hours', 'address', 'style', 'language'] as const) {
    // A fact for the page only: a remark about the call or the job in it never reaches the site.
    const said = (v: string) => (SAID.has(k) ? publicText(v) : v)
    const v = said(text(p[k], MAX[k])) || said(text(base[k], MAX[k]))
    if (v && !(leaveOut as string[]).includes(k)) out[k] = v
  }
  if (leaveOut.length) out.leaveOut = leaveOut
  const highlights = union(base.highlights, p.highlights, MAX.highlight, HIGHLIGHTS).filter(h => publicText(h))
  if (highlights.length) out.highlights = highlights
  const contact: NonNullable<OutreachBrief['contact']> = {}
  const bc = rec(base.contact)
  const pc = rec(p.contact)
  for (const k of ['phone', 'email', 'whatsapp'] as const) {
    const v = text(pc[k], 200) || text(bc[k], 200)
    if (v) contact[k] = k === 'email' ? v.toLowerCase() : v
  }
  if (Object.keys(contact).length) out.contact = contact
  const changes = union(base.changes, p.changes, MAX.change, CHANGES)
  if (changes.length) out.changes = changes
  const said: NonNullable<StoredBrief['said']> = {}
  for (const k of ['businessName', 'city'] as const) {
    const v = text(rec(p.said)[k], 200) || text(rec(base.said)[k], 200)
    if (v) said[k] = v
  }
  if (Object.keys(said).length) out.said = said
  return out
}

/** The inferred brief on the contact's extra, only when it was made from `brief` as it is now. */
export function readInferred(extra: unknown, brief: StoredBrief): InferredBrief {
  const r = rec(rec(extra).inferred)
  if (!r.brief || r.brief !== briefHash(brief)) return {}
  const out: InferredBrief = { brief: String(r.brief) }
  for (const [k, max] of [['profession', 60], ['kind', 60], ['audience', 200], ['mood', 120], ['tagline', 90], ['about', 400]] as const) {
    const v = publicText(text(r[k], max))
    if (v) out[k] = v
  }
  const offerings = (Array.isArray(r.offerings) ? r.offerings : []).map(rec).map(o => ({ title: text(o.title, 60), description: text(o.description, 200) })).filter(o => o.title.length >= 3)
  if (offerings.length) out.offerings = offerings.slice(0, 6).map(o => (o.description ? o : { title: o.title }))
  const standout = union([], r.standout, 160, 4)
  if (standout.length) out.standout = standout
  return out
}

export function missingOf(b: StoredBrief): (keyof OutreachBrief)[] {
  const left: readonly string[] = b.leaveOut ?? []
  return ASK_ORDER.filter(k => !left.includes(k) && (k === 'highlights' ? !b.highlights?.length : k === 'contact' ? !Object.keys(b.contact ?? {}).length : !b[k]))
}

/** Enough for the full design: what they do (the ecom studio's minimum, with the name). Audience and highlights rebuild later. */
export const readyToBuild = (b: OutreachBrief) => !!b.whatTheyDo

/** What the design depends on; details shown live (contact, hours, address) don't count, so they never rebuild. */
export const briefHash = (b: StoredBrief) =>
  createHash('sha256')
    .update(JSON.stringify([b.whatTheyDo ?? '', b.audience ?? '', b.highlights ?? [], b.style ?? '', b.language ?? '', b.changes ?? [], ...(b.said ? [b.said] : [])]))
    .digest('hex')
    .slice(0, 16)

/** The notes the words are written with (write-words.ts): what they said, the listing's notes, then the check's guesses, marked. */
export function wordsNotesOf(b: StoredBrief, o: { notes?: string | null; inferred?: InferredBrief } = {}): string {
  const i = o.inferred ?? {}
  const guessed = [!b.audience && i.audience ? `who they serve: ${i.audience}` : '', i.standout?.length ? `what stands out: ${i.standout.join('; ')}` : '', i.offerings?.length ? `what they offer: ${i.offerings.map(x => x.title).join(', ')}` : ''].filter(Boolean)
  return [
    b.whatTheyDo ? `What they do, in their words: ${b.whatTheyDo}.` : '',
    b.audience ? `Who they serve: ${b.audience}.` : '',
    b.highlights?.length ? `What stands out, in the owner's words: ${b.highlights.join('; ')}.` : '',
    b.changes?.length ? `The owner asked for: ${b.changes.join('; ')}.` : '',
    b.style ? `The look they like: ${b.style}.` : '',
    o.notes ? `From their listing: ${o.notes}` : '',
    guessed.length ? `Guessed from the call, never said, so only a hint: ${guessed.join('; ')}.` : '',
  ]
    .filter(Boolean)
    .join(' ')
}

/** What the words are written from: what they do. Another trade writes them again (mergeBrief); the other details show where the page shows them. */
export const wordsHash = (b: StoredBrief) => createHash('sha256').update((b.whatTheyDo ?? '').trim().toLowerCase()).digest('hex').slice(0, 16)

const LANGUAGE_NAMES: Record<string, string> = { hi: 'Hindi', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam', mr: 'Marathi', bn: 'Bengali', gu: 'Gujarati', pa: 'Punjabi' }

/** The site's language by name, null for English. Accepts a code or a name. */
export function siteLanguage(b: OutreachBrief): string | null {
  const l = (b.language ?? '').trim().toLowerCase()
  if (!l || l === 'en' || l.startsWith('english')) return null
  return LANGUAGE_NAMES[l.slice(0, 2)] ?? Object.values(LANGUAGE_NAMES).find(n => n.toLowerCase() === l) ?? null
}

/** The locale code of the site's language ('hi', 'ta'), null for English. */
export function siteLanguageCode(b: OutreachBrief): string | null {
  const name = siteLanguage(b)
  return name ? (Object.entries(LANGUAGE_NAMES).find(([, n]) => n === name)?.[0] ?? null) : null
}

// A look the owner names, as the design style that matches it.
const NAMED_STYLE: [RegExp, string][] = [
  [/\b(luxur\w*|premium|elegant|classy|royal|upscale)\b/i, 'luxury'],
  [/\b(raw|brutal\w*|street)\b/i, 'brutalist'],
  [/\b(bold|loud|bright|vibrant|colou?rful|fun|playful|young|energetic)\b/i, 'playful'],
  [/\b(simple|clean|minimal\w*|plain|subtle|understated)\b/i, 'minimalist'],
  [/\b(modern|sleek|tech|futuristic|glass|glossy|trendy|stylish)\b/i, 'glass'],
  [/\b(warm|traditional|heritage|homely|cosy|cozy|rustic|handmade|welcoming)\b/i, 'crafted'],
]

// What the studio labels as inferred: the call's guesses, under what the owner said.
function studioInferred(i: InferredBrief, b: StoredBrief): StudioInferred | undefined {
  const out: StudioInferred = {
    ...(i.profession ? { kind: i.profession } : {}),
    ...(!b.audience && i.audience ? { audience: i.audience } : {}),
    ...(!b.style && i.mood ? { mood: i.mood } : {}),
    ...(i.offerings?.length ? { offerings: i.offerings.map(o => o.title) } : {}),
    ...(i.standout?.length ? { standout: i.standout } : {}),
    ...(i.tagline ? { tagline: i.tagline } : {}),
  }
  return Object.keys(out).length ? out : undefined
}

/**
 * The studio's answers from the brief (merged over what the Details already give). With `o` (the lead's id as the seed,
 * its category, the real facts) the design style is set too: the one the owner's words name, else one of those that suit
 * the kind of business (what they said before the category), fixed per lead. `inferred` goes in the notes, marked.
 */
export function studioAnswersOf(b: StoredBrief, o?: { seed?: string; category?: string | null; facts?: StudioFacts; inferred?: InferredBrief }): Record<string, unknown> {
  const lang = siteLanguage(b)
  const code = siteLanguageCode(b)
  const style = o?.seed ? (NAMED_STYLE.find(([re]) => re.test(b.style ?? ''))?.[1] ?? uiStyleFor(kindText(o.category, b.whatTheyDo), o.seed)) : null
  const notes = [
    b.highlights?.length ? `What stands out, in the owner's words: ${b.highlights.join('; ')}.` : '',
    b.changes?.length ? `The owner asked for: ${b.changes.join('; ')}.` : '',
    lang ? `Write every word on the page in ${lang}.` : '',
  ].filter(Boolean)
  const inferred = o?.inferred ? studioInferred(o.inferred, b) : undefined
  return {
    ...(b.whatTheyDo ? { sell: b.whatTheyDo } : {}),
    ...(b.audience ? { audience: b.audience } : {}),
    ...(b.style ? { mood: b.style } : {}),
    ...(style ? { uiStyle: style } : {}),
    ...(o?.facts ? { facts: o.facts } : {}),
    ...(code ? { language: code } : {}),
    ...(notes.length ? { notes: notes.join(' ').slice(0, 800) } : {}),
    ...(inferred ? { inferred } : {}),
    // The site's about is written for them from the call, never their own words.
    aboutFrom: 'drafted',
  }
}

/**
 * The site's details with the brief's on top (cleaned as the Details step cleans them). The name and city stay unless a
 * person gave them. `category` is the contact's: a string (or null for none) lets the sketch's profession replace the one
 * shown, undefined only fills an empty one; a profession that names another kind of business than what they said goes
 * either way. `inferred` gives the tagline, and the about when their words give none; on a site in another language only
 * what is written in it, and an English tagline from before goes. A tagline, about or profession written in the site's
 * language (written before) stays rather than give way to one in another script, or to none on such a site.
 */
export function businessWith(current: ShowcaseBusiness, b: StoredBrief, category?: string | null, inferred: InferredBrief = {}): ShowcaseBusiness {
  const next = businessFrom(current, b, category, inferred)
  const code = siteLanguageCode(b)
  const kept = (['tagline', 'about', 'profession'] as const).filter(k => current[k] && !wrongScript(current[k], code) && (next[k] ? wrongScript(next[k], code) : !!code))
  return kept.length ? { ...next, ...Object.fromEntries(kept.map(k => [k, current[k]])) } : next
}

function businessFrom(current: ShowcaseBusiness, b: StoredBrief, category?: string | null, inferred: InferredBrief = {}): ShowcaseBusiness {
  const c = b.contact ?? {}
  const city = b.said?.city || current.city
  const english = siteLanguage(b) === null
  const guess = (k: 'tagline' | 'about' | 'kind') => (speaks(inferred[k], english) ? inferred[k]! : '')
  const copy = sketchCopy(b, { category, city, english, tagline: guess('tagline') })
  const left: readonly string[] = b.leaveOut ?? []
  const stale = !!current.profession && clashes(current.profession, b.whatTheyDo)
  // Written from the call: never a remark about the job (the owner's own typing is saved as typed).
  const about = publicText(copy.about || (b.whatTheyDo ? guess('about') : ''))
  const tagline = publicText(copy.tagline)
  return cleanBusiness({
    ...current,
    ...(b.said?.businessName ? { name: b.said.businessName } : {}),
    ...(b.said?.city ? { city: b.said.city } : {}),
    ...(tagline ? { tagline } : current.tagline && !speaks(current.tagline, english) ? { tagline: '' } : {}),
    ...(b.whatTheyDo || about ? { about } : {}),
    ...(copy.profession && (category !== undefined || !current.profession || stale) ? { profession: copy.profession } : stale ? { profession: '' } : {}),
    ...(!english && guess('kind') ? { profession: guess('kind') } : {}),
    ...(c.phone ? { phone: c.phone } : {}),
    ...(c.email ? { email: c.email } : {}),
    ...(c.whatsapp ? { whatsapp: c.whatsapp } : {}),
    ...(b.hours || left.includes('hours') ? { hours: b.hours ?? '' } : {}),
    ...(b.address ? { address: b.address } : left.includes('address') ? { address: '', mapUrl: '' } : {}),
    // English unless a person chose another: a language from before goes with the choice.
    language: siteLanguageCode(b) ?? '',
  })
}
