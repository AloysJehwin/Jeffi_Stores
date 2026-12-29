// Faults in the browser go to our own log under the reference the person is shown: the server's digest when the server
// failed (its own log line carries the same digest), else one made here. One line per fault, a few per page at most.

export const FAULT_ENDPOINT = '/api/client-errors'
const MAX_PER_PAGE = 5

export type FaultKind = 'boundary' | 'global' | 'window' | 'rejection' | 'release'

const refs = new WeakMap<object, string>()
const seen = new Set<string>()
let sent = 0

function makeRef(): string {
  const bytes = new Uint8Array(6)
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes)
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
  return `C-${Array.from(bytes, b => (b % 36).toString(36)).join('').toUpperCase()}`
}

/** The reference a fault is known by: the server's digest, else one made for it once. */
export function faultRef(err: unknown): string {
  const digest = (err as { digest?: unknown } | null)?.digest
  if (typeof digest === 'string' && digest) return digest
  if (err && typeof err === 'object') {
    let ref = refs.get(err)
    if (!ref) refs.set(err, (ref = makeRef()))
    return ref
  }
  return makeRef()
}

const text = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v ? v.slice(0, max) : undefined)

/** What a report carries: no query string, no page content. */
export function faultPayload(err: unknown, kind: FaultKind, ref: string): Record<string, string | undefined> {
  const e = (err && typeof err === 'object' ? err : {}) as { name?: unknown; message?: unknown; stack?: unknown; digest?: unknown }
  return {
    ref,
    kind,
    digest: text(e.digest, 64),
    name: text(e.name, 80),
    message: text(typeof err === 'string' ? err : e.message, 500),
    stack: text(e.stack, 3000),
    path: typeof window === 'undefined' ? undefined : window.location.pathname.slice(0, 300),
    app: process.env.JEFFI_APP || undefined,
    release: process.env.NEXT_PUBLIC_GIT_SHA || undefined,
  }
}

/** Sends the fault to our log once; returns its reference. */
export function reportFault(err: unknown, kind: FaultKind, ref = faultRef(err)): string {
  if (typeof window === 'undefined') return ref
  const key = `${kind}:${ref}`
  if (seen.has(key) || sent >= MAX_PER_PAGE) return ref
  seen.add(key)
  sent++
  const body = JSON.stringify(faultPayload(err, kind, ref))
  try {
    const queued = typeof navigator.sendBeacon === 'function' && navigator.sendBeacon(FAULT_ENDPOINT, new Blob([body], { type: 'application/json' }))
    if (!queued) void fetch(FAULT_ENDPOINT, { method: 'POST', body, keepalive: true, headers: { 'content-type': 'application/json' } }).catch(() => {})
  } catch {
    /* reporting never adds a fault of its own */
  }
  return ref
}
