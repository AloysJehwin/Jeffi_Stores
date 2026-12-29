// What a store is charged in and the money rules around it (pure). The platform's books stay in rupees inside: a
// subscription, its lines and its charges carry their own currency and count in its smallest unit, the wallet's ledger
// stays rupees and shows the store its own currency at the one rate of the price version it pays. Amounts are never
// mixed from two currencies: a mismatch is refused (and logged by the caller), never converted on a guess.
import { minorDigits, providerFor } from './country-prices'

export const RUPEE = 'INR'

/** How a store pays the platform: in India by UPI, mandate or card; abroad by card; 'ask' while payments abroad are off. */
export type PayMode = 'india' | 'ask' | 'card'

/** A confirmed version of a country's prices, as the terms read it. */
export interface TermsSet {
  id: string
  country: string
  currency: string
  /** The currency per rupee on its date (the plain rate). */
  rate: number
  /** Its prices against India's converted ones. */
  factor: number
  rateAsOf: string
}

export interface StoreTerms {
  pay: PayMode
  /** What the store is charged in: rupees, or its version's currency once confirmed and ticked. */
  currency: string
  /** Rupee prices × perInr = the currency (the version's rate with its factor): the wallet's rate. Null in rupees. */
  perInr: number | null
  /** Rupees per unit at the version's plain rate, for reports in rupees; 1 in rupees. */
  inrRate: number
  /** The version it pays, or would be fixed to at its first subscription; null in rupees. */
  set: TermsSet | null
  /** False when a new charge in `currency` is refused: it was unticked after the store subscribed in it. */
  chargeable: boolean
}

export interface TermsInput {
  india: boolean
  /** INTL_BILLING_ENABLED. */
  switchOn: boolean
  /** The currencies billing may charge (the console's setting; rupees always). */
  ticked: readonly string[]
  /** The version fixed for the store (tenant_price_sets), when it is its country's. */
  fixed: TermsSet | null
  /** The country's version in force for new subscriptions. */
  live: TermsSet | null
  /** The currency of the store's current subscription, when it has one. */
  subscribed: string | null
}

const rupees = (pay: PayMode): StoreTerms => ({ pay, currency: RUPEE, perInr: null, inrRate: 1, set: null, chargeable: true })

const own = (set: TermsSet, chargeable: boolean): StoreTerms => ({
  pay: 'card',
  currency: set.currency,
  perInr: set.rate * set.factor,
  inrRate: 1 / set.rate,
  set,
  chargeable,
})

/** Whether billing may charge a new amount in this currency: ticked in the console and a provider takes it. */
export const canCharge = (currency: string, ticked: readonly string[]): boolean =>
  currency === RUPEE || (ticked.includes(currency) && !!providerFor(currency))

/**
 * The three states. Switch off: 'ask', as today. On, without confirmed prices or with their currency not ticked: an
 * international card in rupees, as today. On, confirmed and ticked: the country's own currency everywhere. A store keeps
 * the currency it subscribed in: one paying rupees stays in rupees, and one whose currency is unticked later keeps its
 * running subscription (new charges are refused) rather than being moved to rupees on a guess.
 */
export function storeTermsOf(i: TermsInput): StoreTerms {
  if (i.india) return rupees('india')
  if (!i.switchOn) return rupees('ask')
  if (i.subscribed === RUPEE) return rupees('card')
  const set = i.fixed ?? (i.subscribed ? null : i.live)
  if (set && set.currency !== RUPEE && set.rate > 0 && set.factor > 0) {
    if (canCharge(set.currency, i.ticked)) return own(set, true)
    if (i.subscribed === set.currency) return own(set, false)
  }
  // Charged in a currency without its version: nothing new is charged until staff look.
  if (i.subscribed) return { ...rupees('card'), currency: i.subscribed, chargeable: false }
  return rupees('card')
}

// ── Never two currencies in one amount ──

export class MixedCurrency extends Error {
  constructor(
    readonly want: string,
    readonly got: string,
    readonly where: string
  ) {
    super(`${where}: an amount in ${got} where ${want} is due; refused, not converted`)
    this.name = 'MixedCurrency'
  }
}

/** Throws MixedCurrency unless `got` (rupees when absent) is `want`. */
export function oneCurrency(want: string, got: string | null | undefined, where: string): void {
  const have = (got || RUPEE).trim().toUpperCase()
  if (have !== want.trim().toUpperCase()) throw new MixedCurrency(want, have, where)
}

// ── The wallet: rupees inside, the store's currency outside ──

/** The rate a wallet shows its rupees at: the store's version (its currency per rupee, factor in it). */
export interface WalletRate {
  currency: string
  perInr: number
}

const r2 = (n: number) => Math.round(n * 100) / 100
/** Halves away from zero, so a debt shows as the same amount as a balance. */
const whole = (n: number) => Math.sign(n) * Math.round(Math.abs(n))
const unit = (currency: string) => 10 ** minorDigits(currency)

/** The rupee ledger (paise) is finer than half the currency's smallest unit, so every amount of it shows exactly. */
export const ledgerFineEnough = (r: WalletRate): boolean => r.perInr > 0 && r.perInr * unit(r.currency) < 100

/** A rupee balance as the store sees it, in the currency's smallest unit. */
export const shownMinor = (balanceInr: number, r: WalletRate): number => whole(balanceInr * r.perInr * unit(r.currency))

/** The rupees (to the paisa) that show as exactly `minor`. */
export const inrOfMinor = (minor: number, r: WalletRate): number => r2(minor / unit(r.currency) / r.perInr)

/** Rupees to add so the balance shown goes up by exactly `minor` (a top-up, a refund). */
export const creditInrFor = (balanceInr: number, minor: number, r: WalletRate): number =>
  r2(inrOfMinor(shownMinor(balanceInr, r) + minor, r) - balanceInr)

/** Rupees to take so the balance shown goes down by exactly `minor` (a price of the list, in its cents). */
export const debitInrFor = (balanceInr: number, minor: number, r: WalletRate): number =>
  r2(balanceInr - inrOfMinor(shownMinor(balanceInr, r) - minor, r))

/** The one adjusting entry when a store moves to another version: its balance in its own currency stays the same. */
export const moveInrFor = (balanceInr: number, from: WalletRate, to: WalletRate): number => {
  if (from.currency !== to.currency) throw new MixedCurrency(from.currency, to.currency, 'price version move')
  return r2(inrOfMinor(shownMinor(balanceInr, from), to) - balanceInr)
}

// ── Coupons ──

/** A coupon's benefit as the money rules read it. */
export interface CouponTerms {
  kind: string
  percentOff?: number | null
  amountOffInr?: number | null
}

/** A rupee amount off fits a rupee bill only; a share off and free months fit any currency. */
export const couponFitsCurrency = (b: CouponTerms, currency: string): boolean =>
  currency === RUPEE || !(b.kind === 'plan' && b.percentOff == null && (b.amountOffInr ?? 0) > 0)

// ── Export invoices ──

/** An amount charged abroad and its rupee value at the day's rate (rupees per unit), as the GST return wants it. */
export function exportValue(minor: number, currency: string, inrPerUnit: number): { amount: number; inr: number } {
  const amount = minor / unit(currency)
  return { amount, inr: r2(amount * inrPerUnit) }
}
