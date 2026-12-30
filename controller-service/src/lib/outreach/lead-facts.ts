import { nameSimilarity } from '@controller/lib/kyb/match'
import { mergeBriefs, readBrief, type OutreachBrief, type StoredBrief } from './build/brief'
import { deriveProfession, kindLabel, kindOf } from './build/sketch-copy'
import { CITY_NAMES, TOWNS } from './city-names'
import { flagValues, type Flags } from './flags'
import { LISTING_FACTS, PLACE_FACTS } from './prompt'

// Which value of a lead fact wins: staff, then what the person said (a call or WhatsApp, the later of the two), then an
// input (list import, run inputs, node parameters). A lower source only fills an empty fact. Who set each one is kept in
// outreach_contacts.extra.provenance; a fact with no record is an input. infra/docs/plans/WORKFLOW_GENERIC_INPUTS.md.

export type FactSource = 'input' | 'call' | 'chat' | 'staff'
const RANK: Record<FactSource, number> = { input: 0, call: 1, chat: 1, staff: 2 }

export interface LeadFacts {
  businessName?: string | null
  ownerName?: string | null
  /** What they do in words; `category` is the short kind of business (derived when absent). */
  whatTheyDo?: string | null
  category?: string | null
  city?: string | null
  address?: string | null
  /** What the lead speaks; `siteLanguage` is what the website is written in. */
  language?: string | null
  hours?: string | null
  siteLanguage?: string | null
  audience?: string | null
  style?: string | null
  contact?: OutreachBrief['contact']
  highlights?: string[]
}

export type FactKey = Exclude<keyof LeadFacts, 'category'>
export interface FactStamp {
  source: FactSource
  at: string
  /** The input value a person replaced; '' when there was none. */
  was?: string
}
export type FactStamps = Partial<Record<FactKey, FactStamp>>

type Column = 'business_name' | 'owner_name' | 'category' | 'city' | 'address' | 'language'
type TextKey = Exclude<FactKey, 'whatTheyDo' | 'contact' | 'highlights'>

export interface FactsRow {
  phone?: string | null
  business_name?: string | null
  owner_name?: string | null
  category?: string | null
  city?: string | null
  address?: string | null
  language?: string | null
  extra?: unknown
  flags?: unknown
}

export interface FactsPlan {
  columns: Partial<Record<Column, string>>
  /** extra.brief as it becomes; null when it does not change. */
  brief: StoredBrief | null
  stamps: FactStamps
  /** The facts whose value changed. */
  changed: FactKey[]
  /** A person gave another trade than the one on the contact. */
  newTrade?: boolean
}

// Where each plain fact lives, in the order the UPDATE names the columns.
const TEXT: Record<TextKey, { column?: Column; brief?: 'address' | 'hours' | 'language' | 'audience' | 'style'; max: number }> = {
  businessName: { column: 'business_name', max: 200 },
  ownerName: { column: 'owner_name', max: 100 },
  city: { column: 'city', max: 100 },
  address: { column: 'address', brief: 'address', max: 300 },
  language: { column: 'language', max: 20 },
  hours: { brief: 'hours', max: 160 },
  siteLanguage: { brief: 'language', max: 20 },
  audience: { brief: 'audience', max: 400 },
  style: { brief: 'style', max: 200 },
}
const ORDER: FactKey[] = ['businessName', 'ownerName', 'whatTheyDo', 'city', 'address', 'language', 'hours', 'siteLanguage', 'audience', 'style', 'contact', 'highlights']

const rec = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const clean = (v: unknown, max = 600) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim().slice(0, max) : '')
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
/** A name as a call gives it: capitals, dots and "&" for "and" are only how the agent wrote it, no correction. */
const heard = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^\p{L}\p{M}\p{N}]/gu, '')

export const readStamps = (extra: unknown): FactStamps => rec(rec(extra).provenance) as FactStamps
const rankOf = (extra: unknown, key: FactKey) => RANK[readStamps(extra)[key]?.source ?? 'input'] ?? 0

/** Said by a person (a call, WhatsApp or staff), so no input replaces it. */
export const personSaid = (c: { extra?: unknown } | null | undefined, key: FactKey): boolean => rankOf(c?.extra, key) > 0

/** A business name that is only the number (how an unknown lead is stored) is no name. */
export const nameOf = (c: FactsRow) => (c.business_name && c.business_name !== c.phone ? c.business_name : '')

