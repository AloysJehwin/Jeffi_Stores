import { saysRecorded } from './recording-notice'
import { LANGUAGES, type OutreachLanguage } from './types'
import { perLanguage, voiceText } from './voice-catalog'

// The showcase-offer call script (plan §0, §2): persona, system prompt, greeting and every line the controller speaks
// itself (tool replies are spoken verbatim by voice-service, so success is only ever claimed from here, after ok).
// The lines' words are in the `voice` catalog. Bump SCRIPT_VERSION on any wording change, here or there: consent
// evidence cites it.
export const SCRIPT_VERSION = 'showcase-offer/2026-12-27.1'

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
 * words are in English letters: Sarvam's voice asks for each language in its own script.
 */
export const SPOKEN: Partial<Record<OutreachLanguage, { formal: string; say: string[] }>> = {
  hi: { formal: 'नमस्कार, धन्यवाद, क्षमा कीजिए', say: ['Hello, कैसे हैं आप?', 'अरे वाह, बढ़िया! कब से चला रहे हैं shop?', 'तो website English में ही रखें, या हिंदी में?'] },
  ta: { formal: 'வணக்கம், நன்றி, மன்னிக்கவும்', say: ['Hello, எப்படி இருக்கீங்க?', 'அட, சூப்பர்ங்க! எவ்ளோ வருஷமா shop வச்சிருக்கீங்க?', 'அப்போ website English-லயே இருக்கட்டுமா, இல்ல தமிழ்லயா?'] },
  te: { formal: 'నమస్కారం, ధన్యవాదాలు, క్షమించండి', say: ['Hello, ఎలా ఉన్నారు?', 'అవునా, super అండి! Shop పెట్టి ఎన్నాళ్ళైంది?', 'మరి website English లోనే ఉంచమంటారా, లేక తెలుగులోనా?'] },
  kn: { formal: 'ನಮಸ್ಕಾರ, ಧನ್ಯವಾದ, ಕ್ಷಮಿಸಿ', say: ['Hello, ಹೇಗಿದ್ದೀರಾ?', 'ಹೌದಾ, super! ಎಷ್ಟು ವರ್ಷದಿಂದ shop ಇದೆ?', 'ಹಾಗಾದ್ರೆ website English ನಲ್ಲೇ ಇರ್ಲಾ, ಇಲ್ಲ ಕನ್ನಡದಲ್ಲಾ?'] },
  ml: { formal: 'നമസ്കാരം, നന്ദി, ക്ഷമിക്കണം', say: ['Hello, സുഖമാണോ?', 'ആണോ, super! എത്ര കൊല്ലമായി shop തുടങ്ങിയിട്ട്?', 'എന്നാ website English-ൽ തന്നെ മതിയോ, അതോ മലയാളത്തിലോ?'] },
  mr: { formal: 'नमस्कार, धन्यवाद, क्षमस्व', say: ['Hello, कसे आहात?', 'अरे वा, मस्त! किती वर्षं झाली shop ला?', 'मग website English मध्येच ठेवू, की मराठीत?'] },
  bn: { formal: 'নমস্কার, ধন্যবাদ, দুঃখিত', say: ['Hello, কেমন আছেন?', 'আরে বাহ, দারুণ! কত বছর হলো shop-টা?', 'তাহলে website English-এই থাকুক, নাকি বাংলায়?'] },
  gu: { formal: 'નમસ્કાર, આભાર, માફ કરશો', say: ['Hello, કેમ છો?', 'અરે વાહ, સરસ! કેટલાં વર્ષથી shop ચલાવો છો?', 'તો website English માં જ રાખીએ, કે ગુજરાતીમાં?'] },
}

/** How an answer is taken on a call: they say the first, the agent says the second and saves in the same reply. */
export const TAKEN: Record<OutreachLanguage, [they: string, you: string]> = {
  en: ['We are open nine to nine.', "Oh, all day! And where's the shop?"],
  hi: ['सुबह नौ से रात नौ तक।', 'ओह, पूरा दिन! Shop किस area में है?'],
  ta: ['காலைல ஒன்பதுல இருந்து night ஒன்பது வரைக்கும்.', 'ஓ, full day-ஆ! Shop எந்த area-ல இருக்கு?'],
  te: ['పొద్దున తొమ్మిది నుంచి రాత్రి తొమ్మిది వరకు.', 'ఓ, full day నా! Shop ఏ area లో ఉంది?'],
  kn: ['ಬೆಳಿಗ್ಗೆ ಒಂಬತ್ತರಿಂದ ರಾತ್ರಿ ಒಂಬತ್ತರವರೆಗೆ.', 'ಓ, full day ನಾ! Shop ಯಾವ area ದಲ್ಲಿ ಇದೆ?'],
  ml: ['രാവിലെ ഒമ്പത് മുതൽ രാത്രി ഒമ്പത് വരെ.', 'ഓ, full day ആണല്ലേ! Shop ഏത് area-യിലാ?'],
  mr: ['सकाळी नऊ ते रात्री नऊ.', 'ओह, पूर्ण दिवस! Shop कुठल्या area मध्ये आहे?'],
  bn: ['সকাল নটা থেকে রাত নটা।', 'ও, সারাদিন! Shop-টা কোন area-তে?'],
  gu: ['સવારે નવથી રાતે નવ.', 'ઓહ, આખો દિવસ! Shop કયા area માં છે?'],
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
  /** `at`: when the call is answered, for its hello; now when not given. */
  greeting: (name: string, who: Who, at?: Date) => string
  greetingAgain: (name: string, at?: Date) => string
  /** They called us. */
  greetingCalled: (name: string, at?: Date) => string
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

export const LINES: Record<OutreachLanguage, Lines> = perLanguage<Lines>((t, l) => ({
  greeting: (name, w, at) => {
    const hello = helloAt(l, at)
    const us = { hello, persona: name, store: 'Jeffi Stores' }
    if (!w.business) return w.owner ? t('shopper.greeting.named', { ...us, name: w.owner }) : t('shopper.greeting.anonymous', us)
    return w.owner ? t('call.greeting.owner', { hello, name, owner: w.owner, business: w.business }) : t('call.greeting.business', { hello, name, business: w.business })
  },
  greetingAgain: (name, at) => t('call.greeting.again', { hello: helloAt(l, at), name }),
  greetingCalled: (name, at) => t('call.greeting.called', { hello: helloAt(l, at), name }),
  pitch: business => t('call.pitch', { business: business || t('call.yourBusiness') }),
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
export const LISTING_FACTS = ['google_rating', 'rating', 'review_count', 'reviews', 'reviewCount', 'years_running', 'yearsRunning', 'notes']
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
  if (k.language) out.push(`- Website language: ${k.language}`)
  return out
}

export function greeting(p: Pick<PromptContext, 'language' | 'personaName' | 'business' | 'owner' | 'continuing'> & { now?: Date; called?: boolean }): string {
  const L = LINES[p.language]
  if (p.called) return L.greetingCalled(p.personaName, p.now)
  return p.continuing ? L.greetingAgain(p.personaName, p.now) : L.greeting(p.personaName, { business: p.business, owner: p.owner }, p.now)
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
