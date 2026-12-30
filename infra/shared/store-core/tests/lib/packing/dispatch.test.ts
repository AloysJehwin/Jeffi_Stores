import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn() }))

import { queryMany } from '@/lib/shared/db'
import { dispatchBoard, stageOf } from '@/lib/packing/dispatch'

const base = { status: 'packed', handedOverAt: null, shipmentStatus: null, inPickupRequest: false }

describe('stageOf', () => {
  it('puts a sealed parcel in Packed, then Labelled, Awaiting pickup, Handed over', () => {
    expect(stageOf(base)).toBe('packed')
    expect(stageOf({ ...base, status: 'labelled' })).toBe('labelled')
    expect(stageOf({ ...base, status: 'awaiting_pickup' })).toBe('awaiting_pickup')
    expect(stageOf({ ...base, status: 'handed_over' })).toBe('handed_over')
  })

  it('treats an AWB in a pickup request as awaiting pickup', () => {
    expect(stageOf({ ...base, status: 'labelled', inPickupRequest: true })).toBe('awaiting_pickup')
  })

  it('treats a courier scan as handed over', () => {
    expect(stageOf({ ...base, status: 'awaiting_pickup', shipmentStatus: 'in_transit' })).toBe('handed_over')
    expect(stageOf({ ...base, shipmentStatus: 'manifested' })).toBe('packed')
  })
})

describe('dispatchBoard', () => {
  beforeEach(() => vi.clearAllMocks())

  it('assigns each row a stage and falls back to the order AWB', async () => {
    const r = (o: any) => ({ id: 's', order_id: 'o', warehouse_id: 'w', status: 'packed', packed_at: null, handed_over_at: null, order_number: 'ORD-1', order_status: 'processing', order_awb: null, shipment_status: null, customer_name: 'A', city: 'X', warehouse_name: 'Main', packer_name: 'P', awbs: [], package_count: 1, weight_grams: 500, provider: null, ...o })
    vi.mocked(queryMany)
      .mockResolvedValueOnce([r({ id: 's1', awbs: ['111'], provider: 'delhivery' }), r({ id: 's2', status: 'labelled', order_awb: '222' })])
      .mockResolvedValueOnce([{ awb: '222' }])
    const rows = await dispatchBoard('w')
    expect(rows.map(x => [x.sessionId, x.stage, x.awbs, x.provider])).toEqual([
      ['s1', 'packed', ['111'], 'delhivery'],
      ['s2', 'awaiting_pickup', ['222'], 'delhivery'],
    ])
  })

  it("marks a parcel sent with the store's own carrier", async () => {
    vi.mocked(queryMany)
      .mockResolvedValueOnce([{ id: 's1', status: 'packed', awbs: [], order_awb: 'DHL1', order_provider: 'manual' }, { id: 's2', status: 'packed', awbs: ['222'], order_provider: 'delhivery' }])
      .mockResolvedValueOnce([])
    expect((await dispatchBoard('w')).map(x => x.ownCarrier)).toEqual([true, false])
  })

  it('skips the pickup lookup when nothing has an AWB', async () => {
    vi.mocked(queryMany).mockResolvedValueOnce([])
    expect(await dispatchBoard()).toEqual([])
    expect(queryMany).toHaveBeenCalledTimes(1)
  })
})
