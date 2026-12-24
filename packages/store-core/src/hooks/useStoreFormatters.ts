'use client'

import { useMemo } from 'react'
import { useLocale } from 'next-intl'
import { createFormatters, type Formatters } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

/**
 * Formatters in the page's language and the store's currency and time zone, from the region RootLayout puts in the
 * store config (India's on the platform, and until a region is known). The client twin of getStoreFormatters().
 */
export function useStoreFormatters(): Formatters {
  const locale = useLocale()
  const region = useStoreConfig().region
  const currency = region?.currency
  const timeZone = region?.timeZone
  return useMemo(() => createFormatters(locale, { currency, timeZone }), [locale, currency, timeZone])
}
