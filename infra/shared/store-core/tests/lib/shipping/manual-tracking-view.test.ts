import { describe, it, expect, vi, beforeEach } from 'vitest'

const db = vi.hoisted(() => ({ order: null as null | Record<string, unknown>, updates: [] as Record<string, unknown>[] }))
vi.mock('@/lib/shared/db', () => ({
  queryOne: vi.fn(async () => db.order),
  queryMany: vi.fn(async () => db.updates),
  query: vi.fn(async () => ({ rowCount: 1 })),
}))
vi.mock('@/lib/shipping/providers/apply-update', () => ({ applyShipmentUpdate: vi.fn() }))
vi.mock('@/lib/shipping/providers/manual', () => ({ MANUAL_PROVIDER_ID: 'manual' }))

import { manualTracking } from '@/lib/shipping/manual-tracking'

const ORDER = { awb_number: 'RR123456789IN', courier_name: 'India Post', tracking_url: null, shipment_status: 'picked_up', edd: '2026-12-30', shipped_at: '2026-12-20T05:00:00.000Z' }
const PICKED = { id: 'u1', status: 'picked_up', location: 'Raipur', note: null, happened_at: '2026-12-20T05:00:00.000Z', source: 'merchant' }

// The shopper's and the admin's tracking panels both read manualTracking.
describe('manualTracking', () => {
  beforeEach(() => {
    db.updates = [PICKED]
  })

  it('reads delivered once the order is marked delivered by its status', async () => {
    db.order = { ...ORDER, status: 'delivered', delivered_at: '2026-12-23T09:30:00.000Z' }
    const t = await manualTracking('o1')
    expect(t).toMatchObject({ status: 'Delivered', statusType: 'DL', shipmentStatus: 'delivered', statusDateTime: '2026-12-23T09:30:00.000Z', expectedDelivery: null })
    expect(t?.scans.map(s => s.status)).toEqual(['delivered', 'picked_up'])
  })

  it('keeps the last update while the order is on its way, or when an update already says delivered', async () => {
    db.order = { ...ORDER, status: 'shipped', delivered_at: null }
    const moving = await manualTracking('o1')
    expect(moving).toMatchObject({ status: 'Picked Up', shipmentStatus: 'picked_up', statusDateTime: '2026-12-20T05:00:00.000Z', expectedDelivery: '2026-12-30' })
    expect(moving?.scans).toHaveLength(1)

    db.updates = [{ ...PICKED, id: 'u2', status: 'delivered', happened_at: '2026-12-22T08:00:00.000Z' }, PICKED]
    db.order = { ...ORDER, status: 'delivered', delivered_at: '2026-12-22T08:00:00.000Z' }
    const done = await manualTracking('o1')
    expect(done).toMatchObject({ shipmentStatus: 'delivered', statusDateTime: '2026-12-22T08:00:00.000Z' })
    expect(done?.scans).toHaveLength(2)
  })

  it('stays delivered, with no estimated day, once a return is asked for', async () => {
    for (const status of ['return_requested', 'return_approved', 'returned']) {
      db.order = { ...ORDER, status, delivered_at: '2026-12-23T09:30:00.000Z' }
      const t = await manualTracking('o1')
      expect(t).toMatchObject({ status: 'Delivered', shipmentStatus: 'delivered', statusDateTime: '2026-12-23T09:30:00.000Z', expectedDelivery: null })
    }
  })

  it("keeps the staff-only attention mark out of the shopper's tracking", async () => {
    db.order = { ...ORDER, status: 'shipped', delivered_at: null }
    db.updates = [{ ...PICKED, id: 'u3', status: 'in_transit', note: 'Held at customs', needs_attention: true, happened_at: '2026-12-21T08:00:00.000Z' }, PICKED]
    const t = await manualTracking('o1')
    expect(t?.instructions).toBe('Held at customs')
    expect(JSON.stringify(t)).not.toMatch(/attention/i)
  })
})
