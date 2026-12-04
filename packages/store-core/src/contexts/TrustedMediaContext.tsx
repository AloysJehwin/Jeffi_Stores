'use client'

import { createContext, useCallback, useContext, type ReactNode } from 'react'
import { trustedMediaUrl } from '@/lib/shared/trusted-media'

// The store's own media hosts, given by the server. Without them only the platform's hosts load.
const TrustedMediaContext = createContext<readonly string[]>([])

export function TrustedMediaProvider({ hosts, children }: { hosts: readonly string[]; children: ReactNode }) {
  return <TrustedMediaContext.Provider value={hosts}>{children}</TrustedMediaContext.Provider>
}

/** Gives a URL back as it may be loaded, or null. */
export function useTrustedMedia() {
  const hosts = useContext(TrustedMediaContext)
  return useCallback((url: unknown) => trustedMediaUrl(url, hosts), [hosts])
}
