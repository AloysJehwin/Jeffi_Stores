import 'server-only'
import { RUPEE, minorDigits, shownMinor, type StoreTerms, type WalletRate } from '@jeffi/pricing'
import { getTenantWallet, type TenantWallet, type WalletLedgerEntry } from '@/lib/payments/wallet'
import type { PlatformPay } from '@/lib/billing/platform-pay'
import { storeTerms } from '@controller/lib/region/country-prices'
import { platformPay } from '@controller/lib/region/intl-billing'

// The wallet abroad: the ledger stays rupees. A store paying the platform in its own currency sees, tops up and spends
// its wallet in it at the rate of the price version it pays (store-core wallet.ts keeps the rate on the wallet, and
// billing/price-version.ts fixes it when the first payment arrives).

export const MIN_TOPUP_INR = 100
const CHOICES_INR = [500, 1000, 2500, 5000]

/** inrRate: rupees one unit is booked at (the version's rate, without its factor), for invoices. */
export type OwnRate = WalletRate & { setId: string; country: string; rateAsOf: string; inrRate: number }

/** What the owner's top-up offers in the store's currency. */
export interface WalletOwn {
  currency: string
  min: number
  amounts: number[]
}

/** The rate the store's wallet is shown at: its version's, when it pays the platform in its own currency. */
export function walletRateOf(t: StoreTerms): OwnRate | null {
  if (t.currency === RUPEE || !t.perInr || !t.set) return null
  return { currency: t.currency, perInr: t.perInr, setId: t.set.id, country: t.set.country, rateAsOf: t.set.rateAsOf, inrRate: t.inrRate }
}

/** 1, 2, 2.5 or 5 times a power of ten: the least of them at or above n. */
export function niceUp(n: number): number {
  const p = 10 ** Math.floor(Math.log10(n))
  return [1, 2, 2.5, 5, 10].map(f => f * p).find(v => v >= n - 1e-9)!
}

/** The rupee choices at the store's rate, made round, and the least it may add (₹100 at its rate, rounded up). */
export function topupChoices(r: WalletRate): WalletOwn {
  return { currency: r.currency, min: Math.ceil(MIN_TOPUP_INR * r.perInr), amounts: [...new Set(CHOICES_INR.map(a => niceUp(a * r.perInr)))] }
}

/** What a top-up is in, for the Wallet page and the top-up route alike: how the store pays, and its own currency's rate. */
export async function topupTerms(tenantId: string): Promise<{ pay: PlatformPay; terms: StoreTerms | null; own: OwnRate | null }> {
  const pay = await platformPay(tenantId)
  const terms = pay === 'card' ? await storeTerms(tenantId) : null
  return { pay, terms, own: terms ? walletRateOf(terms) : null }
}

export type ShownEntry = Omit<WalletLedgerEntry, 'amount'> & { amount: number }
export type ShownWallet = { balance: number; minBalance: number; currency: string; ledger: ShownEntry[]; own: WalletOwn | null }

/** Rupees as a wallet at `rate` shows them, in its currency; as they are without one. */
export const shownInr = (inr: number, rate: WalletRate | null | undefined): number => (rate ? shownMinor(inr, rate) / 10 ** minorDigits(rate.currency) : inr)

/** The wallet as the store sees it: at `rate` (its own, stored one unless given), its rupees as stored without one. */
export function shownWallet(w: TenantWallet, rate: WalletRate | null | undefined = w.shown): ShownWallet {
  const ledger = w.ledger.map(e => ({ ...e, amount: Number(e.amount) }))
  const r = rate ?? null
  if (!r) return { balance: w.balance, minBalance: w.minBalance, currency: w.currency, ledger, own: null }
  const unit = 10 ** minorDigits(r.currency)
  const shown = (inr: number) => shownInr(inr, r)
  return {
    balance: shown(w.balance),
    minBalance: shown(w.minBalance),
    currency: r.currency,
    // A row made in the currency shows exactly what it moved; one in rupees, at the wallet's rate.
    ledger: ledger.map(e => ({ ...e, amount: e.amount_minor != null && e.currency?.trim() === r.currency ? Number(e.amount_minor) / unit : shown(e.amount) })),
    own: topupChoices(r),
  }
}

/** The rate the owner's pages show a wallet at: paying by card, the one its top-ups are charged at; else its stored one. */
export const pageRate = (w: TenantWallet, t: { pay: PlatformPay; own: OwnRate | null }): WalletRate | null => (t.pay === 'card' ? t.own : (w.shown ?? null))

/** What the pages that spend from the wallet show of it: its balance in its currency, and how many units a rupee is
 *  (1 in rupees), so a cost in rupees reads in it too. */
export type ShownBalance = { balance: number; currency: string; perInr: number }
export const shownBalance = (w: Pick<ShownWallet, 'balance' | 'currency'> & { rate: WalletRate | null }): ShownBalance => ({
  balance: w.balance,
  currency: w.currency,
  perInr: w.rate?.perInr ?? 1,
})

/** The wallet as the owner's pages show it (the Wallet page, the overview, Messaging, Documents, Subscribe), the rate it is
 *  shown at (null: rupees) and, in `inr`, its rupees. */
export async function ownerWallet(
  tenantId: string,
  ledgerLimit = 0
): Promise<ShownWallet & { pay: PlatformPay; unlimited: boolean; rate: WalletRate | null; inr: { balance: number; minBalance: number } }> {
  const [w, t] = await Promise.all([getTenantWallet(tenantId, ledgerLimit), topupTerms(tenantId)])
  const rate = pageRate(w, t)
  return { ...shownWallet(w, rate), pay: t.pay, unlimited: w.unlimited, rate, inr: { balance: w.balance, minBalance: w.minBalance } }
}
