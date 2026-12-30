'use client'

import { useEffect, useRef, useSyncExternalStore } from 'react'

// One Share button per page, the header's: a list toolbar hands it the list's link (filters, tab) instead of
// showing a second one.

const HIDDEN = new Set(['new', 'add', 'edit', 'create', 'drafts', 'setup', 'scan', 'authorize', 'site-builder', 'login', 'plan-locked'])

/** Whether PageHeader's automatic Share shows on this path: list and view pages, not forms or payment pages. */
export const autoSharePath = (path: string) => !path.startsWith('/pay/') && !path.startsWith('/admin/pay/') && !path.split('/').some(s => HIDDEN.has(s))

let headers = 0
const links: (() => string)[] = []
const subs = new Set<() => void>()
const emit = () => subs.forEach(f => f())
const sub = (f: () => void) => {
  subs.add(f)
  return () => void subs.delete(f)
}

/** Marks a page-level Share button as mounted. */
export function useHeaderShare(on = true) {
  useEffect(() => {
    if (!on) return
    headers++
    emit()
    return () => {
      headers--
      emit()
    }
  }, [on])
}

/** Whether the page has a header Share button; `guess` stands in on the server and while hydrating. */
export function useHasHeaderShare(guess: boolean): boolean {
  return useSyncExternalStore(sub, () => headers > 0, () => guess)
}

/** While mounted (and `on`), the header Share button shares `build()` rather than the address bar. */
export function useShareLink(build: () => string, on: boolean) {
  const ref = useRef(build)
  useEffect(() => {
    ref.current = build
  })
  useEffect(() => {
    if (!on) return
    const f = () => ref.current()
    links.push(f)
    return () => {
      const i = links.indexOf(f)
      if (i >= 0) links.splice(i, 1)
    }
  }, [on])
}

/** The link the latest mounted list registered, if any. */
export const sharedLink = (): string | null => links[links.length - 1]?.() ?? null
