// Paying for a site design from the page: the order asks for the price shown; a free design needs no checkout.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn(), open: vi.fn(), checkout: null as any }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/api', async orig => ({ ...(await orig<object>()), studioPost: m.post, studioGet: m.get }))

import { payForDesign } from '@controller/app/(ecom)/ecom/onboard/_studio/pay'

const VIEW = { session: { status: 'building' }, allowance: { designPaid: 'ai' } }

beforeEach(() => {
  vi.clearAllMocks()
  ;(window as any).Razorpay = class {
    constructor(o: any) {
      m.checkout = o
    }
    open = m.open
  }
})
afterEach(() => {
  delete (window as any).Razorpay
})

describe('payForDesign', () => {
  it('orders at the price shown, then confirms what was paid', async () => {
    m.post.mockResolvedValueOnce({ orderId: 'order_1', amount: 50000, currency: 'INR', keyId: 'rzp' }).mockResolvedValueOnce(VIEW)
    m.open.mockImplementation(() => m.checkout.handler({ razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1', razorpay_signature: 'sig' }))
    expect(await payForDesign('theme', { pay: 'india', total: 250, description: 'Theme', theme: 'minimalist.ocean' })).toBe(VIEW)
    expect(m.post).toHaveBeenNthCalledWith(1, 'pay', { action: 'order', kind: 'theme', total: 250, theme: 'minimalist.ocean' })
    expect(m.checkout).toMatchObject({ order_id: 'order_1', amount: 50000 })
    expect(m.post).toHaveBeenLastCalledWith('pay', expect.objectContaining({ action: 'verify', razorpay_payment_id: 'pay_1' }))
  })

  it('free with a coupon, the answer is the studio: no checkout opens', async () => {
    m.post.mockResolvedValue(VIEW)
    expect(await payForDesign('ai', { pay: 'india', total: 0, description: 'Design' })).toBe(VIEW)
    expect(m.post.mock.calls).toEqual([['pay', { action: 'order', kind: 'ai', total: 0 }]])
    expect(m.open).not.toHaveBeenCalled()
  })

  it('a checkout the owner closes pays nothing', async () => {
    m.post.mockResolvedValue({ orderId: 'order_1', amount: 100000, currency: 'INR' })
    m.open.mockImplementation(() => m.checkout.modal.ondismiss())
    expect(await payForDesign('ai', { pay: 'india', total: 1000, description: 'Design' })).toBeNull()
    expect(m.post).toHaveBeenCalledTimes(1)
  })
})
