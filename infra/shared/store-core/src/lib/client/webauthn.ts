'use client'

import { browserSupportsWebAuthn, startAuthentication, startRegistration } from '@simplewebauthn/browser'

// Browser half of admin passkeys. The server routes return {challengeId, options}; these run the browser prompt and
// hand back what to POST with the challengeId. A cancelled or timed-out prompt throws PasskeyCancelled.

export class PasskeyCancelled extends Error {
  constructor() {
    super('The passkey prompt was closed.')
  }
}

export const passkeysSupported = (): boolean => typeof window !== 'undefined' && browserSupportsWebAuthn()

function rethrow(err: unknown): never {
  const name = (err as { name?: string })?.name
  if (name === 'NotAllowedError' || name === 'AbortError') throw new PasskeyCancelled()
  if (name === 'InvalidStateError') throw new Error('This passkey is already registered on this account.')
  throw err instanceof Error ? err : new Error('The passkey prompt failed.')
}

export async function getPasskeyAssertion(options: unknown) {
  try {
    return await startAuthentication({ optionsJSON: options as Parameters<typeof startAuthentication>[0]['optionsJSON'] })
  } catch (err) {
    rethrow(err)
  }
}

export async function createPasskey(options: unknown) {
  try {
    return await startRegistration({ optionsJSON: options as Parameters<typeof startRegistration>[0]['optionsJSON'] })
  } catch (err) {
    rethrow(err)
  }
}

/** "Chrome on macOS": a starting name the admin can change. */
export function defaultPasskeyName(ua: string = typeof navigator !== 'undefined' ? navigator.userAgent : ''): string {
  const s = ua.toLowerCase()
  const browser = s.includes('edg/') ? 'Edge' : s.includes('firefox') ? 'Firefox' : s.includes('chrome') ? 'Chrome' : s.includes('safari') ? 'Safari' : 'Browser'
  const os = /iphone|ipad/.test(s) ? 'iOS' : s.includes('android') ? 'Android' : s.includes('mac os') ? 'macOS' : s.includes('windows') ? 'Windows' : s.includes('linux') ? 'Linux' : ''
  return os ? `${browser} on ${os}` : browser
}

/** POST JSON and return the parsed body; a non-2xx status throws with the server's error (and keeps the body). */
export async function postJson<T = any>(url: string, body: unknown, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify(body ?? {}), ...init })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(data?.error || 'Request failed'), { status: res.status, data })
  return data as T
}