const GENERIC = new Set(['shop', 'store', 'business', 'service', 'services', 'and', 'the', 'our', 'for'])
const words = (s: string) => (s.toLowerCase().match(/[\p{L}\p{M}\p{N}]{3,}/gu) ?? []).filter(w => !GENERIC.has(w))
function otherTrade(was: string, now: string): boolean {
  const a = kindOf(was)
  const b = kindOf(now)
  if (a && b) return a !== b
  const have = new Set(words(now))
  return !words(was).some(w => have.has(w))
}
// As said aloud, so the spellings of one word agree ("Lakshmi", "Laxmi"; "Annapoorna", "Annapurna").
const sound = (s: string) =>
  s.replace(/zh/g, 'l').replace(/x/g, 'ks').replace(/h/g, '').replace(/[cq]/g, 'k').replace(/f/g, 'p').replace(/w/g, 'v').replace(/y|ee/g, 'i').replace(/oo|ou/g, 'u').replace(/(.)\1+/g, '$1')
// Words many names share, like the trade they tell none apart.
const COMMON = new Set('sri shri shree sree new old hotel hotels stores shops traders trading enterprise enterprises agency agencies centre center house mart company group india sons brothers bros'.split(' '))
const ownWords = (s: string) => words(s).filter(w => !COMMON.has(w) && !kindOf(w)).map(sound)
// These and a town's name do so too, but some names have no other word ("City Mobiles", "Madurai Stores").
const GENERAL = new Set('world corner point zone palace plaza city hub'.split(' ').map(sound))
const isOwn = (w: string) => !GENERAL.has(w) && !TOWN.has(CITY.get(w) ?? w)
// One letter more, less or other, as a short name is misheard ("Ravi", "Rani"). Of initials each letter counts ("KPN", "KPR").
function oneLetterOff(a: string, b: string): boolean {
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  return (Math.min(a.length, b.length) >= 4 && a.slice(i + 1) === b.slice(i + 1)) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i)
}
function sameWord(a: string, b: string): boolean {
  const short = Math.min(a.length, b.length)
  return a === b || (short >= 3 && oneLetterOff(a, b)) || (short >= 4 && (a.includes(b) || b.includes(a))) || (short >= 5 && a[0] === b[0] && nameSimilarity(a, b) >= 0.7)
}
const latin = (s: string) => /[a-z]/i.test(s)
/**
 * Two names of one business share a word of their own, perhaps spelt another way ("Sri Ganesh Sweets", "Ganesha Sweets").
 * A name that only says the trade ("Sweet shop") is another business only when the trades differ, and two scripts can't be compared.
 */
export function otherName(was: string, now: string): boolean {
  if (!words(was).length || !words(now).length || latin(was) !== latin(now)) return false
  const a = ownWords(was)
  const b = ownWords(now)
  // Both start with a town ("Chennai Silks", "The Chennai Silks"): what follows it tells.
  while (a.length > 1 && b.length > 1 && a[0] === b[0] && !isOwn(a[0])) {
    a.shift()
    b.shift()
  }
  // Neither starts with it: that is the trade ("Kumar Opticals", "Selvam Optical Shop").
  const shared = a.flatMap((x, i) => b.filter((y, j) => (!i || !j) && sameWord(x, y)).map(y => isOwn(x) && isOwn(y)))
  if (shared.includes(true)) return false
  if (a.length && b.length && (!shared.length || (a.some(isOwn) && b.some(isOwn)))) return true
  const [old, kind] = [kindOf(was), kindOf(now)]
  return !!old && !!kind && old !== kind
}
// A short kind from an account no profession could be read from: the kind's broad name, else its first words.
function shortKind(account: string): string {
  const first = account.split(/(?<=[.!?])\s/)[0] ?? ''
  const cut = first.length <= 60 ? first : first.slice(0, 60).replace(/\s+\S*$/, '')
  return kindLabel(account) || cut.replace(/[\s.,;:!?]+$/, '')
}
const CITY = new Map(
  CITY_NAMES.flatMap(row => {
    const [city, ...others] = row.split(' ').map(sound)
    return others.map(o => [o, city] as const)
  })
)
/** The words of a place, a city by its official name ("Trichy" as "Tiruchirappalli"). */
const parts = (s: string) => (s.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).map(sound).map(w => CITY.get(w) ?? w)
const flat = (s: string) => sound(parts(s).join(''))
const TOWN = new Set([...CITY.values(), ...TOWNS.map(sound)])
// "Trichy Road, Coimbatore" is not in Trichy: such a road is named after where it leads.
const ROADS = new Set('road rd salai highway hwy bypass'.split(' ').map(sound))
const AFTER_TOWN = new Set('district dist dt taluk city town corporation north south east west tamil nadu tamilnadu tn kerala karnataka andhra pradesh telangana maharashtra gujarat india'.split(' ').map(sound))
const afterTown = (w: string) => AFTER_TOWN.has(w) || /^\d+$/.test(w)
// "Opp. Bank of Baroda", "Bypass Road towards Madurai": what it stands by or leads to.
const BESIDE = /^\s*(?:opp|near|next|behind|beside|above|adj)|\btowards\b/i
/**
 * The address names the place, however its words are spaced ("K.K. Nagar", "KK Nagar"); of "Anna Nagar, Madurai" the first part
 * counts. Much else is called after a town ("Trichy Main Road", "Pondy Bazaar"): it is there only where a part ends in it ("Karur 639001").
 */
