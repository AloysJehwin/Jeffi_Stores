import 'server-only'
import { askJson, orNull, StudioAiDownError, StudioBudgetError } from '@/lib/site/studio/ai'
import { cleanContent } from '@/lib/showcase/clean'
import { bareFaqs, cleanStarter, makesClaim, sameService, starterFill } from '@/lib/showcase/starter'
import { getShowcaseById, updateShowcase, type ShowcaseSiteRow } from '@/lib/showcase/store'
import type { ShowcaseService } from '@/lib/showcase/types'
import { cleanWords, fitWord, freshReading, wordSpec, WORDS, type WordKey } from '@/lib/showcase/words'
import { BUILD_STEP_INR, siteFunded } from './budget'
import { businessKind, siteTrade } from './design'
import { ownWordKeys } from './own-words'

// The site's words, its services' descriptions and its questions in ONE call (at most 3,500 tokens out) on what is left
// of the site's one budget; the business's kind and story are read from the notes in the same call when it has none.
// Every text passes the claims check (no number, money, rating or boast: facts come from the site's data) and keeps to
// its length, else keeps its neutral text. What the owner wrote stays: words, services and questions.

const MAX_OUT = 3500
const NOTES_MAX = 1200

/** `written`: how many texts were written (words, services' texts, questions). */
export type WordsResult = { ok: true; site: ShowcaseSiteRow; written: number } | { ok: false; status: number; error: string; code?: string }

type WriteOptions = { notes?: string | null; fresh?: boolean; keep?: readonly string[] }

/**
 * What a writing would write: the words not written yet (with `fresh` all but those in `keep` and the ones the owner
 * typed; never the ones their own tagline, About or profession fill), the services' texts and the questions when some
 * are missing, and the business's kind and story when notes could tell them. Nothing open means no AI call.
 */
/** Some text of the site is written already (the first writing is the build's). */
export const wordsWritten = (site: Pick<ShowcaseSiteRow, 'content'>) => { const own = cleanWords(site.content.words); return WORDS.some(w => !!own[w.key]) }

export function openTexts(site: ShowcaseSiteRow, o: WriteOptions = {}): { words: WordKey[]; more: boolean } {
  const own = cleanWords(site.content.words)
  const theirs = ownWordKeys(site.business, siteTrade(site), undefined, freshReading(site.content.words))
  const keep = [...(o.keep ?? []), ...(site.content.typed ?? [])]
  const words = WORDS.map(w => w.key).filter(k => !theirs.includes(k) && (!own[k] || (o.fresh && !keep.includes(k))))
  const { services, faqs } = site.content
  const notes = !!(o.notes ?? '').trim() && (!site.business.profession || !site.business.about)
  return { words, more: !services.length || services.some(s => !s.description) || !faqs?.length || bareFaqs(faqs) || notes }
}

const RULES = `never mention the website, its preview, the call, the owner's requests or anything about making the site (the text is for their customers); never state a number, year, price, rating, count, phone number, address, email or link (the page shows those from its data); never call them the best, famous, award-winning, certified, trusted or leading, never promise or guarantee, never invent clients or reviews, and say nothing the details do not support.`

// Words, numbers, currency signs and per cent: a price or a share they said stays theirs.
const TOKEN = /[\p{L}\p{N}\p{Sc}%]+/gu

/** A text the claims check lets through; numbers and claims the person said themselves (`own`) are theirs to make. */
export function claimFree(text: string, own = ''): boolean {
  if (!text || /https?:|www\.|@/i.test(text)) return false
  const said = new Set(own.toLowerCase().match(TOKEN) ?? [])
  const rest = (text.toLowerCase().match(TOKEN) ?? []).filter(t => !said.has(t)).join(' ')
  return !makesClaim(rest)
}

const businessLines = (site: ShowcaseSiteRow) => {
  const b = site.business
  const services = site.content.services.map(s => `- ${s.title}${s.description ? `: ${s.description}` : ' (no description yet)'}`).join('\n')
  const known = [b.hours && 'opening hours', b.address && 'address and map', (b.phone || b.whatsapp) && 'phone', b.email && 'email'].filter(Boolean).join(', ')
  return `Business: ${b.name}
Kind of business: ${businessKind(site).label}
What they do: ${b.profession || '(not given)'}
The page already shows: ${known || 'only the contact form'} (no question may ask for these)
Where: ${[b.city, b.state].filter(Boolean).join(', ') || '(not given)'}
${b.tagline ? `Their own line: ${b.tagline}\n` : ''}${b.about ? `About them: ${b.about.slice(0, 600)}\n` : ''}Services:
${services || '(none listed)'}`
}

interface Answer {
  words?: Record<string, unknown>
  services?: unknown
  questions?: unknown
  profession?: unknown
  about?: unknown
}

