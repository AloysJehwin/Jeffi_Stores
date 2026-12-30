import 'server-only'
import {
  PROPOSAL_RATES_AS_OF, PROPOSED_SETS, localMonthly, localUnit, minorDigits, normalPrice, ownItemPrice, ownPlanPrice, perInr, proposedSet, rateProblem,
  ruleProblem, storeTermsOf, type CountryPriceRule, type PriceRounding, type StoreTerms, type TermsSet,
} from '@jeffi/pricing'
import { controlPlanePool } from '@/lib/tenant-registry'
import { controllerAudit } from '@/lib/controller-auth/audit'
import { setWalletRate } from '@/lib/payments/wallet'
import { PLATFORM_CURRENCY } from '@/hooks/usePlatformMoney'
import { HOME_COUNTRY, SIGNUP_ALLOWLIST, normalCountry } from './signup-countries'
import { intlBillingEnabled } from './intl-billing'
import { billedCurrencies } from './billing-settings'
import { readTenantRegion } from './tenant-region'

// Each country's prices abroad (country_price_sets): a draft, the founder's confirmation, the history, and the version a
// store pays (tenant_price_sets, fixed when it subscribes). countryMoney is what the price book (./plan-prices.ts) uses.

export interface CountrySet extends CountryPriceRule {
  id: string
  rateSource: string | null
  note: string | null
  createdBy: string | null
  createdAt: string
  updatedAt: string
  confirmedBy: string | null
  confirmedAt: string | null
}

/** `updatedAt`: the draft the editor started from, or null when it started without one (a change since is refused). */
export type DraftInput = Omit<CountryPriceRule, 'planPrices'> & {
  planPrices?: CountryPriceRule['planPrices']
  rateSource?: string | null
  note?: string | null
  updatedAt?: string | null
}
export interface Actor {
  id: string | null
  email: string | null
}

/** The countries abroad that can have their own prices: those that can sign up, India aside. */
export const PRICED_COUNTRIES = SIGNUP_ALLOWLIST.filter(c => c !== HOME_COUNTRY)

const cols = (a = '') =>
  `${a}id::text AS id, ${a}country, ${a}currency, ${a}fx_per_inr::float8 AS rate, to_char(${a}fx_as_of, 'YYYY-MM-DD') AS rate_as_of, ${a}fx_source,
   ${a}factor::float8 AS factor, ${a}rounding, ${a}plan_prices, ${a}item_prices, ${a}note, ${a}created_by, ${a}created_at, ${a}updated_at, ${a}confirmed_by, ${a}confirmed_at`
const COLS = cols()

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v == null ? null : String(v))

function toSet(r: Record<string, unknown>): CountrySet {
  return {
    id: String(r.id),
    country: String(r.country),
    currency: String(r.currency),
    rate: Number(r.rate),
    rateAsOf: String(r.rate_as_of),
    rateSource: (r.fx_source as string | null) ?? null,
    factor: Number(r.factor),
    rounding: r.rounding as PriceRounding,
    planPrices: (r.plan_prices as CountryPriceRule['planPrices']) ?? {},
    itemPrices: (r.item_prices as Record<string, number>) ?? {},
    note: (r.note as string | null) ?? null,
    createdBy: (r.created_by as string | null) ?? null,
    createdAt: iso(r.created_at)!,
    updatedAt: iso(r.updated_at)!,
    confirmedBy: (r.confirmed_by as string | null) ?? null,
    confirmedAt: iso(r.confirmed_at),
  }
}

const q = (sql: string, params: unknown[] = []) => controlPlanePool().query(sql, params)

/** Every version of every country: drafts first, then the newest confirmed (the one in force) and older ones. */
export async function countrySets(): Promise<CountrySet[]> {
  const { rows } = await q(`SELECT ${COLS} FROM country_price_sets ORDER BY country, confirmed_at DESC NULLS FIRST, created_at DESC`)
  return rows.map(toSet)
}

/** The country's prices in force for new subscriptions: its newest confirmed version. */
export async function liveSet(country: string): Promise<CountrySet | null> {
  const { rows } = await q(`SELECT ${COLS} FROM country_price_sets WHERE country = $1 AND confirmed_at IS NOT NULL ORDER BY confirmed_at DESC LIMIT 1`, [country])
  return rows[0] ? toSet(rows[0]) : null
}

/** The version a store pays, when one was fixed. */
export async function tenantSet(tenantId: string): Promise<CountrySet | null> {
  const { rows } = await q(
    `SELECT ${cols('s.')} FROM tenant_price_sets t JOIN country_price_sets s ON s.id = t.set_id WHERE t.tenant_id = $1`,
    [tenantId]
  )
  return rows[0] ? toSet(rows[0]) : null
}