function inAddress(address: string, place: string): boolean {
  const want = flat(place.split(',')[0])
  const there = (after: string[]) => (TOWN.has(want) ? after.every(afterTown) : !ROADS.has(after[0]))
  return (
    !!want &&
    address.split(',').some(part => {
      if (TOWN.has(want) && BESIDE.test(part)) return false
      const all = parts(part)
      return all.some((_, i) => [1, 2, 3, 4].some(n => sound(all.slice(i, i + n).join('')) === want && there(all.slice(i + n))))
    })
  )
}
/** The first town a place names ("Pollachi" of "Pollachi, near Coimbatore"); '' when it names none we know. */
const townOf = (place: string) => place.split(/,|\bnear\b/i).map(p => sound(parts(p).filter(w => !afterTown(w)).join(''))).find(t => TOWN.has(t)) ?? ''
/**
 * Another place than the lead came with (or its address, when it came with no town). The area its own address names is the
 * same place, and two scripts can't be compared.
 */
function otherPlace(was: string, now: string, address: string): boolean {
  const a = flat(was)
  const b = flat(now)
  if (!b || (a && latin(was) !== latin(now))) return false
  const town = townOf(now)
  if (town && !a.includes(town) && !inAddress(address, town)) return !!a || !!townOf(address)
  return !!a && !a.includes(b) && !b.includes(a) && !inAddress(address, now)
}
/** The address the lead came with, also once a person gave another. */
function listedAddress(c: FactsRow): string {
  const was = personSaid(c, 'address') ? readStamps(c.extra).address?.was : undefined
  return was ?? [c.address, readBrief(c.extra).address, clean(rec(rec(c.extra).facts).address)].filter(Boolean).join(', ')
}

/** A person moved the lead off the input: another business, trade or place. The input's other details describe the old one. */
export function corrections(c: FactsRow): { name: boolean; trade: boolean; place: boolean } {
  const s = readStamps(c.extra)
  const n = s.businessName
  const t = s.whatTheyDo
  const p = s.city
  return {
    name: !!n?.was && RANK[n.source] > 0 && otherName(n.was, nameOf(c)),
    trade: !!t?.was && RANK[t.source] > 0 && otherTrade(t.was, [c.category, readBrief(c.extra).whatTheyDo].filter(Boolean).join(' ')),
    place: p?.was !== undefined && RANK[p.source] > 0 && otherPlace(p.was, c.city ?? '', listedAddress(c)),
  }
}

/** The kind of business its site and pictures are made for, else `other`: neither counts once they named another business without saying what it does. */
export const tradeOf = (c: FactsRow, other = ''): string | null => (corrections(c).name && !personSaid(c, 'whatTheyDo') ? null : c.category || other || null)

/** The business name a workflow call's facts give (business_name, store_name or business), '' when none. */
export function jobName(facts: unknown): string {
  const f = rec(facts)
  for (const k of ['business_name', 'store_name', 'business']) if (typeof f[k] === 'string' && f[k].trim()) return clean(f[k], 120)
  return ''
}

/** A call's facts without the listing's numbers and place when the call names another business than the lead row's. */
export function sameBusinessFacts<T>(c: FactsRow, facts: Record<string, T>): Record<string, T> {
  const row = nameOf(c)
  const name = jobName(facts)
  if (!name || !/\p{L}/u.test(row) || !otherName(row, name)) return facts
  const out = { ...facts }
  for (const k of [...LISTING_FACTS, ...PLACE_FACTS]) delete out[k]
  return out
}

