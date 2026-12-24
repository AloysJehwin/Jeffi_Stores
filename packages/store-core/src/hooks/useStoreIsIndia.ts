'use client'

import { useStoreConfig } from '@/contexts/StoreConfigContext'

/** False only for a store known to be outside India. */
export function useStoreIsIndia(): boolean {
  return useStoreConfig().region?.isIndia !== false
}
