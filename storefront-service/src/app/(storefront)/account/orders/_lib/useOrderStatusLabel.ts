'use client'

import { useCallback } from 'react'
import { useTranslations } from 'next-intl'

// A stored status reads in the visitor's language; one with no words of its own shows as stored.
export function useOrderStatusLabel() {
  const t = useTranslations('account')
  return useCallback(
    (status: string) => {
      const key = `orders.status.${status.replace(/_([a-z])/g, (_, c) => c.toUpperCase())}`
      // i18n-keys: account.orders.status.*
      return t.has(key) ? t(key) : status.charAt(0).toUpperCase() + status.slice(1)
    },
    [t]
  )
}
