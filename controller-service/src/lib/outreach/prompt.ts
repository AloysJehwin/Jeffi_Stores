import { saysRecorded } from './recording-notice'
import { LANGUAGES, type OutreachLanguage } from './types'
import { perLanguage, voiceText } from './voice-catalog'

// The showcase-offer call script (plan §0, §2): persona, system prompt, greeting and every line the controller speaks
// itself (tool replies are spoken verbatim by voice-service, so success is only ever claimed from here, after ok).
// The lines' words are in the `voice` catalog. Bump SCRIPT_VERSION on any wording change, here or there: consent
// evidence cites it.
export const SCRIPT_VERSION = 'showcase-offer/2026-12-29.1'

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

/**
 * How each language is really spoken on the phone: the formal words to leave out and a line in the everyday mix. English
 * words are in English letters: Sarvam's voice asks for each language in its own script. No line opens with "oh, super!":
 * the agent copies what it reads here, so no line asks "how are you?": that waits for an answer the call does not need.
 */
export const SPOKEN: Partial<Record<OutreachLanguage, { formal: string; say: string[] }>> = {
  hi: { formal: 'नमस्कार, धन्यवाद, क्षमा कीजिए', say: ['Hello, उम्मीद है सब बढ़िया चल रहा है.', 'कोई बात नहीं, आराम से देख लीजिए.', 'तो website English में ही रखें, या हिंदी में?'] },
  ta: { formal: 'வணக்கம், நன்றி, மன்னிக்கவும், தேர்ந்தெடுக்கலாம்', say: ['Hello, நல்லா இருப்பீங்கன்னு நினைக்கிறேன்.', 'பரவால்லங்க, மெதுவா பாத்துட்டு சொல்லுங்க.', 'அப்போ website English-லயே இருக்கட்டுமா, இல்ல தமிழ்லயா?'] },
  te: { formal: 'నమస్కారం, ధన్యవాదాలు, క్షమించండి', say: ['Hello, బాగున్నారని అనుకుంటున్నా.', 'పర్లేదండి, నిదానంగా చూసి చెప్పండి.', 'మరి website English లోనే ఉంచమంటారా, లేక తెలుగులోనా?'] },
  kn: { formal: 'ನಮಸ್ಕಾರ, ಧನ್ಯವಾದ, ಕ್ಷಮಿಸಿ', say: ['Hello, ಚೆನ್ನಾಗಿದೀರಾ ಅಂದ್ಕೋತೀನಿ.', 'ಪರ್ವಾಗಿಲ್ಲ, ನಿಧಾನವಾಗಿ ನೋಡಿ ಹೇಳಿ.', 'ಹಾಗಾದ್ರೆ website English ನಲ್ಲೇ ಇರ್ಲಾ, ಇಲ್ಲ ಕನ್ನಡದಲ್ಲಾ?'] },
  ml: { formal: 'നമസ്കാരം, നന്ദി, ക്ഷമിക്കണം', say: ['Hello, സുഖമാണെന്ന് വിചാരിക്കുന്നു.', 'കുഴപ്പമില്ല, സമയമെടുത്ത് നോക്കിയിട്ട് പറഞ്ഞാ മതി.', 'എന്നാ website English-ൽ തന്നെ മതിയോ, അതോ മലയാളത്തിലോ?'] },
  mr: { formal: 'नमस्कार, धन्यवाद, क्षमस्व', say: ['Hello, सगळं मजेत असेल अशी आशा आहे.', 'हरकत नाही, सावकाश बघून सांगा.', 'मग website English मध्येच ठेवू, की मराठीत?'] },
  bn: { formal: 'নমস্কার, ধন্যবাদ, দুঃখিত', say: ['Hello, আশা করি ভালো আছেন।', 'কোনো অসুবিধা নেই, ধীরেসুস্থে দেখে বলুন।', 'তাহলে website English-এই থাকুক, নাকি বাংলায়?'] },
  gu: { formal: 'નમસ્કાર, આભાર, માફ કરશો', say: ['Hello, આશા છે તમે મજામાં હશો.', 'કંઈ વાંધો નહીં, શાંતિથી જોઈને કહેજો.', 'તો website English માં જ રાખીએ, કે ગુજરાતીમાં?'] },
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
  /** '' when we have no name for it. */
  business: string
  owner?: string | null
}

export interface Lines {
  greeting: (name: string, who: Who) => string
  /** The offer's opening, in one breath: who calls, the recording notice, why, and one question. `sent`: its link went out already. */
  opening: (name: string, who: Who & { sent?: boolean }) => string
  /** A call back after the line dropped. */
  openingCutOff: (name: string) => string
  greetingAgain: (name: string) => string
  /** They called us. */
  greetingCalled: (name: string) => string
  pitch: string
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
  /** Said when the team takes over a call, before it hangs up. */
  handedOff: string
  /** An incoming call nobody took. */
  missed: string
  apologyWhatsApp: string
  apologyCallBack: string
}

