// The ecom visit tracker's beacons (app/(ecom)/ecom/EcomVisitTracker.tsx): a per-tab session id in sessionStorage, no
// cookies, sent to /api/ecom/track. Sign-up steps beacon for this tab's visit only.

const ENDPOINT = '/api/ecom/track'
const SID = 'jeffi_ecom_sid'

export type EcomFunnelStep = 'signup' | 'apply' | 'checkout' | 'purchase'

export function sendEcomBeacon(body: Record<string, unknown>) {
  const json = JSON.stringify(body)
  try {
    if (navigator.sendBeacon?.(ENDPOINT, json)) return
  } catch {}
  fetch(ENDPOINT, { method: 'POST', body: json, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(() => {})
}

export function ecomSessionId(): string {
  const make = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`)
  try {
    let s = sessionStorage.getItem(SID)
    if (!s) {
      s = make()
      sessionStorage.setItem(SID, s)
    }
    return s
  } catch {
    return make()
  }
}

/** Beacons a sign-up step for this tab's visit; nothing when the tab has no visit (not tracked, or the console). */
export function sendEcomFunnel(step: EcomFunnelStep): void {
  if (typeof window === 'undefined') return
  try {
    const s = sessionStorage.getItem(SID)
    if (s) sendEcomBeacon({ s, t: step, p: location.pathname })
  } catch {}
}
