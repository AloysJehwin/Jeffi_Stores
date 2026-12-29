'use client'

import { useStoreFormatters } from '@/hooks/useStoreFormatters'

/** An order amount in the order's currency, else the store's. */
export function useOrderMoney() {
  const f = useStoreFormatters()
  return (v: unknown, currency?: string | null) => f.money(Number(v ?? 0), { currency: currency || undefined })
}
