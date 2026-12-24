'use client'

import { useMemo } from 'react'
import { useLocale } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { currencySign, isRupees, plainPrice, storeCurrency } from './prices'

/** The store's currency on shopper pages: `money` with the currency's digits, `plain` without forced zeros (product
 *  cards), and the sign for labels such as "Min {currency}". India's until the store's region is known. */
export function useShopperPrices() {
  const fmt = useStoreFormatters()
  const locale = useLocale()
  const currency = storeCurrency(useStoreConfig().region?.currency)
  return useMemo(
    () => ({
      currency,
      rupees: isRupees(currency),
      money: fmt.money,
      number: fmt.number,
      plain: (amount: number, maxDigits?: number) => plainPrice(amount, currency, locale, maxDigits),
      sign: currencySign(currency, locale),
    }),
    [fmt, currency, locale],
  )
}
