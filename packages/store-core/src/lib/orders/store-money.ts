// Store money in its own currency. INR keeps round2's exact result (toFixed): roundMoney rounds half away from zero in
// decimal, and the two differ by a paisa on about 0.5% of GST and percentage amounts, so Indian totals never move.
// Pure, so client code can use it: the server reads the currency from lib/region, or from the order's own row.
import { DEFAULT_CURRENCY, formatMoney, numberTagFor, roundMoney } from '@jeffi/i18n'
import { round2 } from '@/lib/catalog/gst'

/** Upper-case code. A missing one is the column default, INR, so rows and callers from before W02 read as before. */
export function moneyCurrency(currency: string | null | undefined): string {
  const code = typeof currency === 'string' ? currency.trim().toUpperCase() : ''
  return code || DEFAULT_CURRENCY
}

/** At the currency's minor unit: round2 for INR, roundMoney for the rest (whole yen for JPY). */
export function roundStoreMoney(amount: number, currency: string | null | undefined): number {
  const code = moneyCurrency(currency)
  return code === DEFAULT_CURRENCY ? round2(amount) : roundMoney(amount, code)
}

/** Where the code rounded with Math.round(n * 100) / 100: INR keeps exactly that, the rest round at their minor unit. */
export function roundStoreCents(amount: number, currency: string | null | undefined): number {
  const code = moneyCurrency(currency)
  return code === DEFAULT_CURRENCY ? Math.round(amount * 100) / 100 : roundMoney(amount, code)
}

/** Where the code kept a plain product (price times a quantity of 2.5 m): INR keeps it, the rest round at their minor unit. */
export function roundStoreLine(amount: number, currency: string | null | undefined): number {
  const code = moneyCurrency(currency)
  return code === DEFAULT_CURRENCY ? amount : roundMoney(amount, code)
}

// SQL for a new row's currency: its order's (or payment's) own, never the store's later setting; the store's when there
// is none. The column is NOT NULL, so an explicit NULL would fail where leaving it out took the INR default.
export const orderCurrencySql = (orderId: string): string =>
  `COALESCE((SELECT o.currency FROM orders o WHERE o.id = ${orderId}), public.store_currency())`
export const paymentCurrencySql = (paymentId: string, orderId: string): string =>
  `COALESCE((SELECT p.currency FROM payments p WHERE p.id = ${paymentId}), (SELECT o.currency FROM orders o WHERE o.id = ${orderId}), public.store_currency())`

const symbols = new Map<string, string>()
function symbolOf(code: string): string {
  let s = symbols.get(code)
  if (s == null) {
    const parts = new Intl.NumberFormat(numberTagFor(code, 'en'), { style: 'currency', currency: code }).formatToParts(0)
    s = parts.find(p => p.type === 'currency')?.value ?? code
    symbols.set(code, s)
  }
  return s
}

/**
 * An amount in staff-facing text (tasks, activity, errors). INR keeps the exact text it had: the symbol before `inr` when
 * that is the caller's own number text, before the amount in Indian grouping when it is toLocaleString options, else
 * before the amount as written. Other currencies read in their own symbol and digits, whole when the options say 0.
 */
export function moneyText(amount: number | string, currency: string | null | undefined, inr?: string | Intl.NumberFormatOptions): string {
  const code = moneyCurrency(currency)
  if (code !== DEFAULT_CURRENCY) {
    const whole = typeof inr === 'object' && inr.maximumFractionDigits === 0
    return formatMoney(Number(amount), { currency: code, ...(whole ? { fractionDigits: 0 } : {}) })
  }
  const text = typeof inr === 'string' ? inr : inr ? Number(amount).toLocaleString(numberTagFor(code, 'en'), inr) : String(amount)
  return `${symbolOf(code)}${text}`
}
