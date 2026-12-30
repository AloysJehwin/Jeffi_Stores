// What Jeffi Stores charges a store (wallet, plans, AI credits, messaging) is billed in rupees whatever the store's own
// currency, so these amounts never follow the store's region. No 'use client': server code formats them too.
import { useCallback } from 'react'
import { useLocale } from 'next-intl'
import { DEFAULT_CURRENCY, formatMoney } from '@jeffi/i18n'

export const PLATFORM_CURRENCY = DEFAULT_CURRENCY

export type PlatformMoneyOptions = { fractionDigits?: number; locale?: string }

/** A platform amount, in rupees; `fractionDigits` caps the decimals as formatMoney does. */
export function formatPlatformMoney(amount: number, options: PlatformMoneyOptions = {}): string {
  return formatMoney(amount, { ...options, currency: PLATFORM_CURRENCY })
}

/** formatPlatformMoney in the page's language. */
export function usePlatformMoney(): (amount: number, options?: Omit<PlatformMoneyOptions, 'locale'>) => string {
  const locale = useLocale()
  return useCallback(
    (amount: number, options?: Omit<PlatformMoneyOptions, 'locale'>) => formatPlatformMoney(amount, { ...options, locale }),
    [locale],
  )
}
