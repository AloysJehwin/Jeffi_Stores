import { LANGUAGES, type OutreachLanguage } from './types'
import { perLanguage, voiceText } from './voice-catalog'

// The showcase-offer call script (plan §0, §2): persona, system prompt, greeting and every line the controller speaks
// itself (tool replies are spoken verbatim by voice-service, so success is only ever claimed from here, after ok).
// The lines' words are in the `voice` catalog. Bump SCRIPT_VERSION on any wording change, here or there: consent
// evidence cites it.
export const SCRIPT_VERSION = 'showcase-offer/2026-12-09.1'

/** The persona rule, word for word from the Outreach contract. */
export const PERSONA_RULE =
  'The caller uses a human name and a natural voice. It does not volunteer that it\'s an AI, but if sincerely asked it says truthfully that it is Jeffi Stores\' AI assistant, and it never claims to be human. It announces recording ("this call may be recorded so we get your details right") before anything is recorded.'

export const isLanguage = (v: unknown): v is OutreachLanguage => LANGUAGES.includes(v as OutreachLanguage)
export const asLanguage = (v: unknown): OutreachLanguage => {
  const base = typeof v === 'string' ? v.split('-')[0].toLowerCase() : ''
  return isLanguage(base) ? base : 'en'
}

export const LANGUAGE_NAMES: Record<OutreachLanguage, { english: string; native: string }> = {
  en: { english: 'English', native: 'English' },
  hi: { english: 'Hindi', native: 'हिन्दी' },
  ta: { english: 'Tamil', native: 'தமிழ்' },
  te: { english: 'Telugu', native: 'తెలుగు' },
  kn: { english: 'Kannada', native: 'ಕನ್ನಡ' },
  ml: { english: 'Malayalam', native: 'മലയാളം' },
  mr: { english: 'Marathi', native: 'मराठी' },
  bn: { english: 'Bengali', native: 'বাংলা' },
  gu: { english: 'Gujarati', native: 'ગુજરાતી' },
}

// A human name per language; the default Bulbul speakers are female voices, and the lines below use feminine forms.
export const PERSONA_NAMES: Record<OutreachLanguage, string> = {
  en: 'Priya',
  hi: 'Priya',
  ta: 'Kavya',
  te: 'Sravani',
  kn: 'Divya',
  ml: 'Anjali',
  mr: 'Sneha',
  bn: 'Riya',
  gu: 'Hetal',
}

export interface Who {
  business: string
  owner?: string | null
}

export interface Lines {
  greeting: (name: string, who: Who) => string
  greetingAgain: (name: string) => string
  pitch: (business: string) => string
  consentAsk: string
  aiAnswer: string
  previewSent: string
  previewLater: string
  consentNeeded: string
  failedSoft: string
  changeDone: string
  changeFailed: string
  publishNeedsConsent: string
  published: string
  publishedNoLinks: string
  publishFailed: string
  buildBusy: string
  /** Said after buildBusy when they said yes to going live: it goes live when the design ends. */
  publishLater: string
  buildNeedsMore: string
  needContact: string
  /** Said when a number they gave could not be saved: ask for it again, never say it was saved. */
  numberAgain: string
  callback: (when: string) => string
  callbackCapped: string
  callbackAskTime: string
  notInterested: string
  wrongNumber: string
  optedOut: string
  switching: string
  apologyWhatsApp: string
  apologyCallBack: string
}

export const LINES: Record<OutreachLanguage, Lines> = perLanguage<Lines>(t => ({
  greeting: (name, w) => (w.owner ? t('call.greeting.owner', { name, owner: w.owner, business: w.business }) : t('call.greeting.business', { name, business: w.business })),
  greetingAgain: name => t('call.greeting.again', { name }),
  pitch: business => t('call.pitch', { business }),
  consentAsk: t('call.consentAsk'),
  aiAnswer: t('call.aiAnswer'),
  previewSent: t('call.previewSent'),
  previewLater: t('call.previewLater'),
  consentNeeded: t('call.consentNeeded'),
  failedSoft: t('call.failedSoft'),
  changeDone: t('call.changeDone'),
  changeFailed: t('call.changeFailed'),
  publishNeedsConsent: t('call.publishNeedsConsent'),
  published: t('call.published'),
  publishedNoLinks: t('call.publishedNoLinks'),
  publishFailed: t('call.publishFailed'),
  buildBusy: t('call.buildBusy'),
  publishLater: t('call.publishLater'),
  buildNeedsMore: t('call.buildNeedsMore'),
  needContact: t('call.needContact'),
  numberAgain: t('call.numberAgain'),
  callback: when => t('call.callback', { when }),
  callbackCapped: t('call.callbackCapped'),
  callbackAskTime: t('call.callbackAskTime'),
  notInterested: t('call.notInterested'),
  wrongNumber: t('call.wrongNumber'),
  optedOut: t('call.optedOut'),
  switching: t('call.switching'),
  apologyWhatsApp: t('apology.whatsapp'),
  apologyCallBack: t('apology.callBack'),
}))

