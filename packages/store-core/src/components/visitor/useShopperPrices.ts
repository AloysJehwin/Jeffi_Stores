'use client'

import { useMemo } from 'react'
import { useLocale } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { currencySign, isRupees, plainPrice, storeCurrency, withSign } from './prices'

export type ShopperPrices = ReturnType<typeof useShopperPrices>

const TWO_DIGITS: Intl.NumberFormatOptions = { minimumFractionDigits: 2, maximumFractionDigits: 2 }

/** The store's currency on shopper pages: `money` with the currency's digits, `plain` without forced zeros (product
 *  cards), and the sign for labels such as "Min {currency}". India's until the store's region is known. */
export function useShopperPrices() {
  const fmt = useStoreFormatters()
  const locale = useLocale()
  const currency = storeCurrency(useStoreConfig().region?.currency)
  return useMemo(() => {
    const rupees = isRupees(currency)
    return {
      currency,
      rupees,
      money: fmt.money,
      number: fmt.number,
      plain: (amount: number, maxDigits?: number) => plainPrice(amount, currency, locale, maxDigits),
      sign: currencySign(currency, locale),
      withSign: (text: string) => withSign(text, currency, locale),
      /** Rupees keep the page's own rupee message ("Rs. {amount}", two decimals); other currencies print the formatted
       *  amount, through `other` when the text needs more than the amount. */
      amount: (value: number, rupeeMessage: (amount: string) => string, other: (money: string) => string = m => m) =>
        rupees ? rupeeMessage(fmt.number(value, TWO_DIGITS)) : other(fmt.money(value)),
    }
  }, [fmt, currency, locale])
}
