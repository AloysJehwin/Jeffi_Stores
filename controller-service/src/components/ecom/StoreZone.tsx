'use client'

// The selected store's time zone, for the owner console's dates. The dashboard layout provides it from the store's
// control-plane row; outside a provider, and for a store that names none, it is India's.
import { createContext, useContext, type ReactNode } from 'react'
import { INDIA_REGION } from '@jeffi/i18n'

const StoreZone = createContext<string>(INDIA_REGION.timeZone)

export function StoreZoneProvider({ zone, children }: { zone?: string | null; children: ReactNode }) {
  return <StoreZone.Provider value={zone?.trim() || INDIA_REGION.timeZone}>{children}</StoreZone.Provider>
}

/** The store's IANA zone, for formatDate's zone argument or Intl's timeZone. */
export const useStoreZone = () => useContext(StoreZone)