/** "Good morning", "Good afternoon" or "Good evening", by the time in India. */
export function helloAt(language: OutreachLanguage, at: Date = new Date()): string {
  const hour = new Date(at.getTime() + 330 * 60_000).getUTCHours()
  return voiceText(language)(`call.hello.${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}`)
}

export const LINES: Record<OutreachLanguage, Lines> = perLanguage<Lines>(t => ({
  greeting: (name, w) => t(`call.greeting.${w.business ? (w.owner ? 'owner' : 'business') : w.owner ? 'name' : 'nobody'}`, { name, owner: w.owner ?? '', business: w.business }),
  opening: (name, w) =>
    t(`call.opening.${w.sent && w.business ? 'sent' : w.business ? (w.owner ? 'owner' : 'business') : w.owner ? 'name' : 'nobody'}`, { name, owner: w.owner ?? '', business: w.business }),
  openingCutOff: name => t('call.opening.cutOff', { name }),
  greetingAgain: name => t('call.greeting.again', { name }),
  greetingCalled: name => t('call.greeting.called', { name }),
  pitch: t('call.pitch'),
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
  handedOff: t('call.handedOff'),
  missed: t('call.missed'),
  apologyWhatsApp: t('apology.whatsapp'),
  apologyCallBack: t('apology.callBack'),
}))

export const lines = (language: unknown): Lines => LINES[asLanguage(language)]

/** "Tuesday, 5 pm" in IST, for speech: English in every language, as people say a day and time on the phone. */
export const spokenTime = (at: Date): string =>
  new Intl.DateTimeFormat('en-IN', { weekday: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(at).replace(':00', '')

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
  /** The website's, when they chose another than English. */
  language?: string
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
export const LISTING_FACTS = ['google_rating', 'rating', 'rating_source', 'review_count', 'reviews', 'reviewCount', 'years_running', 'yearsRunning', 'notes', 'customers_like', 'services']
export const PLACE_FACTS = ['address', 'hours', 'opening_hours', 'google_maps_url', 'maps_url', 'mapsUrl']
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

/** The showcase-offer call opens with the offer in one breath even when an uploaded copy of its text lost `opening: offer`. */
export const opensWithOffer = (opening: string | undefined, name: string | undefined, kind: string | null | undefined): boolean =>
  opening === 'offer' || (name === 'showcase-offer' && kind !== 'owner')

/**
 * The first line of a call. `opening`: the skill opens with the offer in one breath (front matter `opening: offer`), its
 * question whether the link may go on WhatsApp, or, when it went already (`sent`), whether they saw it. `cutOff`: the last
 * call dropped, and this one goes on from there.
 */
export function greeting(
  p: Pick<PromptContext, 'language' | 'personaName' | 'business' | 'owner' | 'continuing'> & { called?: boolean; opening?: boolean; sent?: boolean; cutOff?: boolean },
): string {
  const L = LINES[p.language]
  if (p.called) return L.greetingCalled(p.personaName)
  if (p.cutOff) return L.openingCutOff(p.personaName)
  if (p.continuing) return L.greetingAgain(p.personaName)
  return p.opening ? L.opening(p.personaName, { business: p.business, owner: p.owner, sent: p.sent }) : L.greeting(p.personaName, { business: p.business, owner: p.owner })
}

/** An agent's own greeting, with the recording notice added (before its closing question) when it has none. */
export function withRecordingNotice(text: string, language: OutreachLanguage, announced = saysRecorded(text)): string {
  const said = text.trim()
  if (!said || announced) return said
  const notice = voiceText(language)('call.recordingNotice')
  const parts = said.split(/(?<=[.!?।])\s+/)
  return (/\?$/.test(said) ? [...parts.slice(0, -1), notice, parts[parts.length - 1]] : [...parts, notice]).join(' ')
}

// Task agents calling a store's customers: the greeting and the closing line stay in code too (the recording notice
// comes first).
export const shopperGreeting = (p: { language: OutreachLanguage; personaName: string; store: string; name: string | null; continuing: boolean; now?: Date }): string => {
  const t = voiceText(p.language)
  const values = { hello: helloAt(p.language, p.now), persona: p.personaName, store: p.store }
  if (p.continuing) return t('shopper.greeting.again', values)
  return p.name ? t('shopper.greeting.named', { ...values, name: p.name }) : t('shopper.greeting.anonymous', values)
}

/** The line spoken when setOutcome ends a call. */
export const shopperBye = (language: OutreachLanguage): string => voiceText(language)('shopper.bye')
