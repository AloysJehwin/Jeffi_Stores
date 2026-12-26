import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn() }))
vi.mock('@/lib/shipping/create-shipment', () => ({ createOrderShipment: vi.fn() }))
vi.mock('@/lib/packing/events', () => ({ logMilestone: vi.fn() }))
vi.mock('@/lib/packing/session-core', async importOriginal => ({ ...(await importOriginal<object>()), getSession: vi.fn() }))
vi.mock('@/lib/packing/sessions', () => ({ sessionPackages: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn() }))

import { query, queryOne } from '@/lib/shared/db'
import { createOrderShipment } from '@/lib/shipping/create-shipment'
import { getSession } from '@/lib/packing/session-core'
import { sessionPackages } from '@/lib/packing/sessions'
import { logMilestone } from '@/lib/packing/events'
import { bookPackedSession } from '@/lib/packing/booking'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION } from '@/lib/region/store-region'

const pk = (id: string, no: number) => ({ id, packageNo: no, weightGrams: 900, lengthCm: 30, breadthCm: 20, heightCm: 10 })

describe('bookPackedSession', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getSession).mockResolvedValue({ id: 's1', orderId: 'o1', warehouseId: 'w1', status: 'packed' } as any)
    vi.mocked(sessionPackages).mockResolvedValue([pk('p1', 1)] as any)
    vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
  })

  it('books with the warehouse pickup location and the session packages', async () => {
    vi.mocked(queryOne)
      .mockResolvedValueOnce({ awb_number: null })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ remote_name: 'Main WH' })
      .mockResolvedValueOnce({ awb_number: '111222333444' })
    vi.mocked(createOrderShipment).mockResolvedValue({ ok: true, body: {} } as any)
    const r = await bookPackedSession('s1', 'a1')
    expect(createOrderShipment).toHaveBeenCalledWith('o1', { pickupLocation: 'Main WH', packages: [{ weightGrams: 900, lengthCm: 30, breadthCm: 20, heightCm: 10 }], provider: 'delhivery' })
    expect(r).toEqual({ awb: '111222333444', awbs: ['111222333444'] })
    expect(vi.mocked(query).mock.calls[0][1]).toEqual(['p1', '111222333444'])
    expect(logMilestone).toHaveBeenCalledWith('s1', 'o1', 'a1', 'book', expect.anything(), '111222333444')
  })

  it('puts each AWB of a multi-box booking on its package', async () => {
    vi.mocked(sessionPackages).mockResolvedValue([pk('p1', 1), pk('p2', 2)] as any)
    vi.mocked(queryOne).mockResolvedValueOnce({ awb_number: null }).mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce({ awb_number: 'A1' })
    vi.mocked(createOrderShipment).mockResolvedValue({ ok: true, body: { awbs: ['A1', 'A2'] } } as any)
    const r = await bookPackedSession('s1')
    expect(r.awbs).toEqual(['A1', 'A2'])
    expect(vi.mocked(query).mock.calls.map(c => c[1])).toEqual([['p1', 'A1'], ['p2', 'A2']])
    expect(vi.mocked(createOrderShipment).mock.calls[0][1]).toMatchObject({ pickupLocation: null })
  })

  it('surfaces a courier failure with its status', async () => {
    vi.mocked(queryOne).mockResolvedValue(null)
    vi.mocked(createOrderShipment).mockResolvedValue({ ok: false, status: 422, body: { error: 'Invalid pincode' } })
    await expect(bookPackedSession('s1')).rejects.toMatchObject({ status: 422, message: 'Invalid pincode' })
    // The courier's reason, when it gave one.
    vi.mocked(createOrderShipment).mockResolvedValue({ ok: false, status: 422, body: { error: 'Shipment creation failed', details: 'Blocked by the courier' } })
    await expect(bookPackedSession('s1')).rejects.toMatchObject({ status: 422, message: 'Blocked by the courier' })
  })

  it('refuses a part of a split order that already has an AWB', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ awb_number: 'X1' }).mockResolvedValueOnce({ '?column?': 1 })
    await expect(bookPackedSession('s1')).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/in parts/) })
    expect(createOrderShipment).not.toHaveBeenCalled()
  })

  it('copies an existing AWB onto an unsplit order without booking again', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ awb_number: 'X1' }).mockResolvedValueOnce(null)
    expect(await bookPackedSession('s1')).toEqual({ awb: 'X1', awbs: ['X1'] })
    expect(createOrderShipment).not.toHaveBeenCalled()
  })

  it('needs a sealed session with a package', async () => {
    vi.mocked(getSession).mockResolvedValue({ id: 's1', orderId: 'o1', status: 'packing' } as any)
    await expect(bookPackedSession('s1')).rejects.toMatchObject({ status: 409 })
    vi.mocked(getSession).mockResolvedValue({ id: 's1', orderId: 'o1', status: 'packed' } as any)
    vi.mocked(sessionPackages).mockResolvedValue([])
    await expect(bookPackedSession('s1')).rejects.toMatchObject({ status: 422 })
  })

  describe('a store abroad', () => {
    beforeEach(() => {
      vi.mocked(getStoreRegion).mockResolvedValue({ ...INDIA_REGION, country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', isIndia: false } as any)
    })

    it('books nothing and asks for the tracking number on the order', async () => {
      vi.mocked(queryOne).mockResolvedValueOnce({ awb_number: null })
      await expect(bookPackedSession('s1')).rejects.toMatchObject({ status: 422, message: expect.stringMatching(/own carrier/) })
      expect(createOrderShipment).not.toHaveBeenCalled()
      expect(query).not.toHaveBeenCalled()
    })

    it('answers with the tracking number typed on the order, without a courier', async () => {
      vi.mocked(queryOne).mockResolvedValueOnce({ awb_number: 'DHL123' })
      expect(await bookPackedSession('s1', 'a1')).toEqual({ awb: 'DHL123', awbs: ['DHL123'] })
      expect(createOrderShipment).not.toHaveBeenCalled()
      expect(query).not.toHaveBeenCalled()
      expect(logMilestone).not.toHaveBeenCalled()
    })
  })
})
