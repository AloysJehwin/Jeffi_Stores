// Figures in overview text, in the store's own money and digits. A rupee store keeps its text letter for letter: the
// bare figure in Indian grouping where its message writes the sign, the sign and figure in the English fallbacks.
// Pure, so client components can use it.
import { DEFAULT_CURRENCY, numberTagFor } from '@jeffi/i18n'
import { moneyCurrency, moneyText } from '@/lib/orders/store-money'

/** A select-list column with the store's currency, read once per query. A row without it reads as INR. */
export const CURRENCY_COL = '(SELECT public.store_currency()) AS currency'

/** The store bills in rupees: its attention keys and texts stay as they were. */
export const billsInRupees = (currency?: string | null) => moneyCurrency(currency) === DEFAULT_CURRENCY

/** A count in the store's digit grouping, Indian for a rupee store. */
export const countText = (n: number, currency?: string | null) => n.toLocaleString(numberTagFor(moneyCurrency(currency), 'en'))

/** A whole amount with its sign: '₹1,23,456' in rupees, '€123,456' in euros. */
export const wholeMoney = (v: number, currency?: string | null) => moneyText(Math.round(v), currency, { maximumFractionDigits: 0 })

/** The {amount} of an attention message: the bare figure in rupees, whose message writes the sign; the whole amount with
 *  its own sign in any other currency, whose message is the key's Abroad twin. */
export const amountParam = (v: number, currency?: string | null) =>
  billsInRupees(currency) ? countText(Math.round(v), currency) : wholeMoney(v, currency)