/**
 * A call about `name` while the lead row names another business (no word in common) and no person has given a name
 * yet: which of the two it is, is not confirmed, so the row's listing (rating, reviews, place) may be the other's. A row
 * named by its phone number (a job's new contact) names no business.
 */
export function otherBusinessThan(c: FactsRow, name: string): boolean {
  const row = c.business_name ?? ''
  return !!name && /\p{L}/u.test(row) && !personSaid(c, 'businessName') && otherName(row, name)
}

/** The stored brief's parts a person gave (a call, WhatsApp or staff): what the agent may say they told us. */
export function saidBrief(c: FactsRow): Omit<OutreachBrief, 'language'> {
  const stored = readBrief(c.extra)
  // A kind of business alone (updateLead) is on the contact, not in the brief.
  const b = { ...stored, whatTheyDo: stored.whatTheyDo || c.category || undefined }
  const out: Omit<OutreachBrief, 'language'> = {}
  for (const k of ['whatTheyDo', 'audience', 'highlights', 'contact', 'hours', 'address', 'style'] as const) if (b[k] !== undefined && personSaid(c, k)) Object.assign(out, { [k]: b[k] })
  return out
}

/** The one rule. Pure: what writing `given` from `source` changes on `c`. `refresh` lets an input replace an input. */
export function planFacts(c: FactsRow, given: LeadFacts, source: FactSource, opts: { refresh?: boolean; at?: Date } = {}): FactsPlan {
  const at = (opts.at ?? new Date()).toISOString()
  const before = readBrief(c.extra)
  const brief: StoredBrief = { ...before }
  const stale = source === 'input' ? corrections(c) : null
  const person = RANK[source] > 0
  const plan: FactsPlan = { columns: {}, brief: null, stamps: {}, changed: [] }

  // An input that fills a gap beside a person's words leaves their stamp.
  const stamp = (key: FactKey, was?: string) => {
    if (RANK[source] >= rankOf(c.extra, key)) plan.stamps[key] = { source, at, ...(was === undefined ? {} : { was: was.slice(0, 300) }) }
  }
  const mark = (key: FactKey, old: string, value: string) => {
    const was = rankOf(c.extra, key) === 0 ? old : readStamps(c.extra)[key]?.was
    stamp(key, was ? (same(was, value) ? undefined : was) : person ? was : undefined)
    if (!same(old, value)) plan.changed.push(key)
  }

  for (const key of ORDER) {
    if (source === 'input' && (before.leaveOut as string[] | undefined)?.includes(key)) continue
    if (((stale?.trade || stale?.name) && (key === 'audience' || key === 'highlights')) || ((stale?.place || stale?.name) && (key === 'address' || key === 'hours'))) continue
    const had = rankOf(c.extra, key)
    const wins = RANK[source] > had || (RANK[source] === had && (had > 0 || !!opts.refresh))

    if (key === 'whatTheyDo') {
      const account = clean(given.whatTheyDo)
      const short = clean(given.category, 120) || deriveProfession(account) || shortKind(account)
      if (!short) continue
      const kind = c.category ?? ''
      const told = before.whatTheyDo ?? ''
      // An input's trade is that of the business they left, or another than the one they gave.
      if (source === 'input' && (had ? otherTrade(kind || told, account || short) : stale?.name)) continue
      // A composed account refreshed from inputs leaves the short kind alone.
      const setKind = wins ? !kind || !!clean(given.category) || person : !kind
      const setAccount = wins ? (account ? account : !had && told ? short : '') : !told ? account : ''
      if (!setKind && !setAccount) continue
      if (setKind) plan.columns.category = short
      if (setAccount) brief.whatTheyDo = setAccount
      mark(key, kind || told, setKind ? short : kind || short)
      if (setAccount && !same(told, setAccount) && !plan.changed.includes(key)) plan.changed.push(key)
    } else if (key === 'contact') {
      const next = mergeBriefs({}, { contact: given.contact }).contact
      if (!next) continue
      const merged = wins ? { ...before.contact, ...next } : { ...next, ...before.contact }
      const changed = JSON.stringify(merged) !== JSON.stringify(before.contact ?? {})
      if (!wins && !changed) continue
      brief.contact = merged
      stamp(key)
      if (changed) plan.changed.push(key)
    } else if (key === 'highlights') {
      const next = mergeBriefs({}, { highlights: given.highlights }).highlights
      const have = before.highlights ?? []
      if (!next || (!wins && have.length)) continue
      brief.highlights = RANK[source] > had ? next : mergeBriefs({ highlights: have }, { highlights: next }).highlights
      stamp(key)
      if (JSON.stringify(brief.highlights) !== JSON.stringify(have)) plan.changed.push(key)
    } else {
      const spec = TEXT[key]
      const value = clean(given[key], spec.max)
      if (!value) continue
      const old = (spec.column ? (spec.column === 'business_name' ? nameOf(c) : (c[spec.column] ?? '')) : '') || (spec.brief ? (before[spec.brief] ?? '') : '')
      if (!wins && old) continue
      if (spec.column) plan.columns[spec.column] = value
      if (spec.brief) {
        brief[spec.brief] = value
        if (brief.leaveOut) brief.leaveOut = brief.leaveOut.filter(k => k !== key)
      }
      // The name and place a person gave go with the brief, so the site takes them and the design rebuilds.
      if (person && (key === 'businessName' || key === 'city') && (source === 'call' ? heard(before.said?.[key] ?? old) !== heard(value) : !same(old, value) || before.said?.[key])) brief.said = { ...brief.said, [key]: value }
      mark(key, old, value)
    }
  }

  if (person) {
    const now = [plan.columns.category ?? c.category, brief.whatTheyDo].filter(Boolean).join(' ')
    const oldKind = c.category || before.whatTheyDo || ''
    // What an input said about the business, trade or place they left goes.
    const drop = (...keys: ('whatTheyDo' | 'highlights' | 'audience' | 'address' | 'hours')[]) => {
      for (const k of keys) if (!plan.stamps[k] && rankOf(c.extra, k) === 0) delete brief[k]
    }
    if (plan.changed.includes('whatTheyDo') && oldKind && otherTrade(oldKind, now)) {
      plan.newTrade = true
      drop('highlights', 'audience')
    }
    if (plan.changed.includes('businessName') && otherName(nameOf(c), plan.columns.business_name ?? '')) drop('whatTheyDo', 'highlights', 'audience', 'address', 'hours')
    else if (plan.changed.includes('city') && otherPlace(c.city ?? '', plan.columns.city ?? '', listedAddress(c))) drop('address', 'hours')
  }
  if (JSON.stringify(brief) !== JSON.stringify(before)) plan.brief = brief
  return plan
}

