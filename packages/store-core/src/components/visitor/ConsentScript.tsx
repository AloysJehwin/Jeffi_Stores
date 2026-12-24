'use client'

import { useEffect } from 'react'
import { CONSENT_CHANGE_EVENT, consentAllows } from '@/lib/client/consent'

/** What a script may load on: measure = analytics or ads allowed; ads = ads allowed. */
export type ConsentPurpose = 'measure' | 'ads'

const allowed = (purpose: ConsentPurpose) => consentAllows('ads') || (purpose === 'measure' && consentAllows('analytics'))

// A European shop's Google script (RootLayout): added once the visitor allows its purpose, on load or right after the
// choice, never before. A server-drawn next/script would already put a preload link to Google in the HTML.
export default function ConsentScript({
  id,
  src,
  purpose,
  crossOrigin = false,
}: {
  id: string
  src: string
  purpose: ConsentPurpose
  crossOrigin?: boolean
}) {
  useEffect(() => {
    const load = () => {
      if (!allowed(purpose) || document.getElementById(id)) return
      const s = document.createElement('script')
      s.id = id
      s.src = src
      s.async = true
      if (crossOrigin) s.crossOrigin = 'anonymous'
      document.body.appendChild(s)
    }
    load()
    window.addEventListener(CONSENT_CHANGE_EVENT, load)
    return () => window.removeEventListener(CONSENT_CHANGE_EVENT, load)
  }, [id, src, purpose, crossOrigin])
  return null
}
