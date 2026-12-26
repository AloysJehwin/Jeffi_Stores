// The ecom visit tracker's beacons (app/(ecom)/ecom/EcomVisitTracker.tsx): a per-tab session id in sessionStorage, no
// cookies, sent to /api/ecom/track. Sign-up steps beacon for this tab's visit only. A visitor in a consent zone without
// analytics consent: the id lives in memory for the page's life.

const ENDPOINT = '/api/ecom/track'
const SID = 'jeffi_ecom_sid'
let memoryId: string | null = null

export type EcomFunnelStep = 'signup' | 'apply' | 'checkout' | 'purchase'

export function sendEcomBeacon(body: Record<string, unknown>) {
  const json = JSON.stringify(body)
  try {
    if (navigator.sendBeacon?.(ENDPOINT, json)) return
  } catch {}
  fetch(ENDPOINT, { method: 'POST', body: json, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(() => {})
}

/** This tab's visit id; persist false keeps it in memory only. */
export function ecomSessionId(persist = true): string {
  const make = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`)
  if (!persist) return (memoryId ??= make())
  try {
    let s = sessionStorage.getItem(SID)
    if (!s) {
      s = memoryId ?? make()
      sessionStorage.setItem(SID, s)
    }
    return s
  } catch {
    return make()
  }
}

function storedId(): string | null {
  try {
    return sessionStorage.getItem(SID)
  } catch {
    return null
  }
}

/** Analytics consent taken back: the visit id leaves the tab's storage and stays in memory for this page. */
export function forgetEcomVisit(): void {
  memoryId ??= storedId()
  try {
    sessionStorage.removeItem(SID)
  } catch {}
}

/** Beacons a sign-up step for this tab's visit; nothing when the tab has no visit (not tracked, or the console). */
export function sendEcomFunnel(step: EcomFunnelStep): void {
  if (typeof window === 'undefined') return
  try {
    const s = storedId() ?? memoryId
    if (s) sendEcomBeacon({ s, t: step, p: location.pathname })
  } catch {}
}
