import { beforeEach, describe, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({ order: null as null | Record<string, unknown>, latest: null as null | Record<string, unknown> }))
vi.mock('@/lib/shared/db', () => ({
  queryOne: vi.fn(async (sql: string) => (String(sql).includes('FROM order_tracking_updates') ? db.latest : db.order)),
  queryMany: vi.fn(async () => []),
  query: vi.fn(async () => ({ rowCount: 1 })),
}))
vi.mock('@/lib/shipping/providers/apply-update', () => ({ applyShipmentUpdate: vi.fn() }))
vi.mock('@/lib/shipping/providers/manual', () => ({ MANUAL_PROVIDER_ID: 'manual' }))

import { query } from '@/lib/shared/db'
import { applyShipmentUpdate } from '@/lib/shipping/providers/apply-update'
import { markManualDelivered } from '@/lib/shipping/manual-tracking'

const OWN = { awb_number: 'RR123456789IN', shipping_provider: 'manual', delivered_at: '2026-12-23T09:30:00.000Z' }
const sqls = () => vi.mocked(query).mock.calls.map(c => [String(c[0]).replace(/\s+/g, ' ').trim(), c[1]] as const)

// An order set to Delivered by hand: its own carrier's parcel says delivered too (timeline and shipment_status).
describe('markManualDelivered', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    db.latest = { id: 'u1', status: 'picked_up', happened_at: '2026-12-20T05:00:00.000Z' }
  })

  it('adds a delivered update at the delivered time and mirrors it, without applying the status again', async () => {
    db.order = OWN
    await markManualDelivered('o1', 'admin-1')
    const [insert, mirror] = sqls()
    expect(insert[0]).toMatch(/^INSERT INTO order_tracking_updates \(order_id, status, happened_at, source, created_by_admin_id\) VALUES \(\$1, 'delivered', \$2, 'merchant'/)
    expect(insert[1]).toEqual(['o1', '2026-12-23T09:30:00.000Z', 'admin-1'])
    expect(mirror[0]).toContain("SET shipment_status = 'delivered'")
    expect(mirror[1]).toEqual(['o1', 'manual'])
    expect(applyShipmentUpdate).not.toHaveBeenCalled()
  })

  it('never dates it before the last update', async () => {
    db.order = { ...OWN, delivered_at: '2026-12-19T00:00:00.000Z' }
    await markManualDelivered('o1')
    expect(sqls()[0][1]).toEqual(['o1', '2026-12-20T05:00:00.000Z', null])
  })

  it('adds nothing when an update already says delivered, and leaves other carriers alone', async () => {
    db.order = OWN
    db.latest = { id: 'u2', status: 'delivered', happened_at: '2026-12-22T08:00:00.000Z' }
    await markManualDelivered('o1')
    expect(sqls().map(s => s[0].split(' ')[0])).toEqual(['UPDATE'])

    vi.clearAllMocks()
    db.order = { ...OWN, shipping_provider: 'delhivery' }
    await markManualDelivered('o1')
    expect(query).not.toHaveBeenCalled()
  })
})
