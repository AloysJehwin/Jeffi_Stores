'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, useTransition, type MouseEvent, type ReactNode } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'

// A list change (filter, search, sort, tab, page) shows at once. The control navigates inside a
// transition and the list region dims under a thin bar until the new rows commit. The control and the
// list are often siblings (a server page renders both), so the busy count is a small module store.

let held = 0
const subs = new Set<() => void>()
const subscribe = (f: () => void) => {
  subs.add(f)
  return () => void subs.delete(f)
}
const emit = () => subs.forEach(f => f())

/** Marks the page's lists busy while `on` (a transition, a fetch in flight). */
export function useHoldListBusy(on: boolean) {
  useEffect(() => {
    if (!on) return
    held++
    emit()
    return () => {
      held--
      emit()
    }
  }, [on])
}

/** True while a list navigation on the page is in flight. */
export function useListBusy(): boolean {
  return useSyncExternalStore(subscribe, () => held > 0, () => false)
}

type NavOpts = { scroll?: boolean }

export interface ListNav {
  push: (href: string, opts?: NavOpts) => void
  replace: (href: string, opts?: NavOpts) => void
  pending: boolean
}

/** router.push / replace in a transition: lists stay busy until the new page commits. The router drops a
 *  superseded navigation, so a fast second change always wins. */
export function useListNav(): ListNav {
  const router = useRouter()
  const [pending, start] = useTransition()
  useHoldListBusy(pending)
  // No options passes none, as a plain router call would.
  const push = useCallback((href: string, opts?: NavOpts) => start(() => (opts ? router.push(href, opts) : router.push(href))), [router])
  const replace = useCallback((href: string, opts?: NavOpts) => start(() => (opts ? router.replace(href, opts) : router.replace(href))), [router])
  return useMemo(() => ({ push, replace, pending }), [push, replace, pending])
}

const plainClick = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.defaultPrevented

/** A <Link> that changes the list (tab links): busy from the click until the URL changes, 8 s at most. */
export function useListLinkBusy(): (e: MouseEvent) => void {
  return useListLinkPending().onClick
}

/** useListLinkBusy plus whether that click is still loading. */
export function useListLinkPending(): { onClick: (e: MouseEvent) => void; pending: boolean } {
  const pathname = usePathname()
  const sp = useSearchParams()
  const here = `${pathname ?? ''}?${sp?.toString() ?? ''}`
  const [from, setFrom] = useState<string | null>(null)
  if (from !== null && from !== here) setFrom(null)
  useHoldListBusy(from !== null)
  useEffect(() => {
    if (from === null) return
    const t = setTimeout(() => setFrom(null), 8000)
    return () => clearTimeout(t)
  }, [from])
  const onClick = useCallback(
    (e: MouseEvent) => {
      if (plainClick(e)) setFrom(here)
    },
    [here]
  )
  return { onClick, pending: from !== null }
}

// One region speaks for a page navigation, so a page with several lists says "Loading" once.
const regions: object[] = []
function useFirstRegion(): boolean {
  const [me] = useState(() => ({}))
  useEffect(() => {
    regions.push(me)
    emit()
    return () => {
      regions.splice(regions.indexOf(me), 1)
      emit()
    }
  }, [me])
  return useSyncExternalStore(subscribe, () => regions[0] === me, () => false)
}

// An outer region already busy (a tab panel switching) speaks for the lists inside it.
const OuterBusy = createContext(false)

/**
 * The list region. While busy (a list navigation on the page, or `busy` for the list's own fetch) it is
 * aria-busy, dimmed under a thin bar after a short delay (fast answers never flash), and "Loading" is
 * announced politely. The filters and header sit outside it and stay usable. `dim={false}` when the
 * children are already a skeleton; `nav={false}` for a list the page's URL doesn't drive (or a tab panel
 * that dims on its own tab switch, `busy={pending}`). `innerClassName` styles the wrapper around the children
 * (a flex column that must keep its height). The children keep the parent's space-y gap (styles/globals.css).
 */
export function ListBusy({ busy = false, dim = true, nav = true, className = '', innerClassName = '', children }: { busy?: boolean; dim?: boolean; nav?: boolean; className?: string; innerClassName?: string; children: ReactNode }) {
  const navBusy = useListBusy()
  const outer = useContext(OuterBusy)
  const first = useFirstRegion()
  const on = busy || (nav && navBusy && !outer)
  const t = useTranslations('common')
  return (
    <div data-list-busy className={`relative min-w-0 ${className}`}>
      <div data-list-busy-inner aria-busy={on || undefined} className={`transition-opacity duration-150 motion-reduce:transition-none ${innerClassName} ${on && dim ? 'opacity-60 delay-150' : ''}`}>
        <OuterBusy.Provider value={on || outer}>{children}</OuterBusy.Provider>
      </div>
      {on && (
        <div aria-hidden data-list-busy-bar className="pointer-events-none absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden rounded-full opacity-0 animate-[fade-in_200ms_ease-out_150ms_forwards]">
          <div className="h-full w-full animate-shimmer bg-gradient-to-r from-transparent via-accent-500 to-transparent [animation-duration:1.2s] motion-reduce:animate-none motion-reduce:bg-none motion-reduce:bg-accent-500" />
        </div>
      )}
      <span aria-live="polite" aria-atomic="true" className="sr-only">
        {busy || (on && first) ? t('status.loading') : ''}
      </span>
    </div>
  )
}
