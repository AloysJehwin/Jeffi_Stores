import { useEffect, useRef } from 'react'

// Live refresh, page side. LiveRefresh (components/admin) fires LIVE_EVENT when a change concerns the page on
// screen; server-drawn parts redraw through router.refresh, and whatever a client component loaded reloads
// quietly through useLiveRefresh: no skeleton, rows and scroll stay.

export const LIVE_EVENT = 'live:refresh'
export const LIVE_RELEASED = 'live:released'

let holds = 0

/** Live refreshes queued while held (a drag, an inline edit) run once nothing holds them. */
export function liveHeld(): boolean {
  return holds > 0
}

/** Holds live refresh while `on`. */
export function useLiveHold(on: boolean) {
  useEffect(() => {
    if (!on) return
    holds++
    return () => {
      holds--
      if (holds === 0) window.dispatchEvent(new Event(LIVE_RELEASED))
    }
  }, [on])
}

/** Runs `onChange` (with the changed tables) when live refresh fires on this page. Reload quietly in it. */
export function useLiveRefresh(onChange: (tables: string[]) => void, enabled = true) {
  const ref = useRef(onChange)
  ref.current = onChange
  useEffect(() => {
    if (!enabled) return
    const fn = (e: Event) => ref.current((e as CustomEvent<{ tables?: string[] }>).detail?.tables ?? [])
    window.addEventListener(LIVE_EVENT, fn)
    return () => window.removeEventListener(LIVE_EVENT, fn)
  }, [enabled])
}
