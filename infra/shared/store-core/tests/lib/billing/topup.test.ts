import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ recharge: vi.fn(), invoice: vi.fn(), hold: vi.fn() }))
vi.mock('@/lib/payments/wallet', () => ({ rechargeWallet: m.recharge }))
vi.mock('@/lib/billing/platform-invoice', () => ({ issuePlatformInvoiceLater: m.invoice }))
vi.mock('@/lib/billing/price-version', () => ({ holdPriceVersion: m.hold }))

import { creditTopup, topupNotes } from '@/lib/billing/topup'

beforeEach(() => {
  m.recharge.mockReset().mockResolvedValue({ ok: true, balance: 1000 })
  m.invoice.mockReset()
  m.hold.mockReset().mockResolvedValue('set-us')
})

describe('topupNotes', () => {
  it('notes the credit and its GST, and the own currency when the store pays in it', () => {
    expect(topupNotes({ id: 't1', slug: 'acme' }, 1000)).toEqual({ purpose: 'wallet_topup', tenant_id: 't1', tenant_slug: 'acme', credit_inr: '1000', gst_inr: '180' })
    expect(topupNotes({ id: 't1' }, 757.58, false, { currency: 'USD', minor: 1000, perInr: 0.0132, inrRate: 83.5 })).toEqual({
      purpose: 'wallet_topup', tenant_id: 't1', tenant_slug: '', credit_inr: '757.58', gst_inr: '0', currency: 'USD', credit_minor: '1000', per_inr: '0.0132', inr_rate: '83.5',
    })
    expect(topupNotes({ id: 't1' }, 757.58, false, { currency: 'USD', minor: 1000, perInr: 0.0132, inrRate: 83.5, setId: 'set-us' })).toMatchObject({ currency: 'USD', set_id: 'set-us' })
  })
})

describe('creditTopup', () => {
  it('credits a rupee top-up without its GST and invoices it, as before', async () => {
    await creditTopup({ tenantId: 't1', paymentId: 'pay_1', paidPaise: 118000, notes: { credit_inr: '1000', gst_inr: '180' } })
    expect(m.recharge).toHaveBeenCalledWith({ tenantId: 't1', amountInr: 1000, note: 'Razorpay top-up pay_1', externalRef: 'pay_1' })
    expect(m.invoice).toHaveBeenCalledWith(expect.objectContaining({ kind: 'wallet_topup', amountInr: 1000, externalRef: 'pay_1', pricesIncludeGst: false }))
  })

  it("adds exactly the cents asked for in the store's own currency, never more than was paid", async () => {
    const notes = { credit_inr: '757.58', gst_inr: '0', currency: 'USD', credit_minor: '1000', per_inr: '0.0132', inr_rate: '83.5' }
    await creditTopup({ tenantId: 't1', paymentId: 'pay_usd', paidPaise: 1000, notes })
    expect(m.recharge).toHaveBeenCalledWith({ tenantId: 't1', amountInr: 757.58, own: { currency: 'USD', minor: 1000 }, note: 'Razorpay top-up pay_usd', externalRef: 'pay_usd' })
    // The export invoice: $10.00, worth ₹835.00 at the made-up ₹83.50 to the dollar.
    expect(m.invoice).toHaveBeenCalledWith({
      tenantId: 't1', kind: 'wallet_topup', externalRef: 'pay_usd', sac: '998315', description: 'Jeffi wallet top-up (prepaid platform credit $10.00)',
      amountInr: 835, pricesIncludeGst: false, credited: 10, own: { currency: 'USD', amount: 10, inrRate: 83.5 },
    })
    await creditTopup({ tenantId: 't1', paymentId: 'pay_short', paidPaise: 600, notes })
    expect(m.recharge).toHaveBeenLastCalledWith(expect.objectContaining({ own: { currency: 'USD', minor: 600 } }))
  })

  it("fixes the version its order noted when the payment arrives, before crediting at that version's rate", async () => {
    const order: string[] = []
    m.hold.mockImplementation(async () => (order.push('hold'), 'set-us'))
    m.recharge.mockImplementation(async () => (order.push('credit'), { ok: true, balance: 10 }))
    const notes = { credit_inr: '757.58', gst_inr: '0', currency: 'USD', credit_minor: '1000', per_inr: '0.0132', inr_rate: '83.5', set_id: 'set-us' }
    await creditTopup({ tenantId: 't1', paymentId: 'pay_usd', paidPaise: 1000, notes })
    expect(m.hold).toHaveBeenCalledWith('t1', 'set-us')
    expect(order).toEqual(['hold', 'credit'])
  })

  it('still tries the credit when the version cannot be fixed, and logs why', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    m.hold.mockRejectedValue(new Error('db down'))
    await creditTopup({ tenantId: 't1', paymentId: 'pay_usd', paidPaise: 1000, notes: { currency: 'USD', credit_minor: '1000', set_id: 'set-us' } })
    expect(err).toHaveBeenCalledWith('[wallet] t1: version set-us not fixed: db down')
    expect(m.recharge).toHaveBeenCalled()
    err.mockRestore()
  })

  it('fixes nothing for a rupee top-up or an order made before versions were noted', async () => {
    await creditTopup({ tenantId: 't1', paymentId: 'pay_1', paidPaise: 118000, notes: { credit_inr: '1000', gst_inr: '180' } })
    await creditTopup({ tenantId: 't1', paymentId: 'pay_usd', paidPaise: 1000, notes: { currency: 'USD', credit_minor: '1000' } })
    expect(m.hold).not.toHaveBeenCalled()
  })

  it('refuses and logs a payment in another currency than its order', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = await creditTopup({ tenantId: 't1', paymentId: 'pay_x', paidPaise: 1000, currency: 'USD', notes: { credit_inr: '500', gst_inr: '90' } })
    expect(r).toEqual({ ok: false, error: 'top-up pay_x: an amount in USD where INR is due; refused, not converted' })
    expect(err).toHaveBeenCalledWith('[wallet] t1: top-up pay_x: an amount in USD where INR is due; refused, not converted')
    expect(await creditTopup({ tenantId: 't1', paymentId: 'pay_y', paidPaise: 1000, currency: 'INR', notes: { currency: 'EUR', credit_minor: '1000' } })).toMatchObject({ ok: false })
    expect(m.recharge).not.toHaveBeenCalled()
    err.mockRestore()
  })

  it('treats a rupee order noted INR as before', async () => {
    await creditTopup({ tenantId: 't1', paymentId: 'pay_2', paidPaise: 50000, notes: { credit_inr: '500', gst_inr: '0', currency: 'INR' } })
    expect(m.recharge).toHaveBeenCalledWith({ tenantId: 't1', amountInr: 500, note: 'Razorpay top-up pay_2', externalRef: 'pay_2' })
  })
})
