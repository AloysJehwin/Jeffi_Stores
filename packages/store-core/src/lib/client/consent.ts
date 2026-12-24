import { CONSENT_COOKIE } from '@/lib/analytics/google-tag'

// Storefront cookie consent: stored as `v1.<analytics>.<ads>` (1/0) in a first-party cookie and
// mirrored to Google Consent Mode v2. The inline bootstrap in layout.tsx reads the same cookie.

export interface ConsentChoice {
  analytics: boolean
  ads: boolean
}

export const CONSENT_MAX_AGE_DAYS = 180
export const OPEN_COOKIE_SETTINGS_EVENT = 'jeffi:open-cookie-settings'
/** Fired on window by saveConsent when the choice differs from the stored one (the first choice too); detail: the new choice. */
export const CONSENT_CHANGE_EVENT = 'jeffi:consent-change'

export function serializeConsent(c: ConsentChoice): string {
  return `v1.${c.analytics ? 1 : 0}.${c.ads ? 1 : 0}`
}

export function parseConsent(raw: string | null | undefined): ConsentChoice | null {
  if (!raw) return null
  const p = decodeURIComponent(raw).split('.')
  if (p.length !== 3 || p[0] !== 'v1') return null
  if (!['0', '1'].includes(p[1]) || !['0', '1'].includes(p[2])) return null
  return { analytics: p[1] === '1', ads: p[2] === '1' }
}

export function toGtagConsent(c: ConsentChoice) {
  const ads = c.ads ? 'granted' : 'denied'
  return {
    analytics_storage: c.analytics ? 'granted' : 'denied',
    ad_storage: ads,
    ad_user_data: ads,
    ad_personalization: ads,
  } as const
}

export function readConsent(): ConsentChoice | null {
  if (typeof document === 'undefined') return null
  const m = document.cookie.match(new RegExp(`(?:^|; )${CONSENT_COOKIE}=([^;]*)`))
  return parseConsent(m?.[1])
}

// A malformed cookie reads as no choice.
function storedConsent(): ConsentChoice | null {
  try {
    return readConsent()
  } catch {
    return null
  }
}

/** Whether the visitor allows this purpose now; false until a choice is made. */
export function consentAllows(purpose: keyof ConsentChoice): boolean {
  return storedConsent()?.[purpose] === true
}

/** The choice in a raw Cookie header (server side); null when none was made. */
export function consentFromCookieHeader(header: string | null | undefined): ConsentChoice | null {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i < 0 || part.slice(0, i).trim() !== CONSENT_COOKIE) continue
    try {
      return parseConsent(part.slice(i + 1).trim())
    } catch {
      return null
    }
  }
  return null
}

type Gtag = (...args: unknown[]) => void

export function saveConsent(c: ConsentChoice): void {
  if (typeof document === 'undefined') return
  const before = storedConsent()
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${CONSENT_COOKIE}=${serializeConsent(c)}; Path=/; Max-Age=${CONSENT_MAX_AGE_DAYS * 86400}; SameSite=Lax${secure}`
  const gtag = (window as unknown as { gtag?: Gtag }).gtag
  if (typeof gtag === 'function') gtag('consent', 'update', toGtagConsent(c))
  if (before?.analytics !== c.analytics || before?.ads !== c.ads) {
    window.dispatchEvent(new CustomEvent<ConsentChoice>(CONSENT_CHANGE_EVENT, { detail: c }))
  }
}

export function openCookieSettings(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(OPEN_COOKIE_SETTINGS_EVENT))
}
