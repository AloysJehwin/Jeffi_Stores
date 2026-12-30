import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const stripe = vi.fn()
const paypal = vi.fn()
vi.mock('@/lib/payments/stripe/account', () => ({ currentStripeAccount: () => stripe() }))
vi.mock('@/lib/payments/paypal/account', () => ({ currentPaypalAccount: () => paypal() }))

import { takesOnlinePayment } from '@/lib/catalog/online-payment'

const off = { razorpayEnabled: false, upiEnabled: false }

describe('takesOnlinePayment', () => {
  beforeEach(() => {
    stripe.mockReset()
    paypal.mockReset()
    stripe.mockResolvedValue(null)
    paypal.mockResolvedValue(null)
  })

  it('is yes with Razorpay or UPI switched on, without asking Stripe or PayPal', async () => {
    expect(await takesOnlinePayment({ ...off, razorpayEnabled: true })).toBe(true)
    expect(await takesOnlinePayment({ ...off, upiEnabled: true })).toBe(true)
    expect(stripe).not.toHaveBeenCalled()
  })

  it("is yes with the store's own Stripe or PayPal account", async () => {
    stripe.mockResolvedValue({ tenantId: 't1' })
    expect(await takesOnlinePayment(off)).toBe(true)
    stripe.mockResolvedValue(null)
    paypal.mockResolvedValue({ tenantId: 't1' })
    expect(await takesOnlinePayment(off)).toBe(true)
  })

  it('is no with none of them', async () => {
    expect(await takesOnlinePayment(off)).toBe(false)
  })

  it('is yes when a lookup fails, so the owner is never warned wrongly', async () => {
    stripe.mockRejectedValue(new Error('lookup failed'))
    expect(await takesOnlinePayment(off)).toBe(true)
  })
})
