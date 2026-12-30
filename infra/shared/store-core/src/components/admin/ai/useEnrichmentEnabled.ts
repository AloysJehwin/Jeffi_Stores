'use client'

import { useEffect, useState } from 'react'

// One status request per endpoint per page load, shared by every enrich button on the page.

const cache = new Map<string, Promise<boolean>>()
const listeners = new Set<() => void>()

const keyOf = (endpoint: string) => endpoint.split('?')[0]

function load(endpoint: string): Promise<boolean> {
  const key = keyOf(endpoint)
  let p = cache.get(key)
  if (!p) {
    p = fetch(endpoint, { credentials: 'include', headers: { 'x-requested-with': 'fetch' } })
      .then(r => (r.ok ? r.json() : null))
      .then(d => d?.enabled === true)
      .catch(() => false)
    cache.set(key, p)
  }
  return p
}

/** Forget what the page learned and make every mounted button ask again. */
export function invalidateEnrichmentStatus() {
  cache.clear()
  listeners.forEach(fn => fn())
}

/** Whether AI enrichment is on for this store: null while loading, false on any failure. */
export function useEnrichmentEnabled(endpoint: string): boolean | null {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const fn = () => setTick(n => n + 1)
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  }, [])
  useEffect(() => {
    let live = true
    load(endpoint).then(v => live && setEnabled(v))
    return () => {
      live = false
    }
  }, [endpoint, tick])
  return enabled
}