/** Stores per version. */
export async function storesPerSet(): Promise<Record<string, number>> {
  const { rows } = await q(`SELECT set_id::text AS id, count(*)::int AS n FROM tenant_price_sets GROUP BY set_id`)
  return Object.fromEntries(rows.map(r => [String(r.id), Number(r.n)]))
}

export type DraftResult = { ok: true; set: CountrySet } | { ok: false; error: string }

/** The rate a country's new one is checked against: its last confirmed rate in that currency, else the proposal's. */
async function rateAgainst(country: string, currency: string): Promise<number | null> {
  const live = await liveSet(country)
  if (live?.currency === currency) return live.rate
  const p = proposedSet(country)
  return p?.currency === currency ? p.rate : null
}

/**
 * Save the country's draft (one per country): a new one, or the open one the editor started from. Refused as 'changed'
 * when that is no longer the open draft (its updated_at as the page got it: milliseconds, as pg reads it). Nothing is in
 * force before it is confirmed.
 */
export async function saveDraft(input: DraftInput, actor: Actor): Promise<DraftResult> {
  const country = normalCountry(input.country)
  if (!country || !PRICED_COUNTRIES.includes(country)) return { ok: false, error: 'country' }
  const rule: CountryPriceRule = { ...input, country, currency: input.currency.trim().toUpperCase(), planPrices: input.planPrices ?? {}, itemPrices: input.itemPrices ?? {} }
  const problem = ruleProblem(rule) ?? rateProblem(rule.rate, await rateAgainst(country, rule.currency))
  if (problem) return { ok: false, error: problem }
  const values = [
    country, rule.currency, rule.rate, rule.rateAsOf, input.rateSource?.trim() || null, rule.factor, rule.rounding,
    JSON.stringify(rule.planPrices), JSON.stringify(rule.itemPrices), input.note?.trim() || null,
  ]
  const { rows } = input.updatedAt
    ? await q(
        `UPDATE country_price_sets SET currency = $2, fx_per_inr = $3, fx_as_of = $4::date, fx_source = $5, factor = $6, rounding = $7,
           plan_prices = $8::jsonb, item_prices = $9::jsonb, note = $10, updated_at = now()
          WHERE country = $1 AND confirmed_at IS NULL AND date_trunc('milliseconds', updated_at) = $11::timestamptz
          RETURNING ${COLS}`,
        [...values, input.updatedAt]
      )
    : await q(
        `INSERT INTO country_price_sets (country, currency, fx_per_inr, fx_as_of, fx_source, factor, rounding, plan_prices, item_prices, note, created_by)
         VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11)
         ON CONFLICT (country) WHERE confirmed_at IS NULL DO NOTHING
         RETURNING ${COLS}`,
        [...values, actor.email]
      )
  return rows[0] ? { ok: true, set: toSet(rows[0]) } : { ok: false, error: 'changed' }
}

/** Drafts from the proposal (infra/shared/pricing) for the countries that have neither a draft nor prices in force. */
export async function draftProposal(actor: Actor): Promise<number> {
  const taken = new Set((await q(`SELECT DISTINCT country FROM country_price_sets`)).rows.map(r => String(r.country)))
  let made = 0
  for (const p of PROPOSED_SETS) {
    if (taken.has(p.country)) continue
    const r = await saveDraft(
      { ...p, rateAsOf: PROPOSAL_RATES_AS_OF, rateSource: 'ECB (frankfurter.dev); AED from the dollar peg', note: null, updatedAt: null },
      actor
    )
    if (r.ok) made++
  }
  return made
}

export type ConfirmResult = { ok: true; set: CountrySet } | { ok: false; error: 'notFound' | 'notDraft' | 'confirmMismatch' | 'changed' | string }

/**
 * The founder's yes: the draft becomes the country's prices for new subscriptions. `confirm` is the country code typed
 * again, `updatedAt` the draft's as the founder saw it: a draft saved since is refused as 'changed'. Stores keep the
 * version they pay until staff move them.
 */
