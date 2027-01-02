'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import CookieConsentBanner, { CookieSettingsLink } from '@/components/visitor/CookieConsentBanner'
import { isAbroadZone, isConsentZone } from '@controller/lib/ecom/visitor-zone'

/** The zone the browser reports: null on the server and in the first render, so hydration matches India's page. */
export function useVisitorZone(): string | null {
  const [zone, setZone] = useState<string | null>(null)
  useEffect(() => {
    let tz = ''
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''
    } catch {}
    setZone(tz)
  }, [])
  return zone
}

/** True once mounted in a browser whose clock belongs to another country. */
export function useVisitorAbroad(): boolean {
  return isAbroadZone(useVisitorZone())
}

/** India's words, and others once the browser turns out to be elsewhere. */
export function ByVisitor({ india, abroad }: { india: ReactNode; abroad: ReactNode }) {
  return <>{useVisitorAbroad() ? abroad : india}</>
}

/** Marks <html> for visitors outside India so ecom.css hides India-only menu entries; the links stay in the page. */
export function VisitorMark() {
  const abroad = useVisitorAbroad()
  useEffect(() => {
    if (!abroad) return
    const root = document.documentElement
    root.dataset.ecomVisitor = 'abroad'
    return () => {
      delete root.dataset.ecomVisitor
    }
  }, [abroad])
  return null
}

/** The "India" badge on a tool built for Indian rules, for visitors elsewhere. */
export function IndiaBadge({ className = '' }: { className?: string }) {
  const t = useTranslations('controller.ecom')
  const abroad = useVisitorAbroad()
  if (!abroad) return null
  return (
    <span title={t('tools.indiaBadgeHint')} className={`inline-flex items-center rounded-full org-amber-soft px-2.5 py-0.5 text-xs font-bold text-foreground ${className}`}>
      {t('tools.indiaBadge')}
    </span>
  )
}

/** The cookie banner for visitors in the EEA, the UK, Switzerland and Brazil, where the head script denies storage until
 *  they choose. /legal is another app on this host, hence the plain link. */
export function EcomConsent() {
  const zone = useVisitorZone()
  return isConsentZone(zone) ? <CookieConsentBanner plainPrivacyLink /> : null
}

/** The footer's "Cookie settings" entry, for the same visitors. */
export function EcomCookieSettings({ className }: { className?: string }) {
  const zone = useVisitorZone()
  if (!isConsentZone(zone)) return null
  return (
    <li className="min-w-0 break-words">
      <CookieSettingsLink className={className} />
    </li>
  )
}
