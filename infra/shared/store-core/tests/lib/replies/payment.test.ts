import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const db = vi.hoisted(() => ({ queryOne: vi.fn() }))
vi.mock('@/lib/shared/db', () => db)
const link = vi.hoisted(() => ({ createOrderPaymentLink: vi.fn(async () => ({ paymentLinkUrl: 'https://rzp.io/i/x' })) }))
vi.mock('@/lib/payments/payment-link', () => link)
vi.mock('@/lib/shared/customer-links', () => ({ orderUrl: vi.fn(async (id: string) => `https://shop.test/account/orders/${id}`) }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn() }))
vi.mock('@/lib/replies/scenarios/cancel', () => ({ cancelForCustomer: vi.fn() }))

import { getStoreRegion } from '@/lib/region/store-region-server'
import { paymentFailed } from '@/lib/replies/scenarios/payment'
import { INDIA_REGION, defaultsForCountry } from '@jeffi/i18n'

const order = { id: 'o1', order_number: 'ORD-1', invoice_number: null, total_amount: '87.40', payment_status: 'failed', status: 'confirmed', user_id: 'u1' }
const ctx = { entity_id: 'o1', userId: 'u1' } as any
const askToPay = async () => paymentFailed.execute('pay_link', {}, (await paymentFailed.snapshot(ctx))!, ctx)

describe('a customer asks to pay', () => {
  beforeEach(() => vi.clearAllMocks())

  it('gets a payment link in India', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
    db.queryOne.mockResolvedValue({ ...order, currency: 'INR' })
    expect(await askToPay()).toEqual({ ok: true, close: false, text: "Here's your secure payment link for ₹87.40: https://rzp.io/i/x" })
  })

  it("abroad gets the order's page, where the store's own ways to pay are", async () => {
    vi.mocked(getStoreRegion).mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })
    db.queryOne.mockResolvedValue({ ...order, currency: 'EUR' })
    const reply = await askToPay()
    expect(reply).toMatchObject({ ok: true, close: false })
    expect(reply.text).toBe("You can pay €87.40 on your order's page, which lists the ways to pay: https://shop.test/account/orders/o1")
    expect(link.createOrderPaymentLink).not.toHaveBeenCalled()
  })
})