/** `c` as it reads once `plan` is written. */
export function withPlan<T extends FactsRow>(c: T, plan: FactsPlan): T {
  const extra = { ...rec(c.extra), ...(plan.brief ? { brief: plan.brief } : {}), ...(Object.keys(plan.stamps).length ? { provenance: { ...readStamps(c.extra), ...plan.stamps } } : {}) }
  return { ...c, ...plan.columns, extra }
}

/** Two plans as one write, `b` planned on withPlan(c, a). */
export const joinPlans = (a: FactsPlan, b: FactsPlan): FactsPlan => ({
  columns: { ...a.columns, ...b.columns },
  brief: b.brief ?? a.brief,
  stamps: { ...a.stamps, ...b.stamps },
  changed: [...new Set([...a.changed, ...b.changed])],
})

interface Db {
  query: (sql: string, params?: unknown[]) => Promise<unknown>
}

/** Writes a plan: columns, extra.brief and the stamps in one statement; `extra` keys go in beside them. */
export async function writeFacts(db: Db, contactId: string, plan: FactsPlan, extra: Record<string, unknown> = {}): Promise<void> {
  const params: unknown[] = [contactId]
  const bind = (v: unknown) => `$${params.push(v)}`
  const sets = Object.entries(plan.columns).map(([column, v]) => `${column} = ${bind(v)}`)
  const patch = { ...extra, ...(plan.brief ? { brief: plan.brief } : {}) }
  const merge = [
    ...(Object.keys(patch).length ? [`${bind(JSON.stringify(patch))}::jsonb`] : []),
    ...(Object.keys(plan.stamps).length ? [`jsonb_build_object('provenance', COALESCE(extra->'provenance', '{}'::jsonb) || ${bind(JSON.stringify(plan.stamps))}::jsonb)`] : []),
  ]
  if (merge.length) sets.push(`extra = COALESCE(extra, '{}'::jsonb) || ${merge.join(' || ')}`)
  if (!sets.length) return
  await db.query(`UPDATE outreach_contacts SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, params)
}

export async function setFacts(db: Db, c: FactsRow & { id: string }, given: LeadFacts, source: FactSource, opts: { refresh?: boolean; at?: Date } = {}): Promise<FactsPlan> {
  const plan = planFacts(c, given, source, opts)
  await writeFacts(db, c.id, plan)
  return plan
}

/**
 * A workflow test's contact as a stranger again: what a person said is forgotten (the brief, what was inferred from it,
 * their stamps) and each column a person set goes back to the value it replaced, so the next test reads only its
 * inputs. The listing facts and the address that an earlier test's inputs left go too: nothing writes those over.
 */
export async function forgetSaid(db: Db, c: FactsRow & { id: string }): Promise<boolean> {
  const stamps = readStamps(c.extra)
  const columns: Partial<Record<Column, string | null>> = {}
  const kept: FactStamps = {}
  for (const [k, st] of Object.entries(stamps) as [FactKey, FactStamp][]) {
    if (!st || RANK[st.source] === 0) {
      if (st && k === 'address') columns.address = null
      else kept[k] = st
      continue
    }
    // whatTheyDo's stamp holds the category it replaced.
    const column = k === 'whatTheyDo' ? 'category' : (TEXT as Partial<Record<FactKey, { column?: Column }>>)[k]?.column
    if (!column || typeof st.was !== 'string') continue
    // A contact with no name goes by its number.
    const back = st.was.trim() ? st.was : column === 'business_name' ? c.phone : null
    if (back !== undefined) columns[column] = back
  }
  const extra = rec(c.extra)
  if (Object.keys(kept).length === Object.keys(stamps).length && !['brief', 'inferred', 'facts'].some(k => k in extra)) return false
  const params: unknown[] = [c.id]
  const bind = (v: unknown) => `$${params.push(v)}`
  const sets = Object.entries(columns).map(([column, v]) => `${column} = ${bind(v)}`)
  const drop = ['brief', 'inferred', 'facts', 'provenance', 'leftOut'].map(k => ` - '${k}'`).join('')
  sets.push(`extra = (COALESCE(extra, '{}'::jsonb)${drop}) || jsonb_build_object('provenance', ${bind(JSON.stringify(kept))}::jsonb)`)
  await db.query(`UPDATE outreach_contacts SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, params)
  return true
}

