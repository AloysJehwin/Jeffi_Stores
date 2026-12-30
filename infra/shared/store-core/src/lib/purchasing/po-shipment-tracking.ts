import 'server-only'
import { docServiceFetch } from '@/lib/documents/proxy'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { createShip24Tracker, ship24Time, type Ship24Tracking } from '@/lib/shipping/aggregators/ship24'
import { ship24Account } from '@/lib/shipping/aggregators/ship24-account'
import { mapShip24Event } from '@/lib/shipping/aggregators/ship24-status'

// Purchase order shipments (kept by document-service): the store's job marks the late ones (one notice each) and, for a
// store abroad with its own Ship24 account, registers a tracker per courier shipment; Ship24's webhook then lands here
// through applyShip24Tracking, told apart from orders by the "po:" reference. Nothing is booked or bought.

export const PO_REF = 'po:'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const system = (path: string, body?: unknown) => docServiceFetch(path, {}, body === undefined ? {} : { method: 'POST', body })

type Trackable = { id: string; tracking_number: string; carrier_name: string | null }

/** Registers trackers for shipments that have none yet. Indian stores and stores without Ship24 leave them as they are,
 *  so they are picked up once an account is connected. */
async function registerTrackers(): Promise<{ registered: number; failed: number }> {
  const region = await getStoreRegion()
  if (region.isIndia) return { registered: 0, failed: 0 }
  const account = await ship24Account(await billingTenantId())
  if (!account) return { registered: 0, failed: 0 }
  const res = await system('/system/po-shipments/trackable')
  if (!res.ok) throw new Error(`trackable ${res.status}`)
  const { shipments } = (await res.json()) as { shipments: Trackable[] }
  let registered = 0
  let failed = 0
  for (const s of shipments) {
    const r = await createShip24Tracker(account.apiKey, { trackingNumber: s.tracking_number, carrier: s.carrier_name, destinationCountry: region.country, orderRef: `${PO_REF}${s.id}` })
    if (r.ok) registered++
    else failed++
    // Only a refusal (a number Ship24 will not take) is final; anything else is tried again after a pause.
    const state = r.ok ? { state: 'registered', id: r.value.trackerId } : { state: r.reason === 'refused' ? 'failed' : 'retry', reason: r.code ?? r.reason }
    await system(`/system/po-shipments/${s.id}/tracker`, state)
  }
  return { registered, failed }
}

/** The scheduled run for one store: late notices, then trackers. */
export async function runPoShipments(): Promise<{ late: number; registered: number; failed: number }> {
  const res = await system('/system/po-shipments/late', {})
  if (!res.ok) throw new Error(`late ${res.status}`)
  const { late } = (await res.json()) as { late: number }
  return { late, ...(await registerTrackers()) }
}

/** Writes a Ship24 tracking of a purchase order shipment (reference "po:<id>"); each event lands once. */
export async function applyPoShipmentTracking(t: Ship24Tracking, now = new Date()): Promise<{ matched: boolean; written: number }> {
  const sid = (t.orderRef ?? '').slice(PO_REF.length)
  if (!UUID.test(sid)) return { matched: false, written: 0 }
  const events = t.events
    .map(e => ({ e, at: ship24Time(e.occurredAt, now) }))
    .filter((x): x is { e: (typeof t.events)[number]; at: Date } => !!x.at)
    .sort((a, b) => a.at.getTime() - b.at.getTime())
  let returning = false
  let last = 'in_transit'
  let written = 0
  for (const { e, at } of events) {
    const mapped = mapShip24Event(e, returning)
    if (!mapped) continue
    const status = mapped.status ?? last
    if (status.startsWith('rto_')) returning = true
    last = status
    const res = await system(`/system/po-shipments/${sid}/events`, {
      status, happened_at: at.toISOString(), location: e.location, note: e.text, needs_attention: mapped.needsAttention, external_id: `ship24:${e.eventId}`,
      tracking_number: t.trackingNumber,
    })
    if (res.status === 404) return { matched: false, written }
    if (!res.ok) throw new Error(`events ${res.status}`)
    if (((await res.json()) as { written?: boolean }).written) written++
  }
  return { matched: true, written }
}
