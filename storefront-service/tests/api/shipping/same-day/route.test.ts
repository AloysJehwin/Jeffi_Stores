import { vi, describe, it, expect, beforeEach } from 'vitest'

vi.mock('@/lib/shipping/same-day', () => ({ quoteSameDay: vi.fn() }))

import { POST } from '@storefront/app/api/(public)/shipping/same-day/route'
import { quoteSameDay } from '@/lib/shipping/same-day'

const mockQuote = vi.mocked(quoteSameDay)
const PRODUCT = '11111111-1111-4111-8111-111111111111'

const req = (body: unknown) =>
  new Request('http://localhost/api/shipping/same-day', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }) as any

describe('POST /api/shipping/same-day', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns the speed, price and promise when fast delivery is open', async () => {
    mockQuote.mockResolvedValue({
      available: true,
      speed: 'next_day',
      charge: 149,
      carrierRate: 99,
      promiseAt: '2026-12-18T15:30:00.000Z',
      cutoffAt: '2026-12-18T06:30:00.000Z',
      warehouseId: 'wh-1',
      pickupLocation: 'Main',
    })
    const res = await POST(req({ destinationPin: '492001', cartItems: [{ productId: PRODUCT, quantity: 1 }], isCod: true }))
    expect(res.status).toBe(200)
    const body = await res.json()
    // The carrier's own rate and the warehouse stay on the server.
    expect(body).toEqual({ available: true, speed: 'next_day', charge: 149, promiseAt: '2026-12-18T15:30:00.000Z', cutoffAt: '2026-12-18T06:30:00.000Z' })
    expect(mockQuote).toHaveBeenCalledWith(expect.objectContaining({ destinationPin: '492001', isCod: true }))
  })

  it('says why when same-day is not offered', async () => {
    mockQuote.mockResolvedValue({ available: false, reason: 'after_cutoff' })
    const res = await POST(req({ destinationPin: '492001', cartItems: [{ productId: PRODUCT, quantity: 2 }] }))
    expect(await res.json()).toEqual({ available: false, reason: 'after_cutoff' })
  })

  it('rejects a bad pincode without quoting', async () => {
    const res = await POST(req({ destinationPin: '12', cartItems: [{ productId: PRODUCT, quantity: 1 }] }))
    expect(res.status).toBe(400)
    expect(mockQuote).not.toHaveBeenCalled()
  })

  it('rejects an empty cart', async () => {
    const res = await POST(req({ destinationPin: '492001', cartItems: [] }))
    expect(res.status).toBe(400)
  })
})
