'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { CONSENT_CHANGE_EVENT, consentAllows } from '@/lib/client/consent'
import { ecomSessionId, forgetEcomVisit, sendEcomBeacon } from '@controller/lib/client/ecom-visit'
import { browserZone, isConsentZone } from '@controller/lib/ecom/visitor-zone'

// Ecom's first-party visit tracker, as showcase-service's Tracker (beacons in lib/client/ecom-visit.ts). A page view on
// every route change; how far the visitor scrolled and how long the page was visible when it is hidden. The owner console
// (/dashboard and below) is not tracked. A visitor in a consent zone without analytics consent: the visit id and the visible
// time stay in memory, and the first page view leaves out what is read from the device. The zone is read in the effects:
// the server and the first render have none.

const ENGAGED = 'jeffi_ecom_en'
const OWNER_CONSOLE = /^\/dashboard(\/|$)/

// Once per path and page load: a dev re-run of the effect (Strict Mode) is not a second page view.
let lastViewed = ''

const keepsVisit = (consentZone: boolean) => !consentZone || consentAllows('analytics')

export default function EcomVisitTracker() {
  const pathname = usePathname() || '/'
  const bare = pathname.replace(/^\/ecom(?=\/|$)/, '') || '/'
  const tracked = !OWNER_CONSOLE.test(bare)
  const first = useRef(true)
  const scroll = useRef({ max: 0, engaged: 0, since: 0 })

  // The visit: scroll depth and visible time, pinged when the page is hidden.
  useEffect(() => {
    if (!tracked || navigator.webdriver) return
    const consentZone = isConsentZone(browserZone())
    const st = scroll.current
    if (keepsVisit(consentZone)) {
      try {
        st.engaged = Number(sessionStorage.getItem(ENGAGED)) || 0
      } catch {}
    }
    st.since = document.visibilityState === 'visible' ? Date.now() : 0
    const engagedNow = () => st.engaged + (st.since ? Date.now() - st.since : 0)
    const measure = () => {
      const doc = document.documentElement
      const h = Math.max(doc.scrollHeight, document.body?.scrollHeight ?? 0)
      const pct = h > 0 ? Math.round(((window.scrollY + window.innerHeight) / h) * 100) : 100
      if (pct > st.max) st.max = Math.min(100, pct)
    }
    const ping = () => {
      const keep = keepsVisit(consentZone)
      const s = ecomSessionId(keep)
      if (keep) {
        try {
          sessionStorage.setItem(ENGAGED, String(engagedNow()))
        } catch {}
      }
      sendEcomBeacon({ s, t: 'ping', p: location.pathname, sc: st.max, en: engagedNow() })
    }
    // Analytics taken back: the visit leaves the tab's storage and goes on in memory.
    const onChoice = () => {
      if (consentAllows('analytics')) return
      forgetEcomVisit()
      try {
        sessionStorage.removeItem(ENGAGED)
      } catch {}
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') st.since = Date.now()
      else {
        if (st.since) st.engaged += Date.now() - st.since
        st.since = 0
        ping()
      }
    }
    measure()
    window.addEventListener('scroll', measure, { passive: true })
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', ping)
    if (consentZone) window.addEventListener(CONSENT_CHANGE_EVENT, onChoice)
    return () => {
      window.removeEventListener('scroll', measure)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', ping)
      window.removeEventListener(CONSENT_CHANGE_EVENT, onChoice)
    }
  }, [tracked])

  // A page view on load and on each route change.
  useEffect(() => {
    if (!tracked || navigator.webdriver || lastViewed === bare) return
    lastViewed = bare
    scroll.current.max = 0
    const keep = keepsVisit(isConsentZone(browserZone()))
    const conn = (navigator as Navigator & { connection?: { effectiveType?: string } }).connection
    const body: Record<string, unknown> = { s: ecomSessionId(keep), t: 'pageview', p: bare, q: location.search }
    if (first.current) {
      first.current = false
      Object.assign(body, keep ? {
        r: document.referrer,
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
        lang: navigator.language,
        sw: screen.width,
        sh: screen.height,
        vw: window.innerWidth,
        net: conn?.effectiveType,
      } : { r: document.referrer })
    }
    sendEcomBeacon(body)
  }, [tracked, bare])

  return null
}
