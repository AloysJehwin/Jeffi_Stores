'use client'

import { createContext, useContext, useMemo, type ReactNode } from 'react'

interface ShareConfig {
  teamBase: string | null
  /** The store admin's task tracker: a Create task button sits beside Share. */
  tasks: boolean
}

const Ctx = createContext<ShareConfig | null>(null)

/** Turns on the Share menu below it; teamBase is the Team hub API root, or null when Team hub can't take shares. */
export function ShareProvider({ teamBase, tasks = false, children }: { teamBase: string | null; tasks?: boolean; children: ReactNode }) {
  const value = useMemo(() => ({ teamBase, tasks }), [teamBase, tasks])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useShareConfig(): ShareConfig | null {
  return useContext(Ctx)
}
