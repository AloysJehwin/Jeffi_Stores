'use client'

import { useEffect, useRef } from 'react'
import { useBarePathname } from '@/components/i18n/LocaleRouting'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { CONSENT_CHANGE_EVENT, consentAllows, type ConsentChoice } from '@/lib/client/consent'
import { isEuropeanStore } from '@/lib/legals/europe'
import { captureAttribution, clearAttributionCookie, parseLandingParams } from '@/lib/shared/attribution'

const SID = 'jeffi_sid'
// A store in Europe without analytics consent: one visit id while the page lives, in memory only.
let memorySid: string | null = null
// Its first URL, for the attribution cookie when ads are allowed later in the same page life.
let landing: { search: string; path: string } | null = null

function classifyPage(path: string): string {
  if (path === '/') return 'home'
  if (path === '/categories') return 'categories'
  if (path.startsWith('/categories/')) return 'category'
  if (path.startsWith('/products/')) return 'product'
  if (path === '/cart' || path.startsWith('/cart')) return 'cart'
  if (path.startsWith('/checkout')) return 'checkout'
  if (path.startsWith('/account/orders/') && !path.endsWith('/orders')) return 'order_placed'
  if (path === '/search' || path.startsWith('/search')) return 'search'
  return 'other'
}

function getOrCreateSessionId(): string {
  try {
    const key = SID
    let sid = sessionStorage.getItem(key)
    if (!sid) {
      sid = memorySid ?? crypto.randomUUID()
      sessionStorage.setItem(key, sid)
    }
    return sid
  } catch {
    return crypto.randomUUID()
  }
}

// A store in Europe: the attribution cookie only with ads consent; without it the landing URL's tags go with that
// one page view and nothing is kept.
function consentedAttribution() {
  landing ??= { search: window.location.search, path: window.location.pathname }
  return consentAllows('ads') ? captureAttribution() : parseLandingParams(window.location.search, window.location.pathname)
}

export default function PageTracker() {
  // Without the language prefix: pages classify, and are counted, the same in every language.
  const pathname = useBarePathname()
  const lastTracked = useRef<string>('')
  // A store in Europe keeps nothing on the device for this until the visitor allows it (lib/legals/europe.ts).
  const consentFirst = isEuropeanStore(useStoreConfig().region?.country)

  useEffect(() => {
    if (!consentFirst) return
    const onChange = (e: Event) => {
      const c = (e as CustomEvent<ConsentChoice>).detail
      if (c.ads && landing) captureAttribution(Date.now(), landing)
      if (!c.ads) clearAttributionCookie()
      if (!c.analytics) {
        try {
          memorySid ??= sessionStorage.getItem(SID)
          sessionStorage.removeItem(SID)
        } catch {}
      }
    }
    window.addEventListener(CONSENT_CHANGE_EVENT, onChange)
    return () => window.removeEventListener(CONSENT_CHANGE_EVENT, onChange)
  }, [consentFirst])

  useEffect(() => {
    if (pathname === lastTracked.current) return
    lastTracked.current = pathname

    // Capture on every route, not only tracked page types: an ad can land anywhere.
    const attr = consentFirst ? consentedAttribution() : captureAttribution()
    const page = classifyPage(pathname)
    if (page === 'other') return

    const sessionId = consentFirst && !consentAllows('analytics') ? (memorySid ??= crypto.randomUUID()) : getOrCreateSessionId()
    const referrer = typeof document !== 'undefined' ? document.referrer : ''

    navigator.sendBeacon(
      '/api/track',
      JSON.stringify({
        sessionId,
        page,
        path: pathname,
        referrer,
        attribution: attr
          ? {
              utm_source: attr.utm_source,
              utm_medium: attr.utm_medium,
              utm_campaign: attr.utm_campaign,
              gclid: attr.gclid,
              gbraid: attr.gbraid,
              wbraid: attr.wbraid,
            }
          : undefined,
      })
    )
  }, [pathname])

  return null
}
