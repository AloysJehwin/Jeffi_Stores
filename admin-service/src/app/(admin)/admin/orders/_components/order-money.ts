'use client'

import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { inr } from './status-maps'

/** An order amount: India keeps its "Rs." figure, abroad the order's currency (else the store's). */
export function useOrderMoney() {
  const f = useStoreFormatters()
  const india = useStoreIsIndia()
  return (v: unknown, currency?: string | null) => (india ? inr(v) : f.money(Number(v ?? 0), { currency: currency || undefined }))
}
