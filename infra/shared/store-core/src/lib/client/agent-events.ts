import { useEffect, useRef } from 'react'
import { LIVE_EVENT } from './live-refresh'

// The admin agent announces a change the admin approved, so whatever page is on screen reloads. Live refresh
// (lib/client/live-refresh) reloads the same loaders: reload quietly in `onChange`.
const EVENT = 'admin-agent:changed'

export function announceAgentChange(kinds: string[]) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { kinds } }))
}

/** Runs `onChange` after an approved agent change or (unless `live` is false) a live refresh of the page. */
export function useAgentChanges(onChange: () => void, { live = true }: { live?: boolean } = {}) {
  const ref = useRef(onChange)
  ref.current = onChange
  useEffect(() => {
    const fn = () => ref.current()
    window.addEventListener(EVENT, fn)
    if (live) window.addEventListener(LIVE_EVENT, fn)
    return () => {
      window.removeEventListener(EVENT, fn)
      window.removeEventListener(LIVE_EVENT, fn)
    }
  }, [live])
}
