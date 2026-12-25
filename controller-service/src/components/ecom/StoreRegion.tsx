'use client'

// The selected store's clock and money, for the owner console. The dashboard layout provides them from the store's
// control-plane row; outside a provider, and for a store that names none, they are India's. Jeffi's own charges
// stay in rupees on Indian time whatever these say.
import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { INDIA_REGION } from '@jeffi/i18n'

const Region = createContext({ zone: INDIA_REGION.timeZone, currency: INDIA_REGION.currency })

export function StoreRegionProvider({ zone, currency, children }: { zone?: string | null; currency?: string | null; children: ReactNode }) {
  const value = useMemo(
    () => ({ zone: zone?.trim() || INDIA_REGION.timeZone, currency: currency?.trim().toUpperCase() || INDIA_REGION.currency }),
    [zone, currency],
  )
  return <Region.Provider value={value}>{children}</Region.Provider>
}

/** The store's IANA zone, for formatDate's zone argument or Intl's timeZone. */
export const useStoreZone = () => useContext(Region).zone

/** The store's ISO 4217 currency, for its own amounts: its orders and the documents it issues. */
export const useStoreCurrency = () => useContext(Region).currency
