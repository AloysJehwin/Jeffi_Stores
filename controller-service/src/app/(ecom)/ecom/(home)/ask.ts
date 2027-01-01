import { typedAbout, typedStoreName } from '../_ui/store-name'

// What a visitor asks for on the first page (typed or picked), and where it takes them once they are signed in.
// Read by plain word rules: nothing a visitor types reaches an AI.

export const DESK_CARDS = ['store', 'showcase', 'demo', 'price', 'apis'] as const
export type DeskCard = (typeof DESK_CARDS)[number]
export interface Ask {
  card: DeskCard | 'question'
  /** What they typed. */
  text?: string
  /** The shop's name, where they gave one. */
  name?: string
}

const PRICE =
  /\bpric(e|es|ing)\b|\bcosts?\b|how much|\bfees?\b|\bplans?\b|\bprecios?\b|cuánto cuesta|\bprix\b|\btarifs?\b|combien|\bpreise?\b|\bkostet\b|\bkosten\b|\bharga(nya)?\b|\bbiaya(nya)?\b|سعر|أسعار|تكلف|कीमत|दाम|किंमत|खर्च|விலை|கட்டணம்|ధర ఎంత|ధరలు|ಬೆಲೆ|വില എത്ര|എത്ര രൂപ|দাম|খরচ|કિંમત|ખર્ચ/i
const DEMO = /\bdemo\b|sample store|डेमो|ডেমো|ડેમો|டெமோ|డెమో|ಡೆಮೊ|ഡെമോ/i
const APIS = /\bapis?\b/i
const SITE = /\bweb ?sites?\b|\bportfolio\b|\bshowcase\b|\bsitio web\b|\bsite web\b|\bwebseite\b|\bsitus\b|موقع|वेबसाइट|ওয়েবসাইট|વેબસાઇટ|வலைத்தள|இணையதள|వెబ్‌సైట్|ವೆಬ್‌ಸೈಟ್|വെബ്സൈറ്റ്/i
const SELLS = /\bsell|\bshops?\b|\bstores?\b|\borders?\b|\bvend|\bverkauf|\bjual|\btoko\b|\btienda\b|\bboutique\b|متجر|بيع|बेच|विक|বিক্রি|વેચ|விற்|కొన|అమ్మ|ಮಾರ|വിൽ|വില്ക്ക/i
const QUESTION = /[?؟？]\s*$|^(how|what|which|when|where|why|who|can|could|do|does|is|are|will)\b/i
const NAMED = /\b(?:called|named)\s+["'“‘]?([^"'”’.,!?\n]{2,80})/i

/** A typed line as what it asks for: a price, the demo, a site, a question; anything else is a shop to open. */
export function readAsk(raw: string): Ask | null {
  const text = typedAbout(raw)
  if (!text) return null
  const card = PRICE.test(text)
    ? 'price'
    : DEMO.test(text)
      ? 'demo'
      : APIS.test(text)
        ? 'apis'
        : QUESTION.test(text)
          ? 'question'
          : SITE.test(text) && !SELLS.test(text)
            ? 'showcase'
            : 'store'
  const name = card === 'store' ? typedStoreName(NAMED.exec(text)?.[1]) : null
  return { card, text, ...(name ? { name } : {}) }
}

/** The demo and the answers are on the first page itself. */
export const inPage = (a: Ask) => a.card === 'demo' || a.card === 'question'

/** What the sign-in form carries: a query for /onboard, or the page to come back to. */
export function askTarget(a: Ask): { onboardQuery: string | null; returnTo: string | null } {
  if (a.card === 'store') {
    const q = ['service=store', a.name && `name=${encodeURIComponent(a.name)}`, a.text && `about=${encodeURIComponent(a.text)}`]
    return { onboardQuery: q.filter(Boolean).join('&'), returnTo: null }
  }
  if (a.card === 'showcase') return { onboardQuery: 'service=showcase', returnTo: null }
  return { onboardQuery: null, returnTo: a.card === 'price' ? '/pricing' : a.card === 'apis' ? '/onboard' : '/' }
}

const words = (s: string) => new Set(s.toLocaleLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(w => w.length > 3))

/** The page's own questions that share the most words with what was asked, best first. */
export function answersFor<T extends { q: string; a: string }>(text: string, items: T[], max = 2): T[] {
  const asked = words(text)
  const score = (s: string) => [...words(s)].filter(w => asked.has(w)).length
  return items
    .map(item => ({ item, n: score(item.q) * 2 + score(item.a) }))
    .filter(x => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, max)
    .map(x => x.item)
}
