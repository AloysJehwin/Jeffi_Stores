import 'server-only'
import { DEFAULT_CURRENCY, roundMoney } from '@jeffi/i18n'
import { getWalletBalance } from '@/lib/payments/wallet'
import { SHOWCASE_REDESIGN_PRICE_INR } from '@/lib/showcase/types'
import type { Price } from './types'

// The custom design's price, read here only: once the price book is merged, customPrice asks it (itemPriceFor) and
// nothing else changes. Nothing is converted: a wallet holding another currency than the price is not charged.

/** What a custom design costs the workspace now, in its currency; null where there is no such price. Until the price
 *  book: the platform's rupee price for every workspace. */
export async function customPrice(_tenantId: string | null): Promise<Price | null> {
  return { amount: SHOWCASE_REDESIGN_PRICE_INR, currency: DEFAULT_CURRENCY }
}

/** The currency the workspace's wallet holds, upper case; null when it can't be read. */
export async function walletCurrency(tenantId: string): Promise<string | null> {
  const w = await getWalletBalance(tenantId).catch(() => null)
  return w?.currency ? w.currency.trim().toUpperCase() : null
}

/** A price as the page sent it back, or null. */
export function cleanPrice(v: unknown): Price | null {
  const p = v && typeof v === 'object' ? (v as Record<string, unknown>) : null
  const amount = Number(p?.amount)
  const currency = typeof p?.currency === 'string' ? p.currency.trim().toUpperCase() : ''
  return Number.isFinite(amount) && amount > 0 && /^[A-Z]{3}$/.test(currency) ? { amount: roundMoney(amount, currency), currency } : null
}

export const samePrice = (a: Price | null, b: Price | null): boolean => !!a && !!b && a.currency === b.currency && roundMoney(a.amount, a.currency) === roundMoney(b.amount, b.currency)

/** An amount the wallet charged, in the price's currency, at its minor unit. */
export const inCurrency = (amount: number, currency: string): Price => ({ amount: roundMoney(Number(amount) || 0, currency), currency })
