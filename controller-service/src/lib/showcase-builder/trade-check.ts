import 'server-only'
import { seedOf, stockPicture } from '@/lib/ai/stock'
import { askJson, orNull, StudioAiDownError, StudioBudgetError } from '@/lib/site/studio/ai'
import { cleanContent } from '@/lib/showcase/clean'
import { getShowcaseById, updateShowcase, type ShowcaseSiteRow } from '@/lib/showcase/store'
import type { ShowcaseBusiness, ShowcaseContent, ShowcaseFaq, ShowcaseService } from '@/lib/showcase/types'
import { jobTalk, publicText } from '@/lib/showcase/public-text'
import { cleanWords, freshReading, WORDS, type WordKey } from '@/lib/showcase/words'
import type { TradeKind } from '@/lib/site/themes/showcase'
import { BUILD_STEP_INR, siteFunded } from './budget'
import { businessKind } from './design'

// After the words, once per build, the same for the call and the portal: what the site says and shows checked against
// its kind of business, then one repair, never a second round. First by rules, free: text about making the site out
// of its words and story, a service that only repeats the kind, a question about what the page already shows. Then
// one small AI check (BUILD_STEP_INR.check, within the build's limit) of the words, services and picture descriptions
// against the kind; its repair needs no AI: a wrong word goes back to the kind's neutral text, a suggested service
// goes, a picture that is not the owner's goes and its place is searched again. Last, what they sell gets stock
// pictures fitting the kind (free).

const errText = (err: unknown) => ((err as Error)?.message || 'unknown error').slice(0, 300)

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\b(\w+?)s\b/g, '$1').trim()

/** A suggested service that says nothing but the kind ("Sweets: the shop sells sweets"). */
export function fillerService(s: ShowcaseService, b: ShowcaseBusiness, kind: TradeKind): boolean {
  if (!s.ai) return false
  const t = norm(s.title)
  return [b.profession ?? '', kind.label, kind.id].some(x => !!x && (norm(x) === t || norm(x).split(' ').includes(t))) || /\bthe (shop|business|store) (sells|offers|provides)\b/i.test(s.description ?? '')
}

/** A suggested question whose answer the page already shows (when open, where, how to reach them). */
export function dodgingFaq(f: ShowcaseFaq, b: ShowcaseBusiness): boolean {
  if (!f.ai) return false
  const q = f.q.toLowerCase()
  return (!!b.hours && /\b(open|opening|hours|timings?|what time|closed)\b/.test(q)) || (!!b.address && /\b(where|located|location|address|find you|directions)\b/.test(q)) || (!!(b.phone || b.whatsapp || b.email) && /\b(contact|reach|call|phone|get in touch|whatsapp|email)\b/.test(q))
}

const sentences = (text: string) => text.split(/(?<=[.!?।])\s+/)

/** Where the site's texts came from: a call (its About written from the call) or the portal (the owner typed it). */
export type CheckFrom = 'call' | 'portal'

/**
 * The rule repairs: what changes, and one line each for the log. Only what we wrote: words the owner did not type, and
 * the About only when the call wrote it. Talk about the job is the call's rule (public-text.ts jobTalk).
 */
export function ruleRepairs(site: Pick<ShowcaseSiteRow, 'business' | 'content'>, kind: TradeKind, from: CheckFrom = 'portal'): { business: ShowcaseBusiness; content: ShowcaseContent; fixed: string[] } {
  const b = site.business
  const c = site.content
  const fixed: string[] = []
  const typed = new Set(c.typed ?? [])
  const words = cleanWords(c.words)
  for (const w of WORDS) {
    const v = words[w.key]
    if (v && !typed.has(w.key) && sentences(v).some(jobTalk)) {
      delete words[w.key]
      fixed.push(`word ${w.key} spoke of the job`)
    }
  }
  const about = from === 'call' && b.about ? publicText(b.about) : b.about
  if (about !== b.about) fixed.push('the story spoke of the job')
  const services = c.services.filter(s => !fillerService(s, b, kind))
  if (services.length < c.services.length) fixed.push(`${c.services.length - services.length} service(s) only named the kind`)
  const faqs = (c.faqs ?? []).filter(f => !dodgingFaq(f, b))
  if (faqs.length < (c.faqs ?? []).length) fixed.push(`${(c.faqs ?? []).length - faqs.length} question(s) asked what the page shows`)
  return { business: { ...b, ...(about !== b.about ? { about } : {}) }, content: { ...c, words, services, faqs }, fixed }
}

