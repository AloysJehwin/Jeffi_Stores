import 'server-only'
import { MixedCurrency, RUPEE, minorDigits, minorUnits, toMoney } from '@jeffi/pricing'
import { controlPlanePool } from '@/lib/tenant-registry'
import { presetOf } from '@/lib/compute/presets'
import type { ComputeSpec } from '@/lib/compute/spec'
import { PaymentAbroadOff } from '@controller/lib/region/intl-billing'
import type { StoreMoney } from '@controller/lib/region/country-prices'
import type { BillingLine, LineKind, OnBill } from './lines'
import type { BillingSubscription, PlannedChange } from './subscription'

// A workspace's bill in the store's own currency (@jeffi/pricing billing-terms). A subscription, its lines and its
// charges count in the smallest unit of one currency; a rupee price of the Indian list becomes the store's price at its
// version (its own price first). Nothing is ever added up from two currencies: such a change is refused and logged.

/** Where a country keeps its own price of a line (country_price_sets.item_prices, the book's add-on ids). */
const OWN_ID: Partial<Record<LineKind, string>> = {
  showcase_site: 'showcase_site',
  messaging_addon: 'messaging',
  ad_free: 'ad_free',
  showcase_multilingual: 'showcase_multilingual',
}

/** A store plan's tier and size, for a country's own price of it. */
export type PlanKey = { slug: string; size: string } | null

/** A monthly rupee price of the Indian list as the store's subscription charges it: the smallest unit of its currency. */
export function lineMinor(m: StoreMoney, kind: LineKind, inr: number, plan: PlanKey = null): number {
  if (m.terms.currency === RUPEE) return Math.round(inr * 100)
  // Free stays free in every currency (an own price never makes a line that costs nothing cost something).
  if (!(inr > 0)) return 0
  const id = OWN_ID[kind]
  const amount = (id ? m.money.own(id) : null) ?? m.money.month(inr, plan ?? undefined)
  return minorUnits(toMoney(amount, m.terms.currency))
}

/** Rupees an amount in the smallest unit of `currency` is worth at `inrRate` (rupees per unit); exact for rupees. */
export const rupeesOf = (minor: number, currency: string, inrRate: number): number =>
  currency === RUPEE ? minor / 100 : Math.round((minor / 10 ** minorDigits(currency)) * inrRate * 100) / 100

/** The size a spec is priced at, when it is one of the presets. */
export const specSize = (spec: unknown): string | null => {
  try {
    const p = spec ? presetOf(spec as ComputeSpec) : 'custom'
    return p === 'custom' ? null : p
  } catch {
    return null
  }
}

/** The store's plan tier and size as saved (tenants.plan_id, tenant_compute.preset). */
export async function storePlanKey(tenantId: string): Promise<PlanKey> {
  const r = await controlPlanePool().query<{ slug: string | null; preset: string | null }>(
    `SELECT p.slug, c.preset FROM tenants t LEFT JOIN plans p ON p.id = t.plan_id LEFT JOIN tenant_compute c ON c.tenant_id = t.id WHERE t.id = $1`,
    [tenantId]
  )
  const row = r.rows[0]
  return row?.slug && row.preset && row.preset !== 'custom' ? { slug: row.slug, size: row.preset } : null
}

/**
 * A line never paid, priced in rupees, moved onto a bill in another currency: its rupee price becomes the store's at
 * its version, as a new line's would. Paid lines, and lines in a third currency, stay as they are (mixedOnBill refuses
 * a bill that would charge them).
 */
export function rebill(l: BillingLine, m: StoreMoney, plan: PlanKey): BillingLine {
  const to = m.terms.currency
  if (l.currency === to || l.currency !== RUPEE || !(l.status === 'trial' || l.status === 'awaiting_payment' || l.status === 'legacy_wallet')) return l
  const key = l.kind === 'store_plan' ? plan : null
  const next = l.nextAmountPaise == null ? null : lineMinor(m, l.kind, l.nextAmountPaise / 100, key)
  return { ...l, currency: to, amountPaise: lineMinor(m, l.kind, l.amountPaise / 100, key), nextAmountPaise: next }
}

/** Whether a planned bill mixes currencies: a line it charges, or the subscription it replaces, in another currency. */
export function mixedOnBill(p: { after: readonly BillingLine[]; onBill: OnBill; at: number }, replaces: { currency: string } | null, currency: string): MixedCurrency | null {
  if (replaces && replaces.currency !== currency) return new MixedCurrency(currency, replaces.currency, 'subscription replaced')
  const l = p.after.find(x => p.onBill(x, p.at) && x.currency !== currency)
  return l ? new MixedCurrency(currency, l.currency, `line ${l.kind}${l.ref ? ` ${l.ref}` : ''}`) : null
}

/** Platform coupons count their worth in rupees: they are held only on a bill in rupees for now. */
export const couponsApply = (currency: string) => currency === RUPEE

/** A store whose currency was unticked after it subscribed: nothing new is charged in it until staff look. */
export class CurrencyNotCharged extends Error {
  constructor(readonly currency: string) {
    super(`New charges in ${currency} are off for this store`)
    this.name = 'CurrencyNotCharged'
  }
}

/** A bill in another currency than rupees without the price version it is counted at. */
export class NoPriceVersion extends Error {
  constructor(readonly currency: string) {
    super(`A bill in ${currency} has no price version to count it at`)
    this.name = 'NoPriceVersion'
  }
}

/** Logs a refusal where staff read billing faults (the controller's log), with the store it happened to. */
export function logRefusal(tenantId: string, e: Error): void {
  console.error(`[billing] ${tenantId}: ${e.message}`)
}

/**
 * Refuses (and logs) a change a store abroad can't be charged for: cards from abroad off, its currency unticked, two
 * currencies, or a bill in its own currency without a price version (a lower one too: it would be counted at no rate).
 */
export function billRefusal(tenantId: string, p: PlannedChange, m: StoreMoney, replaces: BillingSubscription | null): Error | null {
  if (p.kind === 'unchanged' || p.kind === 'cancel') return null
  // Paying less asks nothing new of the owner's card.
  const charges = p.kind !== 'decrease'
  if (charges && m.terms.pay === 'ask') return new PaymentAbroadOff()
  const e =
    (m.terms.currency !== RUPEE && !m.terms.set ? new NoPriceVersion(m.terms.currency) : null) ??
    (charges && !m.terms.chargeable ? new CurrencyNotCharged(m.terms.currency) : null) ??
    mixedOnBill(p, replaces, m.terms.currency)
  if (e) logRefusal(tenantId, e)
  return e
}