export const lines = (language: unknown): Lines => LINES[asLanguage(language)]

/** "Tuesday, 5:00 pm" in the call's language, IST. */
export function spokenTime(at: Date, language: unknown): string {
  return new Intl.DateTimeFormat(`${asLanguage(language)}-IN`, {
    weekday: 'long',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(at)
}

export const istStamp = (d: Date) =>
  new Intl.DateTimeFormat('en-IN', { dateStyle: 'full', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(d)

export interface KnownBrief {
  whatTheyDo?: string
  audience?: string
  highlights?: string[]
  contact?: { phone?: string; email?: string; whatsapp?: string }
  hours?: string
  address?: string
  style?: string
}

export interface PromptContext {
  language: OutreachLanguage
  personaName: string
  business: string
  owner?: string | null
  category?: string | null
  city?: string | null
  now: Date
  /** a previous answered call with this contact (a callback or a language-switch redial) */
  continuing: boolean
  consentWhatsApp: boolean
  previewStarted: boolean
  published: boolean
  known: KnownBrief
  /** What the workflow told the agent about this call, and its extra instruction. */
  facts?: Record<string, string | number | boolean>
  instruction?: string
}

/** "google_rating" -> "Google rating". */
export const humanizeKey = (k: string): string => {
  const t = k.replace(/[_\-\s]+/g, ' ').trim().toLowerCase()
  return t ? t[0].toUpperCase() + t.slice(1) : k
}

// A listing's facts that describe one business, trade and place.
export const LISTING_FACTS = ['google_rating', 'rating', 'review_count', 'reviews', 'reviewCount', 'years_running', 'yearsRunning', 'notes']
export const PLACE_FACTS = ['address', 'google_maps_url', 'maps_url', 'mapsUrl']
const LISTING_KEYS = new Set([...LISTING_FACTS, ...PLACE_FACTS])

const LISTING_RULE =
  "These come from a public listing that may be another business's. Until they agree it is their business, do not mention any of them as theirs; to use one, ask first (for example whether that is them on Google Maps)."

/**
 * The "What we know about them" and "For this call" blocks of a prompt; '' when there is nothing to say. With
 * `listing: 'unconfirmed'` a listing's numbers and place get their own block, held back until they agree it is theirs.
 */
export function factsBlock(facts?: Record<string, string | number | boolean>, instruction?: string, note = '', opts: { listing?: 'confirmed' | 'unconfirmed' } = {}): string {
  const all = Object.entries(facts ?? {})
  const held = opts.listing === 'unconfirmed' ? all.filter(([k]) => LISTING_KEYS.has(k)) : []
  const row = ([k, v]: [string, string | number | boolean]) => `- ${humanizeKey(k)}: ${v}`
  const rows = all.filter(e => !held.includes(e)).map(row)
  const parts: string[] = []
  if (rows.length) parts.push(`## What we know about them${note ? ` ${note}` : ''}\n${rows.join('\n')}`)
  if (held.length) parts.push(`## From a public listing, not confirmed\n${held.map(row).join('\n')}\n${LISTING_RULE}`)
  if (instruction?.trim()) parts.push(`## For this call\n${instruction.trim()}`)
  return parts.join('\n\n')
}

export const knownLines = (k: KnownBrief): string[] => {
  const out: string[] = []
  if (k.whatTheyDo) out.push(`- What they do: ${k.whatTheyDo}`)
  if (k.audience) out.push(`- Customers: ${k.audience}`)
  if (k.highlights?.length) out.push(`- Highlights: ${k.highlights.join('; ')}`)
  if (k.hours) out.push(`- Hours: ${k.hours}`)
  if (k.address) out.push(`- Address: ${k.address}`)
  const c = k.contact
  if (c && (c.phone || c.email || c.whatsapp)) out.push(`- Contact for the site: ${[c.phone, c.whatsapp, c.email].filter(Boolean).join(', ')}`)
  if (k.style) out.push(`- Style: ${k.style}`)
  return out
}

export const greeting = (p: Pick<PromptContext, 'language' | 'personaName' | 'business' | 'owner' | 'continuing'>): string =>
  p.continuing ? LINES[p.language].greetingAgain(p.personaName) : LINES[p.language].greeting(p.personaName, { business: p.business, owner: p.owner })

// Task agents calling a store's customers: the greeting and the closing line stay in code too (the recording notice
// comes first).
export const shopperGreeting = (p: { language: OutreachLanguage; personaName: string; store: string; name: string | null; continuing: boolean }): string => {
  const t = voiceText(p.language)
  const values = { persona: p.personaName, store: p.store }
  if (p.continuing) return t('shopper.greeting.again', values)
  return p.name ? t('shopper.greeting.named', { ...values, name: p.name }) : t('shopper.greeting.anonymous', values)
}

/** The line spoken when setOutcome ends a call. */
export const shopperBye = (language: OutreachLanguage): string => voiceText(language)('shopper.bye')
