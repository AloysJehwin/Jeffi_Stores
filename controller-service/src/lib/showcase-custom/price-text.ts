import { currencyDigits, formatMoney } from '@jeffi/i18n'
import type { Price } from './types'

/** A price as the owner reads it, in its own currency; a whole amount without decimals. */
export const priceText = (p: Price, locale: string): string =>
  formatMoney(p.amount, { currency: p.currency, locale, fractionDigits: Number.isInteger(p.amount) ? 0 : currencyDigits(p.currency) })
