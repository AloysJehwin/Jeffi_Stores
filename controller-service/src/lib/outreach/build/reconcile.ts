import { askJson } from '@/lib/site/studio/ai'
import { cleanFacts } from '@/lib/site/studio/facts'
import { publicText } from '@/lib/showcase/public-text'
import { cleanStarter, makesClaim } from '@/lib/showcase/starter'
import type { ShowcaseSiteRow } from '@/lib/showcase/store'
import { siteFunded } from '@controller/lib/showcase-builder/budget'
import { getContact } from '../contacts'
import { outreachPool, type Queryable } from '../db'
import { recordEvent } from '../events'
import { nameOf, planFacts, readStamps, writeFacts, type FactsPlan, type FactsRow } from '../lead-facts'
import { normalizeTurns } from '../turns'
import { briefHash, readBrief, readInferred, wordsHash, type InferredBrief, type StoredBrief } from './brief'
import { contactFacts } from './facts'
import { categoryName, clashes, kindOf } from './sketch-copy'
import { isRunning, readBuild, withContact, writeExtra } from './state'

// Before the words are written, one model call (the studio's feature, on the copy hint, on the site's budget) reads what the owner said on the call and on WhatsApp against what the contact holds. A
// contradiction their own words prove (the quote is found in what they said) corrects the kind of business or the city
// as said on the call, so the contact, the brief, the site and the messages agree; one it cannot prove is only logged.
// What the call did not collect (who it is for, the feel, a tagline, an about, what each offering is) it infers, kept
// apart as inferred (extra.inferred, for this brief only) and never a fact: nothing with a number, price, rating, review,
// year, phone, address or boast survives. infra/docs/plans/SHOWCASE_INPUT_PARITY.md. The years the owner says the business
// has run, proven by their own words, stand over the start form's (extra.saidFacts, as said on the call).

const BUDGET_INR = 5
const WORDS_MAX = 8000

const rec = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const errText = (err: unknown) => ((err as Error)?.message || 'unknown error').slice(0, 300)

export interface Dialogue {
  /** The conversation as the model reads it ("Owner: …" / "Agent: …"). */
  lines: string
  /** Only what the owner said: a quote must be found here. */
  owner: string
}

/** The latest call's day of talk (a language-switch redial included) and the WhatsApp replies since, newest kept. */
export async function ownerWords(contactId: string, db: Queryable = outreachPool()): Promise<Dialogue> {
  const [calls, chat] = await Promise.all([
    db.query(
      `SELECT transcript FROM outreach_calls
        WHERE contact_id = $1 AND transcript IS NOT NULL
          AND created_at >= (SELECT max(created_at) FROM outreach_calls WHERE contact_id = $1 AND transcript IS NOT NULL) - interval '1 day'
        ORDER BY created_at`,
      [contactId]
    ),
    db.query(
      `SELECT body FROM outreach_messages
        WHERE contact_id = $1 AND direction = 'in' AND body IS NOT NULL
          AND created_at >= COALESCE((SELECT max(created_at) FROM outreach_calls WHERE contact_id = $1 AND transcript IS NOT NULL) - interval '1 day', now() - interval '30 days')
        ORDER BY created_at DESC LIMIT 20`,
      [contactId]
    ),
  ])
  const turns = (calls.rows as { transcript: unknown }[]).flatMap(r => normalizeTurns(r.transcript))
  const replies = (chat.rows as { body: string }[]).reverse().map(r => text(r.body, 1000)).filter(Boolean)
  const lines = [...turns.map(t => `${t.role === 'caller' ? 'Owner' : 'Agent'}: ${t.text}`), ...replies.map(r => `Owner (WhatsApp): ${r}`)]
  const owner = [...turns.filter(t => t.role === 'caller').map(t => t.text), ...replies].join('\n')
  const joined = lines.join('\n')
  return { lines: joined.length > WORDS_MAX ? joined.slice(-WORDS_MAX) : joined, owner }
}

