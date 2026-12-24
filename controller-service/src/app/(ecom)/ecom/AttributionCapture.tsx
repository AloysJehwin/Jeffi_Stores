'use client'

import { useEffect } from 'react'
import { CONSENT_CHANGE_EVENT, consentAllows } from '@/lib/client/consent'
import { browserZone, isConsentZone } from '@controller/lib/ecom/visitor-zone'

// Posts the Google click ids, UTM tags and referral ref of a landing to /api/ecom/attribution, which keeps them in a first-party
// cookie for signup. Renders nothing; a URL without them does nothing. A visitor in a consent zone: only once advertising is
// allowed, at once or later in the same page life (until then the tags wait in memory).

const KEYS = ['gclid', 'gbraid', 'wbraid', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'ref']

export default function AttributionCapture() {
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const params: Record<string, string> = {}
    for (const k of KEYS) {
      const v = q.get(k)
      if (v) params[k] = v
    }
    if (!Object.keys(params).length) return
    const landingPath = window.location.pathname
    const post = () => {
      fetch('/api/ecom/attribution', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ params, landingPath }),
        keepalive: true,
      }).catch(() => {})
    }
    // The zone is read here: the server and the first render have none.
    if (!isConsentZone(browserZone()) || consentAllows('ads')) return post()
    const onChoice = () => {
      if (!consentAllows('ads')) return
      window.removeEventListener(CONSENT_CHANGE_EVENT, onChoice)
      post()
    }
    window.addEventListener(CONSENT_CHANGE_EVENT, onChoice)
    return () => window.removeEventListener(CONSENT_CHANGE_EVENT, onChoice)
  }, [])
  return null
}
