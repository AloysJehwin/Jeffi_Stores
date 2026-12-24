import { describe, it, expect, vi, beforeEach } from 'vitest'

// Exceptions abroad (D13): the update keeps the status and carries a mark for staff.
const db = vi.hoisted(() => ({ calls: [] as Array<{ sql: string; params: unknown[] }>, current: null as null | Record<string, unknown>, rows: [] as Record<string, unknown>[] }))
vi.mock('@/lib/shared/db', () => ({
  queryOne: vi.fn(async (sql: string, params: unknown[]) => {
    db.calls.push({ sql, params })
    if (sql.includes('FROM orders WHERE id')) return { id: 'o1', status: 'shipped', awb_number: 'CN123456789DE', shipping_provider: 'manual' }
    if (sql.includes('INSERT INTO order_tracking_updates')) return { id: 'u9' }
    if (sql.includes('needs_attention FROM order_tracking_updates WHERE id')) return db.current
    if (sql.includes('ORDER BY happened_at DESC')) return { id: 'u1', status: 'in_transit', happened_at: '2026-12-21T08:00:00.000Z' }
    return null
  }),
  queryMany: vi.fn(async () => db.rows),
  query: vi.fn(async (sql: string, params: unknown[]) => {
    db.calls.push({ sql, params })
    return { rowCount: 1 }
  }),
}))
vi.mock('@/lib/shipping/providers/apply-update', () => ({ applyShipmentUpdate: vi.fn(async () => ({ moved: false, orderStatus: null })) }))
vi.mock('@/lib/shipping/providers/manual', () => ({ MANUAL_PROVIDER_ID: 'manual' }))

import { editTrackingUpdate, listTrackingUpdates, recordTrackingUpdate } from '@/lib/shipping/manual-tracking'

const UPDATE_ID = '3f2b8c1e-9a4d-4b7e-8c21-5d6e7f809a1b'
const insert = () => db.calls.find(c => c.sql.includes('INSERT INTO order_tracking_updates'))!
const edit = () => db.calls.find(c => c.sql.startsWith('UPDATE order_tracking_updates'))!

describe('needs attention', () => {
  beforeEach(() => {
    db.calls = []
    db.current = { status: 'in_transit', location: 'Leipzig', note: 'Held at customs', happened_at: '2026-12-21T08:00:00.000Z', needs_attention: true }
  })

  it('saves the mark with the update, and none without it', async () => {
    const at = '2026-11-30T09:00:00.000Z'
    await recordTrackingUpdate('o1', { status: 'in_transit', happenedAt: at, note: 'Held at customs', needsAttention: true, source: 'merchant' })
    expect(insert().params[8]).toBe(true)
    db.calls = []
    await recordTrackingUpdate('o1', { status: 'in_transit', happenedAt: at, source: 'merchant' })
    expect(insert().params[8]).toBe(false)
  })

  it('keeps the mark on an edit that leaves it out, and clears it when asked', async () => {
    await editTrackingUpdate('o1', UPDATE_ID, { location: 'Leipzig hub' })
    expect(edit().params[6]).toBe(true)
    db.calls = []
    await editTrackingUpdate('o1', UPDATE_ID, { needsAttention: false })
    expect(edit().params[6]).toBe(false)
    expect(edit().params.slice(2, 5)).toEqual(['in_transit', 'Leipzig', 'Held at customs'])
  })

  it('lists the mark for the admin page', async () => {
    db.rows = [
      { id: 'u2', status: 'in_transit', location: null, note: 'Held at customs', happened_at: '2026-12-21T09:00:00.000Z', source: 'merchant', needs_attention: true },
      { id: 'u1', status: 'picked_up', location: null, note: null, happened_at: '2026-12-20T09:00:00.000Z', source: 'merchant', needs_attention: false },
    ]
    expect((await listTrackingUpdates('o1')).map(u => u.needsAttention)).toEqual([true, false])
  })
})