function ask(site: ShowcaseSiteRow, open: WordKey[], notes: string): Promise<Answer | null> {
  const b = site.business
  const details = notes && (!b.profession || !b.about)
  const keys = WORDS.filter(w => open.includes(w.key))
    .map(w => `${w.key} (${w.kind}, at most ${w.max} characters): ${w.what}`)
    .join('\n')
  return askJson<Answer>(
    `You write the words of a one-page website for one small business, in English. The design is ready and its sections show these words by key, so each text must work on its own. Write for this business: its trade, its clients and its place; warm, plain and specific, never generic filler. Keep each text to its length and its job: a title is a few words on one line, a button a short action of one to four words, a text one or two sentences.
Rules for every text: ${RULES}
Also write "services": a one-sentence description for each listed service without one (its title exactly, also in "of"); when no services are listed, up to six such a business usually offers, each a title of two to five words with a description. And "questions": up to four questions visitors ask such a business, each with a short helpful answer that sends them to get in touch for prices, times and bookings.${
      details ? `\nFrom the notes only, never invented: "profession", what the business is in a few words${b.profession ? ' (skip it)' : ''}; "about", two or three sentences of its story as the notes tell it${b.about ? ' (skip it)' : ''}, or "" when the notes tell none.` : ''
    }
Return JSON: {"words": {"<key>": "text"}, "services": [{"title": "", "of": "", "description": ""}], "questions": [{"q": "", "a": ""}]${details ? ', "profession": "", "about": ""' : ''}}`,
    `${businessLines(site)}
${notes ? `Notes (what they want goes in where words can carry it): ${notes}\n` : ''}
Keys to write:
${keys}`,
    { maxTokens: MAX_OUT, temperature: 0.6 }
  ).catch(err => {
    if (err instanceof StudioBudgetError) throw err
    return orNull(err)
  })
}

// Services without a description take the one written for them; a site with none takes the suggestions.
function describedServices(have: ShowcaseService[], suggested: ReturnType<typeof cleanStarter>['services']): ShowcaseService[] {
  if (!have.length) return suggested.map(({ of: _of, ...s }) => s)
  return have.map(s => {
    if (s.description) return s
    const d = suggested.find(x => (x.of && sameService(x.of, s.title)) || sameService(x.title, s.title))?.description
    return d ? { ...s, description: d } : s
  })
}

/** The words not written yet, the services' texts and the questions, written in one call and saved on the site. */
export async function writeWords(site: ShowcaseSiteRow, o: WriteOptions = {}): Promise<WordsResult> {
  const own = cleanWords(site.content.words)
  // `fresh` writes again every text but the ones in `keep` (the person's own), as for another trade.
  const { words: open, more } = openTexts(site, o)
  if (!open.length && !more) return { ok: true, site, written: 0 }
  const notes = (o.notes ?? '').replace(/\s+/g, ' ').trim().slice(0, NOTES_MAX)
  try {
    // The first writing is part of the build and stays within its limit.
    const first = !wordsWritten(site)
    const out = await siteFunded(site, () => ask(site, open, notes), first ? BUILD_STEP_INR.words : Infinity, { build: first })
    if (!out) return { ok: false, status: 502, error: 'No words came back. Try again in a little while.', code: 'no_words' }
    // What changed on the site meanwhile (a word set during the call) wins over what the call wrote.
    const now = (await getShowcaseById(site.id)) ?? site
    const words = { ...cleanWords(now.content.words), trade: siteTrade(now) }
    let written = 0
    for (const w of WORDS) {
      const v = out.words?.[w.key]
      const t = typeof v === 'string' ? fitWord(v, w.max) : ''
      if (!open.includes(w.key) || (words[w.key] && words[w.key] !== own[w.key]) || !t || !claimFree(t)) continue
      words[w.key] = t
      written++
    }
    const suggested = cleanStarter({ services: out.services, faqs: out.questions })
    const services = describedServices(now.content.services, suggested.services)
    const fill = starterFill({ ...now.content, services }, suggested, now.business)
    const business = { ...now.business }
    const prof = typeof out.profession === 'string' ? fitWord(out.profession, 60) : ''
    const about = typeof out.about === 'string' ? fitWord(out.about, 600) : ''
    if (!business.profession && prof && claimFree(prof)) business.profession = prof
    if (!business.about && about && claimFree(about)) business.about = about
    const content = cleanContent({ ...now.content, words, services: fill.services ?? services, ...(fill.faqs ? { faqs: fill.faqs } : {}) })
    const described = new Set(now.content.services.filter(s => s.description).map(s => s.title))
    written += content.services.filter(s => s.description && !described.has(s.title)).length + (fill.faqs ? content.faqs.length : 0)
    const saved = await updateShowcase(site.id, { business, content })
    return saved ? { ok: true, site: saved, written } : { ok: false, status: 404, error: 'Your site could not be found. Reload the page.' }
  } catch (err) {
    if (err instanceof StudioBudgetError) return { ok: false, status: 402, error: 'The AI for this site is used up. Every text can still be changed by hand, for free.', code: 'budget' }
    if (err instanceof StudioAiDownError) return { ok: false, status: 503, error: `${err.message} Try again in a little while.`, code: 'ai_down' }
    throw err
  }
}

/** One word written anew as the person asks, in one small call; null when nothing fit (it keeps its text). */
export async function rewriteWord(site: ShowcaseSiteRow, key: WordKey, wish: string, now: string): Promise<string | null> {
  const spec = wordSpec(key)
  if (!spec) return null
  const out = await askJson<{ text?: unknown }>(
    `You rewrite one text of a one-page website for one small business, in English, as its owner asks. It is ${spec.what}: a ${spec.kind} of at most ${spec.max} characters, and it keeps that job. Rules: ${RULES} Numbers and claims the owner states in their request are theirs to make.
Return JSON: {"text": "the new text"}`,
    `${businessLines(site)}
The text now: ${JSON.stringify(now)}
What the owner asks: ${wish.slice(0, 500)}`,
    { maxTokens: 300, temperature: 0.5 }
  )
  const t = typeof out?.text === 'string' ? fitWord(out.text, spec.max) : ''
  return t && t !== now && claimFree(t, wish) ? t : null
}
