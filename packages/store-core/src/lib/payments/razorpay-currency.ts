import { DEFAULT_CURRENCY } from '@jeffi/i18n'
import { moneyCurrency } from '@/lib/orders/store-money'

/** Razorpay (and UPI through it) collect rupees only: whatever they charge or refund is in this currency. */
export const RAZORPAY_CURRENCY = DEFAULT_CURRENCY

/** False for an order or store in another currency, which must never be sent to Razorpay. */
export const isRazorpayCurrency = (currency: string | null | undefined): boolean => moneyCurrency(currency) === RAZORPAY_CURRENCY