/** Who is speaking through an agent tool: staff, the caller, a WhatsApp reply, or a workflow's own parameters. */
export function toolSource(ctx: { channel: string; actor?: string | null }): FactSource {
  if (ctx.actor?.startsWith('admin:')) return 'staff'
  if (ctx.actor?.startsWith('workflow')) return 'input'
  return ctx.channel === 'voice' ? 'call' : ctx.channel === 'whatsapp' ? 'chat' : 'input'
}

/** For a list or run upsert: `incoming`, unless a person already set this fact on the row. */
export const unlessSaid = (table: string, column: Column, key: FactKey, incoming: string): string =>
  `CASE WHEN COALESCE(${table}.extra->'provenance'->'${key}'->>'source', 'input') <> 'input' AND NULLIF(${table}.${column}, '') IS NOT NULL THEN ${table}.${column} ELSE ${incoming} END`

export type LeadScope = { [fact: string]: string | Flags; flags: Flags }

/** {{lead.*}}: the contact's effective facts, else what the run was started with; `flags` holds the latest of each flag its calls settled. */
export function leadScope(c: FactsRow | null, input: unknown): LeadScope {
  const row = c ?? {}
  const given = rec(input)
  const brief = readBrief(row.extra)
  const stale = corrections(row)
  const extra = rec(row.extra)
  const moved = stale.place || stale.name
  // Another business than the lead's: what the lead's did is not what this one does.
  const unknownTrade = stale.name && !personSaid(row, 'whatTheyDo')
  const pick = (...values: unknown[]) => values.map(v => clean(v)).find(Boolean) ?? ''
  return {
    business_name: pick(nameOf(row), given.business_name),
    owner_name: pick(row.owner_name, given.owner_name),
    category: unknownTrade ? '' : pick(row.category, given.category),
    what_they_do: unknownTrade ? '' : pick(brief.whatTheyDo, row.category, given.category),
    city: pick(row.city, given.city),
    address: moved && !personSaid(row, 'address') ? pick(brief.address) : pick(brief.address, row.address, given.address),
    hours: moved ? pick(brief.hours) : pick(brief.hours, extra.hours, extra.opening_hours, given.hours, given.opening_hours),
    language: pick(row.language, given.language),
    audience: brief.audience ?? '',
    highlights: (brief.highlights ?? []).join('\n'),
    notes: stale.trade || stale.name ? '' : pick(rec(extra.facts).notes, extra.notes, given.notes),
    flags: flagValues(row.flags),
  }
}
