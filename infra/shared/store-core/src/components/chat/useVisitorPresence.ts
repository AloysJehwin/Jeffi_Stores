'use client'

import { useEffect } from 'react'
import { HEARTBEAT_MS } from '@/lib/support/types'

/** Beats while the support page is on screen with no open chat to beat for it. */
export function useVisitorPresence(on: boolean, portal: 'business' | null = null) {
  useEffect(() => {
    if (!on) return
    const send = (leaving: boolean) =>
      fetch('/api/support/presence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(portal ? { 'X-Auth-Portal': portal } : {}) },
        credentials: 'include',
        keepalive: true,
        body: JSON.stringify(leaving ? { leaving } : {}),
      })?.catch?.(() => {})
    const shown = () => document.visibilityState !== 'hidden'
    const beat = () => shown() && send(false)
    const bye = () => send(true)
    const onVisibility = () => (shown() ? beat() : bye())
    beat()
    const t = setInterval(beat, HEARTBEAT_MS)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', bye)
    // No goodbye on cleanup: it would race the opening chat's first beat.
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', bye)
    }
  }, [on, portal])
}