export async function confirmDraft(id: string, seen: { confirm: string; updatedAt: string }, actor: Actor, request?: Request | null): Promise<ConfirmResult> {
  const { rows } = await q(`SELECT ${COLS} FROM country_price_sets WHERE id = $1`, [id])
  if (!rows[0]) return { ok: false, error: 'notFound' }
  const draft = toSet(rows[0])
  if (draft.confirmedAt) return { ok: false, error: 'notDraft' }
  if (Date.parse(draft.updatedAt) !== Date.parse(seen.updatedAt)) return { ok: false, error: 'changed' }
  if (seen.confirm.trim().toUpperCase() !== draft.country) return { ok: false, error: 'confirmMismatch' }
  const problem = ruleProblem(draft) ?? rateProblem(draft.rate, await rateAgainst(draft.country, draft.currency))
  if (problem) return { ok: false, error: problem }
  const done = await q(
    `UPDATE country_price_sets SET confirmed_at = now(), confirmed_by = $2
      WHERE id = $1 AND confirmed_at IS NULL AND date_trunc('milliseconds', updated_at) = $3::timestamptz RETURNING ${COLS}`,
    [id, actor.email, seen.updatedAt]
  )
  if (!done.rows[0]) return { ok: false, error: 'changed' }
  const set = toSet(done.rows[0])
  await controllerAudit({
    actorId: actor.id, actorEmail: actor.email, action: 'confirm', entityType: 'country_price_set', entityId: id,
    summary: `Prices for ${set.country} in ${set.currency} confirmed (rate ${set.rate} of ${set.rateAsOf}, factor ${set.factor})`,
    metadata: { country: set.country, currency: set.currency, rate: set.rate, rateAsOf: set.rateAsOf, factor: set.factor, rounding: set.rounding, planPrices: set.planPrices, itemPrices: set.itemPrices },
    request: request ?? null,
  })
  return { ok: true, set }
}

/** Throw a draft away; a confirmed version stays for good. */
export async function discardDraft(id: string, actor: Actor, request?: Request | null): Promise<boolean> {
  const { rows } = await q(`DELETE FROM country_price_sets WHERE id = $1 AND confirmed_at IS NULL RETURNING country`, [id])
  if (!rows[0]) return false
  await controllerAudit({
    actorId: actor.id, actorEmail: actor.email, action: 'discard', entityType: 'country_price_set', entityId: id,
    summary: `Draft prices for ${rows[0].country} thrown away`, request: request ?? null,
  })
  return true
}

/**
 * At subscription: the store keeps the country's version in force today (or `setId`, the one its bill was priced at).
 * Returns the version it pays, if any.
 */
export async function fixTenantPrices(tenantId: string, country: string, actor: Actor | null = null, setId: string | null = null): Promise<string | null> {
  await q(
    `INSERT INTO tenant_price_sets (tenant_id, set_id, fixed_by)
     SELECT $1, id, $3 FROM country_price_sets WHERE country = $2 AND confirmed_at IS NOT NULL AND ($4::uuid IS NULL OR id = $4::uuid)
      ORDER BY confirmed_at DESC LIMIT 1
     ON CONFLICT (tenant_id) DO NOTHING`,
    [tenantId, country, actor?.email ?? null, setId]
  )
  const { rows } = await q(`SELECT set_id::text AS id FROM tenant_price_sets WHERE tenant_id = $1`, [tenantId])
  return rows[0] ? String(rows[0].id) : null
}

/** Our decision: the store pays another confirmed version of its country's prices from now on. */
export async function moveTenantPrices(tenantId: string, setId: string, country: string, actor: Actor, request?: Request | null): Promise<boolean> {
  const { rows } = await q(
    `INSERT INTO tenant_price_sets (tenant_id, set_id, fixed_by)
     SELECT $1, id, $4 FROM country_price_sets WHERE id = $2 AND country = $3 AND confirmed_at IS NOT NULL
     ON CONFLICT (tenant_id) DO UPDATE SET set_id = EXCLUDED.set_id, fixed_at = now(), fixed_by = EXCLUDED.fixed_by
     RETURNING set_id`,
    [tenantId, setId, country, actor.email]
  )
  if (!rows[0]) return false
  await controllerAudit({
    actorId: actor.id, actorEmail: actor.email, action: 'move_prices', entityType: 'tenant', entityId: tenantId,
    summary: `Store moved to the ${country} prices ${setId}`, metadata: { setId, country }, request: request ?? null,
  })
  // A wallet shown in the store's currency keeps its balance there: one adjusting entry at the new version's rate.
  const set = await tenantSet(tenantId)
  if (set && set.currency !== PLATFORM_CURRENCY) {
    const w = await setWalletRate(tenantId, { currency: set.currency, perInr: perInr(set), setId: set.id }, { note: `Prices of ${set.rateAsOf}: balance kept in ${set.currency}` })
    if (!w.ok) console.error(`[wallet] ${tenantId}: not moved to ${set.id}: ${w.error}`)
  }
  return true
}

// ── What the price book converts with ──

export interface BookMoney {
  currency: string
  fx: { perInr: number; asOf: string } | null
  /** A monthly price of the Indian list (its total, GST in it) in the book's currency; a plan size's own price wins. */
  month: (inr: number, plan?: { slug: string; size: string }) => number
  /** A price per use: a message, a document, an AI job. */
  unit: (inr: number) => number
  /** The country's own price of a line's month or of one use (a Showcase item), when one was set. */
  own: (id: string) => number | null
  /** An amount already in the book's currency made a normal price (an offer's month). */
  normal: (amount: number) => number
}

