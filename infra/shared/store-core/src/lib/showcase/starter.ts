import type { ShowcaseBusiness, ShowcaseContent, ShowcaseFaq, ShowcaseService } from './types'
import { businessView } from './views'

// Starter content for a Showcase whose owner gave little: services (or menu highlights) and questions with answers,
// suggested from the brief (lib/site/studio/showcase.ts showcaseStarter) and marked `ai`, so the editor shows them as
// suggestions to check. Nothing in them is a fact the owner did not give: no price, hours, address, year, count,
// award or promise, and never a review. An answer that needs a fact says how to reach the business instead.

export const STARTER_LIMITS = { services: 6, faqs: 6 } as const

const rec = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const list = (v: unknown) => (Array.isArray(v) ? v : [])
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '').slice(0, max).trim()

// Facts and claims a suggestion may not make: numbers (prices, hours, years, counts), money, ratings and boasts.
const CLAIM =
  /\d|₹|\brs\.?(?=\s|$)|%|\b(awards?|award-winning|certified|certificates?|guarantee[ds]?|best|finest|number one|since|years?|decades?|rated|ratings?|stars?|reviews?|testimonials?|famous|renowned|leading|premier|trusted|thousands|hundreds|free delivery|home delivery|24\/7|round the clock)\b/i
// The same in the languages a site may be written in: their digits, and best, famous, award and guarantee.
const CLAIM_ABROAD =
  /\p{Nd}|சிறந்த|புகழ்பெற்ற|பிரபல|விருது|உத்தரவாத|सर्वश्रेष्ठ|सबसे अच्छ|सर्वोत्तम|सर्वोत्कृष्ट|प्रसिद्ध|मशहूर|पुरस्कार|गारंटी|गॅरंटी|అత్యుత్తమ|ప్రసిద్ధ|అవార్డు|గ్యారంటీ|హామీ|ಅತ್ಯುತ್ತಮ|ಪ್ರಸಿದ್ಧ|ಪ್ರಶಸ್ತಿ|ಗ್ಯಾರಂಟಿ|ಖಾತರಿ|മികച്ച|പ്രശസ്ത|പുരസ്കാര|ഗ്യാരണ്ടി|ഗ്യാരന്റി|সেরা|বিখ্যাত|পুরস্কার|গ্যারান্টি|શ્રેષ્ઠ|પ્રખ્યાત|પ્રસિદ્ધ|પુરસ્કાર|ગેરંટી|ਸਭ ਤੋਂ ਵਧੀਆ|ਮਸ਼ਹੂਰ|ਪੁਰਸਕਾਰ|ਗਾਰੰਟੀ/u
/** Whether `s` states a fact or claim a suggestion may not make (a number, money, a rating, a boast). */
export const makesClaim = (s: string) => CLAIM.test(s) || CLAIM_ABROAD.test(s)

// An answer may not say when the business is open either.
const WHEN = /\b(daily|every ?day|weekdays|weekends|mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?|morning|evening|night|a\.?m\.?|p\.?m\.?)\b/i

const sentence = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)

/** How the business can be reached, as an answer says it: "call us, message us on WhatsApp or leave your details…". */
export function reachText(b: ShowcaseBusiness): string {
  const v = businessView(b)
  const ways = [v.phoneUrl && 'call us', v.whatsappUrl && 'message us on WhatsApp', v.emailUrl && 'email us', 'leave your details in the form on this page'].filter(Boolean) as string[]
  return ways.length > 1 ? `${ways.slice(0, -1).join(', ')} or ${ways[ways.length - 1]}` : ways[0]
}

const IN_TOUCH = 'How can I get in touch?'
const ASK_MORE = 'Can I ask about something that is not on this page?'
/** The questions of starterFaqs. */
export const STARTER_QUESTIONS: readonly string[] = [IN_TOUCH, ASK_MORE]

/** Questions any business gets, answered with nothing but the ways to reach it. */
export function starterFaqs(b: ShowcaseBusiness): ShowcaseFaq[] {
  const reach = reachText(b)
  return [
    { q: IN_TOUCH, a: `${sentence(reach)}, and we will get back to you.`, ai: true },
    { q: ASK_MORE, a: `Yes: ${reach}, and tell us what you need.`, ai: true },
  ]
}

/** Only starterFaqs, nobody's edit (an outreach sketch's, before any design): a build writes its own over them. */
export const bareFaqs = (f: ShowcaseFaq[] | undefined): boolean => !!f?.length && f.every(x => x.ai && STARTER_QUESTIONS.includes(x.q))

/** A suggested service; `of` is the one the owner named that it describes. */
export type SuggestedService = ShowcaseService & { of?: string }

