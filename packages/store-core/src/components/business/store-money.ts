'use client'

import { useLocale } from 'next-intl'
import { DEFAULT_CURRENCY, currencySymbol, isSupportedStoreCurrency } from '@jeffi/i18n'
import { plainPrice } from '@/components/visitor/prices'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

const known = (currency?: string | null): string => (currency && isSupportedStoreCurrency(currency) ? currency : DEFAULT_CURRENCY)

// The one sign helper is @jeffi/i18n's; this file's importers keep reading it here.
export { currencySymbol }

/** Rupees without fixed decimals, as the portal always printed them ("₹2,500", "₹2,500.5"); other currencies with their own ("€2,500.50"). */
export const looseMoney = (amount: number, currency: string, locale: string): string => plainPrice(amount, known(currency), locale)

/** The store's currency (India's when no region is known), its sign and loose amounts in it. */
export function useStoreCurrency(): { code: string; symbol: string; loose: (amount: number) => string } {
  const locale = useLocale()
  const code = known(useStoreConfig().region?.currency)
  return { code, symbol: currencySymbol(code, locale), loose: amount => looseMoney(amount, code, locale) }
}