export const RUPEES: BookMoney = { currency: PLATFORM_CURRENCY, fx: null, month: inr => inr, unit: inr => inr, own: () => null, normal: n => Math.round(n * 100) / 100 }

export function moneyOf(set: CountryPriceRule): BookMoney {
  return {
    currency: set.currency,
    fx: { perInr: perInr(set), asOf: set.rateAsOf },
    month: (inr, plan) => (plan && ownPlanPrice(set, plan.slug, plan.size)) || localMonthly(set, inr),
    unit: inr => localUnit(set, inr),
    own: id => ownItemPrice(set, id),
    normal: amount => normalPrice(amount, set.rounding, minorDigits(set.currency)),
  }
}

const ENDED_SUBSCRIPTION = ['cancelled', 'completed', 'expired', 'superseded', 'abandoned']

/** The currency of the store's running subscription, when it has one: a first checkout not paid yet doesn't count. */
export async function subscribedCurrency(tenantId: string): Promise<string | null> {
  const { rows } = await q(
    `SELECT currency FROM billing_subscriptions
      WHERE tenant_id = $1 AND is_current AND status <> ALL($2::text[]) AND NOT (status = 'created' AND replaces_id IS NULL) LIMIT 1`,
    [tenantId, ENDED_SUBSCRIPTION]
  )
  return rows[0]?.currency ? String(rows[0].currency).trim() : null
}

const termsSet = (s: CountrySet): TermsSet => ({ id: s.id, country: s.country, currency: s.currency, rate: s.rate, factor: s.factor, rateAsOf: s.rateAsOf })

/** The rule's inputs for a country (and a store there): its fixed version, else the one in force, and its subscription. */
async function termsFor(code: string, tenantId: string | null): Promise<{ terms: StoreTerms; set: CountrySet | null }> {
  const [ticked, fixedAny, subscribed] = await Promise.all([
    billedCurrencies(),
    tenantId ? tenantSet(tenantId).catch(() => null) : null,
    tenantId ? subscribedCurrency(tenantId).catch(() => null) : null,
  ])
  const fixed = fixedAny?.country === code ? fixedAny : null
  const live = fixed || subscribed || !ticked.some(c => c !== PLATFORM_CURRENCY) ? null : await liveSet(code).catch(() => null)
  const terms = storeTermsOf({ india: false, switchOn: true, ticked, fixed: fixed && termsSet(fixed), live: live && termsSet(live), subscribed })
  return { terms, set: terms.set ? (terms.set.id === fixed?.id ? fixed : live) : null }
}

const RUPEE_TERMS = (pay: StoreTerms['pay']) => storeTermsOf({ india: pay === 'india', switchOn: pay !== 'ask', ticked: [], fixed: null, live: null, subscribed: null })

export interface StoreMoney {
  terms: StoreTerms
  /** The book's money for the store: its version's own prices and rate, or rupees. */
  money: BookMoney
  /** The version it is priced at, when not rupees (for a page that prices a pick as the bill would). */
  rule?: CountryPriceRule | null
}

/**
 * What a store is charged in (@jeffi/pricing storeTermsOf) and the money its lines are priced in: India rupees; switch off
 * asks, as today; on, its own currency once its country's prices are confirmed and the currency is ticked, else an
 * international card in rupees.
 */
export async function storeMoney(tenantId: string): Promise<StoreMoney> {
  const region = await readTenantRegion(tenantId)
  if (region.isIndia) return { terms: RUPEE_TERMS('india'), money: RUPEES }
  if (!(await intlBillingEnabled())) return { terms: RUPEE_TERMS('ask'), money: RUPEES }
  const { terms, set } = await termsFor(normalCountry(region.country) || HOME_COUNTRY, tenantId)
  return { terms, money: set ? moneyOf(set) : RUPEES, rule: set }
}

export const storeTerms = async (tenantId: string): Promise<StoreTerms> => (await storeMoney(tenantId)).terms

/**
 * The money a country's book is in: the same rule. Rupees, as today, unless the country is abroad, INTL_BILLING_ENABLED
 * is on, its confirmed prices (the store's own fixed version first) are in a currency the console ticked and a provider
 * charges, and the store doesn't already pay in rupees. India never reads anything here.
 */
export async function countryMoney(country: string, opts: { tenantId?: string | null } = {}): Promise<BookMoney> {
  const code = normalCountry(country) || HOME_COUNTRY
  if (code === HOME_COUNTRY || !(await intlBillingEnabled())) return RUPEES
  const { set } = await termsFor(code, opts.tenantId || null)
  return set ? moneyOf(set) : RUPEES
}
