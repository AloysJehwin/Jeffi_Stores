import { useMemo } from 'react'
import { when as kitWhen } from '@/components/admin/kit'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreKpiFormats } from './kpi-format'

/** Amounts, counts and times on admin screens: India's helpers as they were; abroad the store's currency, digit
 *  grouping and time zone. */
export function useStoreFormats() {
  const india = useStoreIsIndia()
  const { money, count } = useStoreKpiFormats()
  const timeZone = useStoreConfig().region?.timeZone
  return useMemo(() => ({ india, money, count, when: (v: string | null | undefined) => kitWhen(v, timeZone || undefined) }), [india, money, count, timeZone])
}

export type StoreFormats = ReturnType<typeof useStoreFormats>
