import 'server-only'
import { RUPEE, minorDigits, shownMinor, type StoreTerms, type WalletRate } from '@jeffi/pricing'
import { setWalletRate, type TenantWallet, type WalletLedgerEntry } from '@/lib/payments/wallet'
import { fixTenantPrices } from '@controller/lib/region/country-prices'

// The wallet abroad: the ledger stays rupees. A store paying the platform in its own currency sees, tops up and spends
// its wallet in it at the rate of the price version it pays (store-core wallet.ts keeps the rate on the wallet).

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

/** Before a payment in the store's own currency: its version is fixed and its wallet is shown at that version's rate. */
export async function holdWalletRate(tenantId: string, r: OwnRate): Promise<void> {
  await fixTenantPrices(tenantId, r.country, null, r.setId)
  const s = await setWalletRate(tenantId, r, { first: true })
  if (!s.ok) throw new Error(s.error)
}

export type ShownEntry = Omit<WalletLedgerEntry, 'amount'> & { amount: number }

/** The wallet as the store sees it: its own currency's amounts when it has one, its rupees as stored otherwise. */
export function shownWallet(w: TenantWallet): { balance: number; minBalance: number; currency: string; ledger: ShownEntry[]; own: WalletOwn | null } {
  const ledger = w.ledger.map(e => ({ ...e, amount: Number(e.amount) }))
  const r = w.shown
  if (!r) return { balance: w.balance, minBalance: w.minBalance, currency: w.currency, ledger, own: null }
  const unit = 10 ** minorDigits(r.currency)
  const shown = (inr: number) => shownMinor(inr, r) / unit
  return {
    balance: shown(w.balance),
    minBalance: shown(w.minBalance),
    currency: r.currency,
    // A row made in the currency shows exactly what it moved; one in rupees, at the wallet's rate.
    ledger: ledger.map(e => ({ ...e, amount: e.amount_minor != null && e.currency?.trim() === r.currency ? Number(e.amount_minor) / unit : shown(e.amount) })),
    own: topupChoices(r),
  }
}