interface Verdict {
  words?: unknown
  services?: unknown
  pictures?: unknown
}

const indexes = (v: unknown, n: number) => (Array.isArray(v) ? v.map(Number).filter(i => Number.isInteger(i) && i >= 0 && i < n) : [])

/** The one AI check: which words, suggested services and pictures do not fit the kind. Null when it could not run. */
async function askVerdict(site: ShowcaseSiteRow, kind: TradeKind): Promise<{ words: WordKey[]; services: number[]; pictures: number[] } | null> {
  const words = cleanWords(site.content.words)
  const keys = WORDS.map(w => w.key).filter(k => words[k])
  const pictures = site.content.pictures ?? []
  const out = await askJson<Verdict>(
    'You check a one-page website of a small business against its kind of business before it is shown. List only what clearly does not fit that kind (another trade, another kind of shop, a scene that does not belong) or speaks about making the website. Return JSON: {"words": ["<key>"], "services": [<index>], "pictures": [<index>]}; empty lists when all fits.',
    `Kind of business: ${kind.label}\nName: ${site.business.name}\nWords:\n${keys.map(k => `${k}: ${words[k]}`).join('\n') || '(none)'}\nServices:\n${site.content.services.map((s, i) => `${i}: ${s.title}${s.description ? ` - ${s.description}` : ''}`).join('\n') || '(none)'}\nPictures (their descriptions):\n${pictures.map((p, i) => `${i}: ${p.alt || '(no description)'}`).join('\n') || '(none)'}`,
    { maxTokens: 300, temperature: 0, modelHint: 'copy' }
  ).catch(err => {
    if (err instanceof StudioBudgetError || err instanceof StudioAiDownError) throw err
    return orNull(err)
  })
  if (!out) return null
  return { words: (Array.isArray(out.words) ? out.words : []).filter((k): k is WordKey => keys.includes(k as WordKey)), services: indexes(out.services, site.content.services.length), pictures: indexes(out.pictures, pictures.length) }
}

/** Stock pictures for what they sell, fitting the kind, for services without one; free, two searches at a time. */
// Words of a service that name no thing a picture could show.
const FILLER = /\b(made|each|every|morning|evening|daily|day|days|our|your|all|any|from|best|good|more|also|available|kilo|kg|by|order|orders|ready|time)\b/gi
/** What a card's picture must show: its own title and description, never the kind it is searched with. */
export const itemTopic = (s: Pick<ShowcaseService, 'title' | 'description'>) => `${s.title} ${s.description ?? ''}`.replace(FILLER, ' ').replace(/\s+/g, ' ').trim()
const firstNamed = (d?: string) => (d ?? '').split(/,|\band\b|\./)[0]?.trim() ?? ''

/**
 * A stock picture for each service without one. On a site drawn now (`fresh`) the picture must fit the item itself or
 * the card gets none (a savoury in a sweet shop never gets a tray of sweets); a site drawn before searches as it did.
 */
export async function servicePictures(services: ShowcaseService[], kind: TradeKind, siteId: string, fresh = false): Promise<ShowcaseService[]> {
  const used = new Set<string>()
  const seed = seedOf(siteId)
  const out = [...services]
  const open = out.map((s, i) => (s.image ? -1 : i)).filter(i => i >= 0).slice(0, 6)
  for (let at = 0; at < open.length; at += 2)
    await Promise.all(
      open.slice(at, at + 2).map(async i => {
        const s = out[i]
        const queries = [`${s.title} ${kind.label}`, s.title, ...(fresh && firstNamed(s.description) ? [firstNamed(s.description)] : [])]
        const p = await stockPicture({ queries, shape: 'landscape', seed, used, skipGallery: true, noPeople: true, onTopic: true, ...(fresh ? { topic: itemTopic(s) } : {}) }).catch(() => null)
        if (p?.credit) out[i] = { ...s, image: p.url, credit: p.credit }
      })
    )
  return out
}

