'use client'

import { createContext, useContext, useMemo, type ReactNode } from 'react'

interface ShareConfig {
  teamBase: string | null
}

const Ctx = createContext<ShareConfig | null>(null)

/** Turns on the Share menu below it; teamBase is the Team hub API root, or null when Team hub can't take shares. */
export function ShareProvider({ teamBase, children }: { teamBase: string | null; children: ReactNode }) {
  const value = useMemo(() => ({ teamBase }), [teamBase])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useShareConfig(): ShareConfig | null {
  return useContext(Ctx)
}