/** The quote is the owner's own words (found in what they said, ignoring case and punctuation). */
export function ownQuote(quote: unknown, owner: string): string {
  const q = norm(text(quote, 300))
  return q.length >= 4 && ` ${norm(owner)} `.includes(` ${q} `) ? q : ''
}

const GENERIC = new Set(['shop', 'store', 'business', 'service', 'services', 'and', 'the', 'our', 'for', 'we', 'sell', 'selling'])
const words = (s: string) => (norm(s).match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter(w => !GENERIC.has(w))

/** The kind of business named agrees with the quote: the same known kind, or a word in common. */
function backs(kind: string, quote: string): boolean {
  const a = kindOf(kind)
  const b = kindOf(quote)
  if (a && b) return a === b
  const have = new Set(words(quote))
  return words(kind).some(w => have.has(w) || have.has(`${w}s`) || have.has(w.replace(/s$/, '')))
}

/** A line of inferred copy, or '' when it states something only the owner could (a number, a claim, a way to reach them). */
const plain = (v: unknown, max: number) => {
  const s = text(v, max)
  return s && !makesClaim(s) && !/@|https?:|www\.|\+\s*\d/i.test(s) ? s : ''
}
/** The sentences of `v` that state nothing only the owner could. */
const plainSentences = (v: unknown, max: number) =>
  text(v, max * 2)
    .split(/(?<=[.!?।])\s+/)
    .filter(x => plain(x, max))
    .join(' ')
    .slice(0, max)
    .trim()

export interface Issue {
  field: string
  recorded: string
  said: string
  quote: string
  /** The quote was found in what the owner said. */
  proven: boolean
}

export interface BriefCheck {
  /** The kind of business, as the owner's words prove it ('' when they do not). */
  kind: string
  /** The city the owner's words name ('' when they do not). */
  city: string
  issues: Issue[]
  inferred: InferredBrief
  /** How long the business has run, as the owner's words prove it. */
  years?: number
  /** Years heard that their words do not prove: only logged. */
  heard?: number
}

const ZEROS = [0x30, 0x660, 0x6f0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66]
/** Digits of any Indian script as 0-9. */
const latinDigits = (s: string) =>
  s.replace(/\p{Nd}/gu, d => {
    const c = d.codePointAt(0)!
    const zero = ZEROS.filter(z => c >= z && c - z < 10).pop()
    return zero === undefined ? d : String(c - zero)
  })
const UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const inWords = (n: number) => (n < 20 ? UNITS[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${UNITS[n % 10]}` : ''}`)

/** The quote states `years`: the number (digits of any script, or English words), or the year they began. */
export function namesYears(quote: string, years: number, now = new Date()): boolean {
  const q = latinDigits(quote).toLowerCase().replace(/-/g, ' ')
  const year = now.getFullYear()
  const nums = (q.match(/\d+/g) ?? []).map(Number)
  return nums.some(n => n === years || (n >= 1900 && n <= year && Math.abs(year - n - years) <= 1)) || (years < 100 && new RegExp(`\\b${inWords(years)}\\b`).test(q))
}

/** The model's answer, checked: what the owner's words prove, and what is inferred with every fact filtered out. */
export function readCheck(raw: unknown, owner: string): BriefCheck {
  const o = rec(raw)
  const kindQuote = ownQuote(o.business_type_quote, owner)
  const kind = categoryName(text(o.business_type, 60))
  const cityQuote = ownQuote(o.city_quote, owner)
  const city = text(o.city, 60)
  const issues: Issue[] = (Array.isArray(o.contradictions) ? o.contradictions : [])
    .map(rec)
    .map(x => ({ field: text(x.field, 20) || 'other', recorded: text(x.recorded, 160), said: text(x.said, 160), quote: text(x.quote, 300), proven: !!ownQuote(x.quote, owner) }))
    .filter(x => x.said || x.recorded)
    .slice(0, 6)
  const offerings = cleanStarter({ services: Array.isArray(o.offerings) ? o.offerings : [] }).services.map(s => ({ title: s.title, ...(s.description && plain(s.description, 200) ? { description: s.description } : {}) }))
  const standout = (Array.isArray(o.standout) ? o.standout : []).map(x => publicText(plain(x, 160))).filter(Boolean).slice(0, 3)
  const inferred: InferredBrief = {}
  if (kind && kindQuote && backs(kind, kindQuote)) inferred.profession = kind
  const label = plain(o.kind_label, 60)
  if (label) inferred.kind = label
  for (const [k, max] of [['audience', 200], ['mood', 120], ['tagline', 90]] as const) {
    const v = publicText(plain(o[k], max))
    if (v) inferred[k] = v
  }
  // About the business only: a line about the call, the preview or what the owner asked for is dropped.
  const about = publicText(plainSentences(o.about, 400))
  if (about) inferred.about = about
  if (offerings.length) inferred.offerings = offerings.slice(0, 6)
  if (standout.length) inferred.standout = standout
  const heard = cleanFacts({ yearsRunning: o.years_running })?.yearsRunning
  const yearsQuote = ownQuote(o.years_quote, owner)
  const years = heard && yearsQuote && namesYears(yearsQuote, heard) ? heard : undefined
  return { kind: inferred.profession ?? '', city: city && cityQuote && cityQuote.includes(norm(city)) ? city : '', issues, inferred, ...(years ? { years } : heard ? { heard } : {}) }
}

const SYSTEM = `You check what a sales call collected about an Indian local business before its one-page website is built, and fill in what the call did not ask. You get our records (which can be wrong: an old list, or example values left in a form) and the conversation; trust what the owner says over the records. Return JSON:
{"business_type": what the business is, in 2-5 words, as the owner describes it (e.g. "Refurbished phone shop"), "" if their words do not say,
 "business_type_quote": the owner's exact words that show it, copied from an Owner line,
 "city": the town or city the owner says the business is in, "" if they do not say,
 "city_quote": the owner's exact words naming it, copied from an Owner line,
 "years_running": how many years the owner says the business has been running, a whole number, null if they do not say,
 "years_quote": the owner's exact words that say it, copied from an Owner line,
 "contradictions": [{"field": "category"|"city"|"name"|"other", "recorded": what the records say, "said": what the owner said, "quote": the owner's exact words}],
 "audience": who their customers likely are, one short phrase,
 "mood": the look and feel that suits this business, a few words,
 "tagline": a short tagline for the site, under 8 words,
 "about": two plain sentences about the business, from what the owner said,
 "offerings": [{"title": something they sell or do, 1-4 words, "description": one plain sentence}],
 "standout": [up to 3 short phrases on what could make them stand out, from the owner's words]}
Every text is about the business itself, for its visitors: never about this call, the website, a preview or what the owner approved or asked for. Never invent facts. audience, mood, tagline, about, offerings and standout carry no numbers, prices, discounts, ratings, reviews, years, dates, timings, phone numbers, addresses, guarantees, awards or claims like "best" or "trusted". Offerings only as the owner named them or their words clearly imply, at most 6. Quotes are copied word for word from Owner lines, never from Agent lines. Write in English.`


/** The records (the listing's notes unless a person has since named another business or trade) and the conversation. */
export function checkInput(c: FactsRow, brief: StoredBrief, words: Dialogue): string {
  const line = (label: string, v: unknown) => (text(v, 600) ? `${label}: ${text(v, 600)}\n` : '')
  return `Our records:
${line('Business name', nameOf(c))}${line('Category', c.category)}${line('City', c.city)}${line('Notes from their listing', contactFacts(c).notes)}${line('What they do (as noted)', brief.whatTheyDo)}${line('Who it is for', brief.audience)}${line('What stands out', (brief.highlights ?? []).join('; '))}${line('Address', brief.address)}${line('The look they asked for', brief.style)}
The conversation:
${words.lines || '(no conversation recorded)'}`
}

/** What a proven correction writes: the kind of business and the city, as said on the call (never over staff). */
export function correctionPlan(c: FactsRow, brief: StoredBrief, check: BriefCheck): FactsPlan | null {
  const kindStamp = readStamps(c.extra).whatTheyDo?.source
  const wrongKind = !categoryName(c.category) || clashes(c.category, brief.whatTheyDo) || clashes(c.category, check.kind)
  const kind = check.kind && wrongKind && kindStamp !== 'staff' ? check.kind : ''
  const cityStamp = readStamps(c.extra).city?.source
  const city = check.city && norm(check.city) !== norm(c.city ?? '') && !norm(c.city ?? '').includes(norm(check.city)) && cityStamp !== 'staff' ? check.city : ''
  if (!kind && !city) return null
  // A kind that agrees with the account they gave keeps the account; one that does not replaces it.
  const account = kind && !clashes(kind, brief.whatTheyDo) ? { whatTheyDo: brief.whatTheyDo } : {}
  const plan = planFacts(c, { ...(kind ? { category: kind, ...account } : {}), ...(city ? { city } : {}) }, 'call')
  return plan.changed.length || Object.keys(plan.columns).length ? plan : null
}

/** The years to keep as said (extra.saidFacts): proven by their words and not what is known, never over years the call stored. */
export function yearsToKeep(c: FactsRow, check: BriefCheck): number | undefined {
  const said = rec(rec(c.extra).saidFacts)
  return check.years && said.yearsRunning === undefined && check.years !== contactFacts(c).yearsRunning ? check.years : undefined
}

/**
 * Checks the brief before a design: the AI call (skipped when this brief was already checked), proven corrections
 * written, the inferred brief stored, a brief_checked event. Never throws; null when nothing could be checked.
 */
export async function reconcileBrief(contactId: string, site: ShowcaseSiteRow): Promise<InferredBrief | null> {
  try {
    const c0 = await getContact(contactId)
    if (!c0) return null
    const brief0 = readBrief(c0.extra)
    const known = readInferred(c0.extra, brief0)
    if (known.brief) return known
    const words = await ownerWords(contactId)
    const raw = await siteFunded(site, () => askJson(SYSTEM, checkInput(c0, brief0, words), { maxTokens: 1200, temperature: 0.2, modelHint: 'copy' }), BUDGET_INR, { build: true })
    const check = readCheck(raw ?? {}, words.owner)
    return await withContact(contactId, async (c, tx) => {
      const plan = correctionPlan(c, readBrief(c.extra), check)
      if (plan) await writeFacts(tx, c.id, plan)
      const extra = plan ? { ...rec(c.extra), ...(plan.brief ? { brief: plan.brief } : {}) } : c.extra
      const brief = readBrief(extra)
      const inferred: InferredBrief = { ...check.inferred, brief: briefHash(brief) }
      // Their years over the start form's.
      const said = rec(rec(c.extra).saidFacts)
      const years = yearsToKeep(c, check)
      // The run going on is for this brief: a correction does not queue another.
      const build = readBuild(c.extra)
      await writeExtra(tx, c.id, { inferred, ...(years ? { saidFacts: { ...said, yearsRunning: years } } : {}), ...(plan && isRunning(build) ? { build: { ...build, hash: wordsHash(brief) } } : {}) })
      const yearsNote = years ? { years } : check.heard ? { yearsHeard: check.heard } : {}
      await recordEvent(
        c.id,
        'brief_checked',
        { actor: 'build', data: { issues: check.issues, ...(plan ? { corrected: plan.columns } : {}), ...yearsNote, inferred: Object.keys(check.inferred), words: words.owner.length } },
        tx
      )
      return inferred
    })
  } catch (err) {
    console.warn(`[outreach-build] brief not checked for ${contactId}: ${errText(err)}`)
    return null
  }
}
