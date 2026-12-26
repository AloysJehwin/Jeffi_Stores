import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// Paying for the store's site design in Your site: an order for checkout, then its confirmation (the module behind it
// checks the signature and the order's notes, and starts the build).

const m = vi.hoisted(() => ({ owner: vi.fn(), session: vi.fn(), order: vi.fn(), confirm: vi.fn() }))

vi.mock('@controller/lib/site-studio/http', async () => (await import('../http-mock')).httpMock(m))
vi.mock('@controller/lib/site-studio/design-payment', () => ({ createDesignOrder: m.order, confirmDesignPayment: m.confirm }))

import { POST } from '@controller/app/api/(ecom)/ecom/onboard/studio/pay/route'

const post = (body: unknown) => POST(new NextRequest('http://ecom.localhost/api/ecom/onboard/studio/pay', { method: 'POST', body: JSON.stringify(body) }))
const SESSION = { id: 'sess-1', product: 'store', pages: {} }
const PAID = { razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1', razorpay_signature: 'sig' }

beforeEach(() => {
  vi.clearAllMocks()
  m.owner.mockResolvedValue({ id: 'o-1' })
  m.session.mockResolvedValue(SESSION)
  m.order.mockResolvedValue({ ok: true, orderId: 'order_1', amount: 100000, currency: 'INR', keyId: 'rzp_test' })
  m.confirm.mockResolvedValue({ ok: true, session: { ...SESSION, status: 'building' } })
})

describe('POST /api/ecom/onboard/studio/pay', () => {
  it('401s without an owner session, 404s before the studio is started', async () => {
    m.owner.mockResolvedValue(null)
    expect((await post({ action: 'order', kind: 'ai' })).status).toBe(401)
    m.owner.mockResolvedValue({ id: 'o-1' })
    m.session.mockResolvedValue(null)
    expect((await post({ action: 'order', kind: 'ai' })).status).toBe(404)
    expect(m.order).not.toHaveBeenCalled()
  })

  it('makes the order for the design asked for, with a theme’s id only for a theme', async () => {
    const res = await post({ action: 'order', kind: 'ai', theme: 'minimalist.ocean' })
    expect(await res.json()).toEqual({ orderId: 'order_1', amount: 100000, currency: 'INR', keyId: 'rzp_test' })
    expect(m.order).toHaveBeenCalledWith('o-1', SESSION, 'ai', undefined, undefined)
    await post({ action: 'order', kind: 'theme', theme: 'minimalist.ocean' })
    expect(m.order).toHaveBeenLastCalledWith('o-1', SESSION, 'theme', 'minimalist.ocean', undefined)
    expect((await post({ action: 'order', kind: 'logo' })).status).toBe(400)
  })

  it('asks for the price the owner was shown, and says when it is another one now', async () => {
    m.order.mockResolvedValue({ ok: false, error: 'The price has changed.', status: 409, code: 'price_changed' })
    const res = await post({ action: 'order', kind: 'ai', total: 500 })
    expect(m.order).toHaveBeenLastCalledWith('o-1', SESSION, 'ai', undefined, 500)
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: 'price_changed' })
    await post({ action: 'order', kind: 'ai', total: '500' })
    expect(m.order).toHaveBeenLastCalledWith('o-1', SESSION, 'ai', undefined, undefined)
  })

  it('answers the session view when a coupon makes the design free', async () => {
    m.order.mockResolvedValue({ ok: true, session: { ...SESSION, status: 'building' } })
    const body = await (await post({ action: 'order', kind: 'ai', total: 0 })).json()
    expect(m.order).toHaveBeenLastCalledWith('o-1', SESSION, 'ai', undefined, 0)
    // The view (hasCatalog), not the stored session.
    expect(body.session).toMatchObject({ id: 'sess-1', status: 'building', hasCatalog: false })
    expect(body).not.toHaveProperty('orderId')
  })

  it('passes a refusal through with its code, and a failed order as a 502', async () => {
    m.order.mockResolvedValue({ ok: false, error: 'Not open yet.', status: 409, code: 'pay_offline' })
    const res = await post({ action: 'order', kind: 'ai' })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'Not open yet.', code: 'pay_offline' })
    m.order.mockRejectedValue(new Error('razorpay down'))
    expect((await post({ action: 'order', kind: 'ai' })).status).toBe(502)
  })

  it('confirms a payment and answers the session view', async () => {
    const res = await post({ action: 'verify', ...PAID })
    expect(res.status).toBe(200)
    expect((await res.json()).session).toMatchObject({ id: 'sess-1', status: 'building' })
    expect(m.confirm).toHaveBeenCalledWith('o-1', SESSION, { orderId: 'order_1', paymentId: 'pay_1', signature: 'sig' })
  })

  it('refuses a confirmation missing a field, or one that does not check out', async () => {
    expect((await post({ action: 'verify', razorpay_order_id: 'order_1' })).status).toBe(400)
    expect(m.confirm).not.toHaveBeenCalled()
    m.confirm.mockResolvedValue({ ok: false, error: 'Could not be verified.', status: 400, code: 'bad_signature' })
    expect(await (await post({ action: 'verify', ...PAID })).json()).toEqual({ error: 'Could not be verified.', code: 'bad_signature' })
    expect((await post({ action: 'nope' })).status).toBe(400)
  })
})