/** The repair of `was` (as checked) laid onto `now`: only what the repair changed, and only where `now` still holds what was checked. */
export function mergeRepair(was: Pick<ShowcaseSiteRow, 'business' | 'content'>, fixed: Pick<ShowcaseSiteRow, 'business' | 'content'>, now: Pick<ShowcaseSiteRow, 'business' | 'content'>): Pick<ShowcaseSiteRow, 'business' | 'content'> {
  const wasWords = cleanWords(was.content.words)
  const fixedWords = cleanWords(fixed.content.words)
  const words = cleanWords(now.content.words)
  for (const w of WORDS) if (wasWords[w.key] && !fixedWords[w.key] && words[w.key] === wasWords[w.key]) delete words[w.key]
  const gone = <T,>(a: T[], b: T[], key: (x: T) => string) => new Set(a.map(key).filter(k => !b.some(x => key(x) === k)))
  const goneServices = gone(was.content.services, fixed.content.services, s => s.title)
  const goneFaqs = gone(was.content.faqs ?? [], fixed.content.faqs ?? [], f => f.q)
  const gonePictures = gone(was.content.pictures ?? [], fixed.content.pictures ?? [], p => p.image)
  const services = now.content.services
    .filter(s => !goneServices.has(s.title))
    .map(s => {
      const f = fixed.content.services.find(x => x.title === s.title)
      return !s.image && f?.image ? { ...s, image: f.image, credit: f.credit } : s
    })
  const about = now.business.about === was.business.about ? fixed.business.about : now.business.about
  return {
    business: { ...now.business, about },
    content: cleanContent({ ...now.content, words, services, faqs: (now.content.faqs ?? []).filter(f => !goneFaqs.has(f.q)), pictures: (now.content.pictures ?? []).filter(p => !gonePictures.has(p.image)) }),
  }
}

export interface TradeCheckReport {
  fixed: string[]
  /** The AI check ran (it may find nothing). */
  checked: boolean
  /** Pictures that went, to be searched again. */
  dropped: number
}

/** The check and its one repair, saved on the site; never throws. `pictures` searches the places of dropped pictures again. */
export async function checkTrade(site: ShowcaseSiteRow, o: { pictures?: (site: ShowcaseSiteRow) => unknown; from?: CheckFrom } = {}): Promise<TradeCheckReport> {
  const report: TradeCheckReport = { fixed: [], checked: false, dropped: 0 }
  try {
    const kind = businessKind(site)
    const ruled = ruleRepairs(site, kind, o.from)
    report.fixed.push(...ruled.fixed)
    let next: ShowcaseSiteRow = { ...site, business: ruled.business, content: ruled.content }
    const verdict = await siteFunded(site, () => askVerdict(next, kind), BUILD_STEP_INR.check, { build: true }).catch(err => (console.warn('[showcase] trade check not run:', errText(err)), null))
    if (verdict) {
      report.checked = true
      const typed = new Set(next.content.typed ?? [])
      const words = cleanWords(next.content.words)
      for (const k of verdict.words) if (!typed.has(k)) delete words[k]
      const services = next.content.services.filter((s, i) => !(s.ai && verdict.services.includes(i)))
      // Only pictures the build found for them go; their own and those they chose stay whatever the check says.
      const pictures = (next.content.pictures ?? []).filter((p, i) => !(verdict.pictures.includes(i) && p.sketch))
      report.dropped = (next.content.pictures ?? []).length - pictures.length
      if (verdict.words.length) report.fixed.push(`${verdict.words.length} word(s) did not fit the kind`)
      if (services.length < next.content.services.length) report.fixed.push(`${next.content.services.length - services.length} service(s) did not fit the kind`)
      if (report.dropped) report.fixed.push(`${report.dropped} picture(s) did not fit the kind`)
      next = { ...next, content: { ...next.content, words, services, pictures } }
    }
    const services = await servicePictures(next.content.services, kind, site.id, freshReading(site.content.words)).catch(() => next.content.services)
    const pictured = services.filter((s, i) => s.image && !next.content.services[i]?.image).length
    if (pictured) report.fixed.push(`${pictured} service(s) got a picture`)
    if (!report.fixed.length) return report
    // Onto what the site holds now: pictures that landed meanwhile stay, a text the owner changed meanwhile wins.
    const now = (await getShowcaseById(site.id)) ?? site
    const saved = await updateShowcase(site.id, mergeRepair(site, { business: next.business, content: { ...next.content, services } }, now))
    if (saved && report.dropped && o.pictures) o.pictures(saved)
    return report
  } catch (err) {
    console.warn('[showcase] trade check failed:', errText(err))
    return report
  }
}
