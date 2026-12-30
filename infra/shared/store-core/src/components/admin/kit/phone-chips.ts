'use client'

import { useEffect, useLayoutEffect, useSyncExternalStore, type ReactNode } from 'react'

// On a phone a list's active filter chips stand in the line of its count and sort, so two rows of tools stay above the
// cards: the filter bar hands them over by the list's registry key, and the table of that key takes them. Without such
// a table the filter bar keeps showing them itself.

interface Entry {
  chips: ReactNode
  takers: number
}

// Before paint, so the chips don't show in both places for a moment.
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

const lists = new Map<string, Entry>()
const subs = new Set<() => void>()
const emit = () => subs.forEach(f => f())
const subscribe = (f: () => void) => {
  subs.add(f)
  return () => {
    subs.delete(f)
  }
}
const entry = (key: string) => {
  let e = lists.get(key)
  if (!e) lists.set(key, (e = { chips: null, takers: 0 }))
  return e
}

/** The filter bar: hands over its chips (null for none); true while a table of the same list shows them. */
export function usePhoneChips(key: string | undefined, chips: ReactNode): boolean {
  useIsoLayoutEffect(() => {
    if (!key) return
    entry(key).chips = chips
    emit()
    return () => {
      entry(key).chips = null
      emit()
    }
  }, [key, chips])
  return useSyncExternalStore(subscribe, () => !!key && (lists.get(key)?.takers ?? 0) > 0, () => false)
}

/** The table's phone list: takes its list's chips while it shows; null without them. */
export function useTakenChips(key: string | undefined, on: boolean): ReactNode {
  useIsoLayoutEffect(() => {
    if (!key || !on) return
    entry(key).takers++
    emit()
    return () => {
      entry(key).takers--
      emit()
    }
  }, [key, on])
  return useSyncExternalStore(subscribe, () => (key && on ? (lists.get(key)?.chips ?? null) : null), () => null)
}
