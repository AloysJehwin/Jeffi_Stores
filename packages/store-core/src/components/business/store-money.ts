'use client'

import { useLocale } from 'next-intl'
import { DEFAULT_CURRENCY, currencyDigits, isSupportedStoreCurrency, numberTagFor } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

const known = (currency?: string | null): string => (currency && isSupportedStoreCurrency(currency) ? currency : DEFAULT_CURRENCY)

/** A currency's sign for labels such as "Target price (₹)", or its code when it has none ("AED"). */
export function currencySymbol(currency: string, locale: string): string {
  const code = known(currency)
  const sign = new Intl.NumberFormat(numberTagFor(code, locale), { style: 'currency', currency: code })
    .formatToParts(0)
    .find(p => p.type === 'currency')
  return sign?.value ?? code
}

/** An amount without fixed decimals, as the portal printed rupees before: "₹2,500", "₹2,500.5". */
export function looseMoney(amount: number, currency: string, locale: string): string {
  const code = known(currency)
  return new Intl.NumberFormat(numberTagFor(code, locale), {
    style: 'currency',
    currency: code,
    minimumFractionDigits: 0,
    maximumFractionDigits: currencyDigits(code) === 0 ? 0 : 3,
  }).format(amount)
}

/** The store's currency (India's when no region is known), its sign and loose amounts in it. */
export function useStoreCurrency(): { code: string; symbol: string; loose: (amount: number) => string } {
  const locale = useLocale()
  const code = known(useStoreConfig().region?.currency)
  return { code, symbol: currencySymbol(code, locale), loose: amount => looseMoney(amount, code, locale) }
}
