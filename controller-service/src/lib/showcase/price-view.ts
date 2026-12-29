import { DEFAULT_LOCALE, formatNumber } from '@jeffi/i18n'
import { RUPEE, SHOWCASE_PRICES_INR, fromMinor, minorDigits, readMoney, shownMinor, toMoney, type Money, type ShowcaseItem, type WalletRate } from '@jeffi/pricing'
import { priceText } from '@controller/lib/showcase-custom/price-text'

// A Showcase price and the wallet that pays it, as the server's answers carry them: amount, currency and the text to show.
// A field named …Inr holds rupees and nothing else: an answer in another currency leaves it out. `rate` is the one the
// rupee wallet is shown at when the price is in the store's own currency, else null. Client-safe.

export interface PriceView extends Money {
  /** "₹199", "$2.50". */
  text: string
}

/** What a run took from the wallet; rupees under the older name too. */
export interface Charged {
  chargedInr?: number
  charged?: PriceView
}

export const priceView = (m: Money, locale: string = DEFAULT_LOCALE): PriceView => ({ amount: m.amount, currency: m.currency, text: priceText(m, locale) })

/** India's price, for where the workspace's own can't be read. */
export const listedPrice = (id: ShowcaseItem): PriceView => priceView(toMoney(SHOWCASE_PRICES_INR[id], RUPEE))

/** For an older …Inr field that is always a number: the price in rupees, else India's. */
export const inrField = (id: ShowcaseItem, m: Money): number => (m.currency === RUPEE ? m.amount : SHOWCASE_PRICES_INR[id])

/** The price a page says it showed: { amount, currency }, or a bare number, which is rupees. */
export const seenPrice = (v: unknown): Money | null =>
  readMoney(typeof v === 'number' || typeof v === 'string' ? { amount: v, currency: RUPEE } : v)

export const priceFields = (m: Money, locale?: string): { priceInr?: number; price: PriceView } => ({
  ...(m.currency === RUPEE ? { priceInr: m.amount } : {}),
  price: priceView(m, locale),
})

/** An amount in the server's own English messages; rupees without a trailing zero, as they always read: "₹1,234.5". */
export const priceWords = (m: Money): string =>
  m.currency === RUPEE ? formatNumber(m.amount, { style: 'currency', currency: RUPEE, minimumFractionDigits: 0, maximumFractionDigits: 2 }) : priceText(m, DEFAULT_LOCALE)

/** Rupees of the wallet as its owner sees them. */
export const walletMoney = (inr: number, rate: WalletRate | null): Money => (rate ? fromMinor(shownMinor(inr, rate), rate.currency) : toMoney(inr, RUPEE))

/** What to add for a shortfall, rounded up; a paisa of rounding never asks for a cent more. */
export const moneyToAdd = (shortInr: number, rate: WalletRate | null): Money =>
  rate ? fromMinor(Math.max(0, Math.ceil((shortInr - 0.005) * rate.perInr * 10 ** minorDigits(rate.currency) - 1e-9)), rate.currency) : toMoney(shortInr, RUPEE)

export const balanceFields = (inr: number, rate: WalletRate | null, locale?: string): { balanceInr?: number; balance: PriceView } => ({
  ...(rate ? {} : { balanceInr: inr }),
  balance: priceView(walletMoney(inr, rate), locale),
})

/** What a wallet that can't pay has and needs; `w` in rupees, as walletCanPay answers. */
export const walletFields = (w: { balance: number; shortInr: number }, rate: WalletRate | null, locale?: string): { balanceInr?: number; neededInr?: number; balance: PriceView; needed: PriceView } => ({
  ...balanceFields(w.balance, rate, locale),
  ...(rate ? {} : { neededInr: w.shortInr }),
  needed: priceView(moneyToAdd(w.shortInr, rate), locale),
})

/** `inr` is what the ledger gave: a price in another currency was taken as shown, or not at all. */
export const chargedFields = (price: Money, inr: number, locale?: string): Charged =>
  price.currency === RUPEE
    ? { chargedInr: inr, charged: priceView(toMoney(inr, RUPEE), locale) }
    : { charged: priceView({ amount: inr > 0 ? price.amount : 0, currency: price.currency }, locale) }

/** The wallet's refusal (PaidGenerationError) of a price in the store's own currency, said in that currency. */
export function inOwnCurrency<E>(err: E, price: Money, rate: WalletRate | null, locale?: string): E {
  const e = err as unknown as { name?: string; code?: string; message: string; balanceInr?: number; neededInr?: number } | null
  if (!rate || e?.name !== 'PaidGenerationError') return err
  const wallet = { balance: e.balanceInr ?? 0, shortInr: e.neededInr ?? 0 }
  const message = e.code === 'wallet_low' ? `Your AI wallet needs ${priceWords(moneyToAdd(wallet.shortInr, rate))} more: this costs ${priceWords(price)}.` : e.message
  const { code } = e
  Object.assign(e, { message, body: () => ({ error: message, code, price: priceView(price, locale), ...walletFields(wallet, rate, locale) }) })
  return err
}