/** What the AI suggested, kept only where it states nothing the owner did not give; each item marked `ai`. */
export function cleanStarter(raw: unknown): { services: SuggestedService[]; faqs: ShowcaseFaq[] } {
  const o = rec(raw)
  const seen = new Set<string>()
  const services: SuggestedService[] = list(o.services)
    .map(rec)
    .map(x => {
      const title = text(x.title ?? x.name, 60)
      const description = text(x.description, 220)
      const of = text(x.of, 120)
      return { title, ...(description && !makesClaim(description) ? { description } : {}), ai: true, ...(of ? { of } : {}) }
    })
    .filter(x => x.title.length >= 3 && !makesClaim(x.title) && !seen.has(x.title.toLowerCase()) && (seen.add(x.title.toLowerCase()), true))
    .slice(0, STARTER_LIMITS.services)
  const faqs: ShowcaseFaq[] = list(o.faqs ?? o.questions)
    .map(rec)
    .map(x => ({ q: text(x.q ?? x.question, 140), a: text(x.a ?? x.answer, 400), ai: true }))
    .filter(x => x.q.length >= 8 && x.a.length >= 8 && !/\p{Nd}/u.test(x.q) && !makesClaim(x.a) && !WHEN.test(x.a))
    .slice(0, STARTER_LIMITS.faqs - 2)
  return { services, faqs }
}

/** Services that are bare suggested titles (an outreach sketch's, from what was said on a call): a build may fill them in. */
export const bareServices = (s: ShowcaseService[] | undefined): boolean => !!s?.length && s.every(x => x.ai && !x.description && !x.price && !x.image)

const titleKey = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Two names for one thing: "Tirunelveli Halwa" and "Original Tirunelveli Halwa" (every word of the shorter, at least two, in the longer). */
export function sameService(a: string, b: string): boolean {
  const [short, long] = [titleKey(a).split(' '), titleKey(b).split(' ')].sort((x, y) => x.length - y.length)
  return short.join(' ') === long.join(' ') || (short.length > 1 && short.every(w => long.includes(w)))
}

const bare = ({ of: _of, ...s }: SuggestedService): ShowcaseService => s

// Bare titles kept in their order, each with the description a suggestion has for it (and, on a page in another
// language, its name there), then the suggestions that are something else.
function describe(titles: ShowcaseService[], suggested: SuggestedService[], translated: boolean): ShowcaseService[] {
  const used = new Set<SuggestedService>()
  const own = titles.map(t => {
    const free = suggested.filter(s => !used.has(s))
    const s = free.find(x => x.of && titleKey(x.of) === titleKey(t.title)) ?? free.find(x => titleKey(x.title) === titleKey(t.title)) ?? free.find(x => sameService(x.title, t.title))
    if (!s) return t
    used.add(s)
    return { ...t, ...(translated ? { title: s.title } : {}), ...(s.description ? { description: s.description } : {}) }
  })
  const more = suggested.filter(s => !used.has(s) && !titles.some(t => sameService(t.title, s.of ?? s.title)))
  return [...own, ...more.map(bare)].slice(0, Math.max(STARTER_LIMITS.services, own.length))
}

/**
 * What a build adds to a business's content: suggested services where it has none (or only bare suggested titles, which
 * keep their place), and questions (the suggested ones and starterFaqs, which are English) where it has none or only
 * bare ones (bareFaqs). Its own lists are never touched.
 */
export function starterFill(content: ShowcaseContent, suggested: { services: SuggestedService[]; faqs: ShowcaseFaq[] }, b: ShowcaseBusiness): Partial<Pick<ShowcaseContent, 'services' | 'faqs'>> {
  const fill: Partial<Pick<ShowcaseContent, 'services' | 'faqs'>> = {}
  const have = content.services ?? []
  if (!have.length && suggested.services.length) fill.services = suggested.services.map(bare)
  else if (bareServices(have) && suggested.services.length) {
    const services = describe(have, suggested.services, !!b.language)
    if (JSON.stringify(services) !== JSON.stringify(have)) fill.services = services
  }
  const had = content.faqs ?? []
  if (!had.length || bareFaqs(had)) {
    const asked = new Set<string>()
    const faqs = [...suggested.faqs, ...(b.language ? [] : starterFaqs(b))].filter(f => !asked.has(f.q.toLowerCase()) && (asked.add(f.q.toLowerCase()), true)).slice(0, STARTER_LIMITS.faqs)
    // Bare English questions go from a page in another language even when nothing comes in their place.
    if (faqs.length ? JSON.stringify(faqs) !== JSON.stringify(had) : had.length) fill.faqs = faqs
  }
  return fill
}
