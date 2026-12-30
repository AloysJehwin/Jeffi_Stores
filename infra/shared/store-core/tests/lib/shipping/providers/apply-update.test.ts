import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(async () => ({ rowCount: 1 })), queryOne: vi.fn(), queryMany: vi.fn(async () => []) }))
vi.mock('@/lib/email', () => ({ sendOrderStatusUpdate: vi.fn(async () => {}) }))
vi.mock('@/lib/shared/auto-tasks', () => ({ createAutoTask: vi.fn(async () => 't1') }))
vi.mock('@/lib/shipping/courier-edd', () => ({ applyCourierEdd: vi.fn(async () => {}) }))
vi.mock('@/lib/orders/order-stock', () => ({ restoreOrderStock: vi.fn(async () => {}) }))
vi.mock('@/lib/shared/notify', () => ({ notifyOrderDelivered: vi.fn(async () => {}), notifyOutForDelivery: vi.fn(async () => {}) }))
vi.mock('@/lib/google-ads/conversions/queue', () => ({ queueAdsConversion: vi.fn(async () => {}) }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn() }))

import { queryOne } from '@/lib/shared/db'
import { createAutoTask } from '@/lib/shared/auto-tasks'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { applyShipmentUpdate } from '@/lib/shipping/providers/apply-update'

describe('applyShipmentUpdate: a parcel on its way back', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(queryOne).mockResolvedValue({ id: 'o1', status: 'shipped', shipment_status: 'in_transit', order_number: '1042', user_id: 'u1', payment_mode: 'card', source: 'online' })
  })

  it("gives staff a task in India's words", async () => {
    vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
    await applyShipmentUpdate('o1', { shipmentStatus: 'rto_initiated', courierName: 'Shiprocket' })
    expect(createAutoTask).toHaveBeenCalledWith(
      expect.objectContaining({ sourceKind: 'address_rto', title: 'Address RTO for #1042', description: expect.stringContaining('Shiprocket reported rto_initiated.') })
    )
  })

  it('and abroad in plain ones', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })
    await applyShipmentUpdate('o1', { shipmentStatus: 'rto_initiated' })
    expect(createAutoTask).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'The parcel for #1042 is coming back',
        description: 'The carrier is returning it. Decide whether to refund or send it again, and contact the customer.',
      })
    )
  })
})
