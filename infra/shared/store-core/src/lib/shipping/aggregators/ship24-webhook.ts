import 'server-only'
import { NextResponse } from 'next/server'
import { queryOne } from '@/lib/shared/db'
import { lookupTenantContextBySlug } from '@/lib/tenant-registry'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { MANUAL_PROVIDER_ID } from '@/lib/shipping/providers/manual'
import { recordTrackingUpdate } from '@/lib/shipping/manual-tracking'
import type { ShipmentStatus } from '@/lib/shipping/shipment-status'
import { readShip24Webhook, ship24SecretMatches, ship24Time, type Ship24Tracking } from './ship24'
import { ship24Account } from './ship24-account'
import { mapShip24Event } from './ship24-status'
import { applyPoShipmentTracking, PO_REF } from '@/lib/purchasing/po-shipment-tracking'

// Ship24's webhook for one store (/api/webhooks/ship24/<store slug>): the address names the store, the store's own
// webhook secret comes as a Bearer header and is compared in constant time. Each event is written once (its Ship24 id
// is the update's external id), in any order: the timeline applies the latest by time. An unknown number answers 200,
// so Ship24 stops sending it; a failure answers 503 and Ship24 retries.

const MAX_BYTES = 512 * 1024
const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** The own-carrier order a tracking belongs to: its number, and our order id when Ship24 sends it back. */
const orderFor = (t: Ship24Tracking) =>
  queryOne<{ id: string }>(
    `SELECT id FROM orders
      WHERE shipping_provider = $1 AND awb_number IS NOT NULL AND regexp_replace(awb_number, '\\s+', '', 'g') = $2
        AND ($3::text IS NULL OR id::text = $3)
      ORDER BY created_at DESC LIMIT 1`,
    [MANUAL_PROVIDER_ID, t.trackingNumber, t.orderRef]
  )

/** The status the parcel had at a time: what an exception's note keeps. */
async function statusAt(orderId: string, at: Date): Promise<ShipmentStatus> {
  const row = await queryOne<{ status: ShipmentStatus }>(
    `SELECT status FROM order_tracking_updates WHERE order_id = $1 AND happened_at <= $2 ORDER BY happened_at DESC, created_at DESC LIMIT 1`,
    [orderId, at.toISOString()]
  )
  return row?.status ?? 'picked_up'
}

/** Writes one tracking's events; returns how many were new. */
export async function applyShip24Tracking(t: Ship24Tracking, now = new Date()): Promise<{ matched: boolean; written: number }> {
  if (t.orderRef?.startsWith(PO_REF)) return applyPoShipmentTracking(t, now)
  const order = await orderFor(t)
  if (!order) return { matched: false, written: 0 }
  const events = t.events
    .map(e => ({ e, at: ship24Time(e.occurredAt, now) }))
    .filter((x): x is { e: (typeof t.events)[number]; at: Date } => !!x.at)
    .sort((a, b) => a.at.getTime() - b.at.getTime())
  let written = 0
  let returning = String(await statusAt(order.id, now)).startsWith('rto_')
  for (const { e, at } of events) {
    const mapped = mapShip24Event(e, returning)
    if (!mapped) continue
    const status = mapped.status ?? (await statusAt(order.id, at))
    if (status.startsWith('rto_')) returning = true
    const r = await recordTrackingUpdate(order.id, {
      status,
      happenedAt: at.toISOString(),
      location: e.location,
      note: e.text,
      needsAttention: mapped.needsAttention,
      source: 'aggregator',
      externalId: `ship24:${e.eventId}`,
    })
    if (r.ok && r.id) written++
  }
  return { matched: true, written }
}

export async function handleShip24Webhook(request: Request, slug: string): Promise<Response> {
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(slug)) return json({ error: 'Unknown store' }, 404)
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BYTES) return json({ error: 'Payload too large' }, 413)
  const raw = await request.text()
  if (raw.length > MAX_BYTES) return json({ error: 'Payload too large' }, 413)

  let store
  try {
    store = await lookupTenantContextBySlug(slug)
  } catch {
    return json({ error: 'retry' }, 503)
  }
  if (!store) return json({ error: 'Unknown store' }, 404)
  const ctx = store

  return runWithTenantContext(ctx, async () => {
    const account = await ship24Account(ctx.tenantId)
    if (!account?.webhookSecret || !ship24SecretMatches(request.headers.get('authorization'), account.webhookSecret)) {
      return json({ error: 'Unauthorized' }, 401)
    }
    let body: unknown
    try {
      body = JSON.parse(raw)
    } catch {
      return json({ error: 'Invalid JSON' }, 400)
    }
    let matched = 0
    let written = 0
    for (const tracking of readShip24Webhook(body)) {
      try {
        const r = await applyShip24Tracking(tracking)
        if (r.matched) matched++
        written += r.written
      } catch (err) {
        console.error('[webhook:ship24] failed', { slug, error: err instanceof Error ? err.message : 'unknown' })
        return json({ error: 'retry' }, 503)
      }
    }
    return json({ ok: true, matched, written })
  })
}
