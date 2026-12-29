import 'server-only'
import { RUPEE, debitInrFor, minorUnits, type Money, type WalletRate } from '@jeffi/pricing'
import { holdPriceVersion } from '@/lib/billing/price-version'
import { getWalletBalance } from '@/lib/payments/wallet'
import { walletRateOf, type OwnRate } from '@controller/lib/billing/wallet-currency'
import { storeTerms } from '@controller/lib/region/country-prices'

// What a price takes from a workspace's wallet. The ledger is in rupees: a rupee price is taken as it is, a price in the
// store's own currency at the rate its wallet is shown at (the price version it pays), so the balance it sees goes down
// by exactly that price. Never India's price in its place, and never another rate.

export interface WalletCharge {
  ok: true
  /** What the ledger takes, in rupees. */
  inr: number
  /** null for a rupee price. */
  rate: WalletRate | null
  /** The store's first payment in its own currency: fixed by holdCharge before the debit. */
  first: OwnRate | null
}

/** no_price: the wallet can't be charged in the price's currency. */
export type ChargeRefusal = { ok: false; code: 'no_price' | 'wallet_unavailable' }

export const rupeeCharge = (inr: number): WalletCharge => ({ ok: true, inr, rate: null, first: null })

export async function walletCharge(tenantId: string, price: Money): Promise<WalletCharge | ChargeRefusal> {
  const w = await getWalletBalance(tenantId).catch(() => null)
  if (!w?.currency) return { ok: false, code: 'wallet_unavailable' }
  if (w.currency.trim().toUpperCase() !== RUPEE) return { ok: false, code: 'no_price' }
  if (price.currency === RUPEE) return rupeeCharge(price.amount)
  const terms = w.shown ? null : await storeTerms(tenantId).catch(() => null)
  if (!w.shown && !terms) return { ok: false, code: 'wallet_unavailable' }
  const first = terms ? walletRateOf(terms) : null
  const rate = w.shown ?? first
  if (!rate || rate.currency !== price.currency) return { ok: false, code: 'no_price' }
  return { ok: true, inr: debitInrFor(w.balance, minorUnits(price), rate), rate, first }
}

/** Right before the debit: a first payment fixes the price version. False when the wallet can't be kept in the price's
 *  currency, or another version (another rate) was fixed meanwhile: nothing may be charged then. */
export async function holdCharge(tenantId: string, charge: WalletCharge): Promise<boolean> {
  if (!charge.first) return true
  try {
    return (await holdPriceVersion(tenantId, charge.first.setId)) === charge.first.setId
  } catch (err) {
    console.error(`[showcase] wallet of ${tenantId} not set to ${charge.first.currency}:`, err instanceof Error ? err.message : err)
    return false
  }
}
