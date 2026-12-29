'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { NAVIGATION_START } from '@/lib/shared/navigation-start'

const GIVE_UP_MS = 15000

function otherPage(href: unknown): boolean {
  if (typeof href !== 'string') return false
  try {
    return new URL(href, window.location.href).pathname !== window.location.pathname
  } catch {
    return false
  }
}

/**
 * A thin bar along the top while a link loads another page. Catalog and content pages have no loading.tsx, so their
 * first HTML carries the content for crawlers; this is the click's only feedback until the page arrives.
 */
export default function NavigationProgress() {
  const pathname = usePathname()
  const [busy, setBusy] = useState(false)

  useEffect(() => setBusy(false), [pathname])
  useEffect(() => {
    const start = (e: Event) => {
      if (otherPage((e as CustomEvent).detail)) setBusy(true)
    }
    window.addEventListener(NAVIGATION_START, start)
    return () => window.removeEventListener(NAVIGATION_START, start)
  }, [])
  useEffect(() => {
    if (!busy) return
    const timer = window.setTimeout(() => setBusy(false), GIVE_UP_MS)
    return () => window.clearTimeout(timer)
  }, [busy])

  if (!busy) return null
  return (
    <div aria-hidden="true" data-navigation-progress className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5 overflow-hidden">
      <div className="nav-progress h-full w-1/3 bg-accent-500" />
    </div>
  )
}
