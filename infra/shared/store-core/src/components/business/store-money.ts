'use client'

import { useLocale } from 'next-intl'
import { DEFAULT_CURRENCY, currencySymbol, isSupportedStoreCurrency, readTypedAmount, typedAmount } from '@jeffi/i18n'
import { plainPrice } from '@/components/visitor/prices'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

const known = (currency?: string | null): string => (currency && isSupportedStoreCurrency(currency) ? currency : DEFAULT_CURRENCY)

// The one sign helper is @jeffi/i18n's; this file's importers keep reading it here.
export { currencySymbol }

/** Whole rupees without decimals ("₹2,500"), any other amount with its currency's own ("₹2,500.50", "€2,500.00"). */
export const looseMoney = (amount: number, currency: string, locale: string): string => plainPrice(amount, known(currency), locale)

/** The store's currency (India's when no region is known), its sign and loose amounts in it; `read` takes an amount from a
 *  field (null for what can't be read), `typed` writes one into it, both as the page writes money. */
export function useStoreCurrency() {
  const locale = useLocale()
  const code = known(useStoreConfig().region?.currency)
  return {
    code,
    symbol: currencySymbol(code, locale),
    loose: (amount: number): string => looseMoney(amount, code, locale),
    read: (text: string): number | null => readTypedAmount(text, code, locale),
    typed: (amount: number): string => typedAmount(amount, code, locale, Number.isInteger(amount) ? 0 : undefined),
  }
}
