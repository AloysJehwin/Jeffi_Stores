import 'server-only'
import { timingSafeEqual } from 'crypto'
import { carrierByName } from '@/lib/shipping/manual-carriers'

// Ship24's tracking API (docs.ship24.com, API reference 1.0.0), on the store's own key: create a tracker for a parcel
// sent with the store's own carrier, check a key, check a webhook's secret and read the events it carries. Every call
// has a time limit; neither the key nor a response body reaches a log or an error, only Ship24's error code.

export const SHIP24_API = 'https://api.ship24.com'
const TIMEOUT_MS = 10_000

// Ship24's courier codes as its API reference names them; any other carrier is left to Ship24's own detection.
const COURIER_CODES: Record<string, string> = { usps: 'us-post', la_poste: 'fr-post' }

// Ship24's rule for a tracking number (tracker-create-request.trackingNumber).
const NUMBER_RE = /^[A-Za-z0-9\-_/.]{5,50}$/

export type Ship24Failure = 'unauthorized' | 'refused' | 'quota' | 'no_plan' | 'unavailable'
export type Ship24Result<T> = { ok: true; value: T } | { ok: false; reason: Ship24Failure; code: string | null }

export interface Ship24TrackerInput {
  trackingNumber: string
  /** The carrier's name as saved on the order. */
  carrier: string | null
  /** ISO code of the parcel's destination, when known. */
  destinationCountry: string | null
  /** Our own reference for the shipment (the order's id); it comes back in every webhook. */
  orderRef: string
}

/** Ship24's courier code for a carrier on our list, when its documentation names one. */
export function ship24CourierCode(carrier: string | null | undefined): string | null {
  const c = carrierByName(carrier)
  return (c && COURIER_CODES[c.id]) || null
}

/** The number as Ship24 takes it (spaces dropped), or null when Ship24 would refuse it. */
export function ship24Number(n: string): string | null {
  const v = n.replace(/\s+/g, '')
  return NUMBER_RE.test(v) ? v : null
}

function failure(status: number, code: string | null): Ship24Failure {
  if (status === 401 || (code && code.startsWith('auth_'))) return 'unauthorized'
  if (status === 403 && code !== 'auth_invalid_api_key') return 'quota'
  if (status === 422 || code === 'no_active_subscription') return 'no_plan'
  if (status === 400) return 'refused'
  return 'unavailable'
}

async function call(apiKey: string, method: 'GET' | 'POST', path: string, body?: unknown): Promise<Ship24Result<any>> {
  let res: Response
  try {
    res = await fetch(`${SHIP24_API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json; charset=utf-8' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    })
  } catch {
    return { ok: false, reason: 'unavailable', code: null }
  }
  const data = await res.json().catch(() => null)
  if (res.ok) return { ok: true, value: data?.data ?? null }
  const code = typeof data?.errors?.[0]?.code === 'string' ? String(data.errors[0].code).slice(0, 60) : null
  return { ok: false, reason: failure(res.status, code), code }
}

/**
 * Creates (or finds: Ship24 makes the call idempotent) the tracker of a parcel. Sends only the number, the carrier,
 * the destination country and our order reference.
 */
export async function createShip24Tracker(apiKey: string, input: Ship24TrackerInput): Promise<Ship24Result<{ trackerId: string | null }>> {
  const trackingNumber = ship24Number(input.trackingNumber)
  if (!trackingNumber) return { ok: false, reason: 'refused', code: 'invalid_number' }
  const courier = ship24CourierCode(input.carrier)
  const country = input.destinationCountry && /^[A-Z]{2}$/.test(input.destinationCountry) ? input.destinationCountry : null
  const r = await call(apiKey, 'POST', '/public/v1/trackers', {
    trackingNumber,
    shipmentReference: input.orderRef.slice(0, 100),
    ...(country && { destinationCountryCode: country }),
    ...(courier && { courierCode: [courier] }),
  })
  if (!r.ok) return r
  const id = r.value?.tracker?.trackerId
  return { ok: true, value: { trackerId: typeof id === 'string' ? id : null } }
}

/** Checks a key without using up a shipment: the quota call costs nothing. */
export async function testShip24Key(apiKey: string): Promise<Ship24Result<null>> {
  const r = await call(apiKey, 'GET', '/public/v1/quotas')
  return r.ok ? { ok: true, value: null } : r
}

/** True when the webhook's Authorization header carries the store's secret (Bearer), compared in constant time. */
export function ship24SecretMatches(header: string | null | undefined, secret: string | null | undefined): boolean {
  if (!header || !secret) return false
  const m = /^Bearer\s+(.+)$/i.exec(header.trim())
  if (!m) return false
  const a = Buffer.from(m[1], 'utf8')
  const b = Buffer.from(secret, 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

export interface Ship24Event {
  eventId: string
  /** The carrier's own words for the event. */
  text: string | null
  occurredAt: string | null
  location: string | null
  statusCode: string | null
  statusMilestone: string | null
}

export interface Ship24Tracking {
  trackingNumber: string
  /** Our order reference given at creation (shipmentReference). */
  orderRef: string | null
  generatedAt: string | null
  events: Ship24Event[]
}

const str = (v: unknown, max = 500): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

/** The tracking results a webhook carries ({ trackings: [...] }); proof-of-delivery messages and malformed parts are skipped. */
export function readShip24Webhook(body: unknown): Ship24Tracking[] {
  const list = (body as { trackings?: unknown })?.trackings
  if (!Array.isArray(list)) return []
  const out: Ship24Tracking[] = []
  for (const item of list) {
    const topic = str(item?.metadata?.topic)
    if (topic && topic !== 'tracking/events') continue
    const trackingNumber = str(item?.tracker?.trackingNumber, 64)
    if (!trackingNumber) continue
    const events: Ship24Event[] = (Array.isArray(item?.events) ? item.events : [])
      .map((e: any): Ship24Event | null => {
        const eventId = str(e?.eventId, 100)
        return eventId
          ? {
              eventId,
              text: str(e?.status),
              occurredAt: str(e?.occurrenceDatetime, 40),
              location: str(e?.location, 120),
              statusCode: str(e?.statusCode, 60),
              statusMilestone: str(e?.statusMilestone, 60),
            }
          : null
      })
      .filter((e: Ship24Event | null): e is Ship24Event => !!e)
    out.push({ trackingNumber, orderRef: str(item?.tracker?.shipmentReference, 100), generatedAt: str(item?.metadata?.generatedAt, 40), events })
  }
  return out
}

/**
 * An event's time. Ship24 gives the carrier's local time, often without an offset ("2021-03-04T17:12:57") or only a
 * day ("2021-03-04"): read as UTC (a day as its noon), and never later than `now`, since a local time east of UTC
 * would otherwise land in the future.
 */
export function ship24Time(v: string | null | undefined, now = new Date()): Date | null {
  if (!v) return null
  const s = /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T12:00:00Z` : /(?:Z|[+-]\d{2}:?\d{2})$/i.test(v) ? v : `${v}Z`
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) return null
  return d.getTime() > now.getTime() ? now : d
}
