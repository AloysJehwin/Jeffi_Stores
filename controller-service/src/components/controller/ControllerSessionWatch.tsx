'use client'

import { useEffect } from 'react'

// Sends the tab to the sign-in page once its controller session has ended (expired, idle, signed out elsewhere,
// suspended or removed). Polls quietly: the check never counts as activity.
export default function ControllerSessionWatch({ intervalMs = 120_000 }: { intervalMs?: number }) {
  useEffect(() => {
    let stopped = false
    const check = async () => {
      try {
        const res = await fetch('/api/controller/auth/session', { cache: 'no-store', credentials: 'include' })
        if (!stopped && res.status === 401) window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`)
      } catch {
        /* offline: try again next tick */
      }
    }
    const t = window.setInterval(check, intervalMs)
    const onFocus = () => void check()
    window.addEventListener('focus', onFocus)
    return () => {
      stopped = true
      window.clearInterval(t)
      window.removeEventListener('focus', onFocus)
    }
  }, [intervalMs])
  return null
}
