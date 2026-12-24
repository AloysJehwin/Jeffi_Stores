'use client'

import type { ReactNode } from 'react'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

/** `india`, or `abroad` for a store known to be outside India: lets server-rendered sections drop Indian wording. */
export default function ByRegion({ india, abroad = null }: { india: ReactNode; abroad?: ReactNode }) {
  return <>{useStoreConfig().region?.isIndia === false ? abroad : india}</>
}

/** Its children only for an Indian store, or one whose region is unknown. */
export function IndiaOnly({ children }: { children: ReactNode }) {
  return <ByRegion india={children} />
}
