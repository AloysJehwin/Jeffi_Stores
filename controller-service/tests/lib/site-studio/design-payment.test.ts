import { describe, it, expect, vi, beforeEach } from 'vitest'
import crypto from 'crypto'

// Paying for a store's site design in Your site: the price (half its worth, GST on top in India, a theme counting
// toward the AI's design), the order, its confirmation once, the build started at once, and the invoice for the store.

vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  create: vi.fn(),
  fetch: vi.fn(),
  region: vi.fn(),
  intl: vi.fn(),
  addOrder: vi.fn(),
  mark: vi.fn(),
  byId: vi.fn(),
  byOwner: vi.fn(),
  start: vi.fn(),
  invoice: vi.fn(),
}))
vi.mock('@/lib/payments/razorpay', () => ({ getCentralRazorpay: async () => ({ orders: { create: m.create, fetch: m.fetch } }) }))
vi.mock('@/lib/integrations/central', () => ({ centralRazorpay: async () => ({ key_id: 'rzp_test', key_secret: 'secret' }) }))
vi.mock('@/lib/billing/platform-invoice', () => ({ issuePlatformInvoiceLater: m.invoice }))
vi.mock('@controller/lib/region/intl-billing', () => ({ intlBillingEnabled: m.intl }))
vi.mock('@controller/lib/region/draft-region', () => ({ ownerDraftRegion: m.region }))
vi.mock('@controller/lib/site-studio/sessions', () => ({ addDesignOrder: m.addOrder, markDesignPaid: m.mark, getStudioSessionById: m.byId, getStudioSession: m.byOwner }))
vi.mock('@controller/lib/site-studio/setup', () => ({ startSavedDesign: m.start }))

import { confirmDesignPayment, createDesignOrder, designQuote, invoiceStoreDesign, onDesignPaymentCaptured, themeAllowed } from '@controller/lib/site-studio/design-payment'

const session = (over: Record<string, unknown> = {}) =>
  ({ id: 'sess-1', owner_id: 'o-1', product: 'store', direction: { id: 'd-1' }, free_used_at: null, free_promised_at: null, design_paid_at: null, design_kind: null, design_payments: [], tenant_id: null, ...over }) as any
const sign = (order: string, payment: string) => crypto.createHmac('sha256', 'secret').update(`${order}|${payment}`).digest('hex')
const themePaid = { order: 'order_t', kind: 'theme', inr: 500, gst: 90, at: 'x', payment: 'pay_t', paidAt: 'y' }

beforeEach(() => {
  vi.clearAllMocks()
  m.region.mockResolvedValue({ isIndia: true })
  m.intl.mockResolvedValue(false)
  m.create.mockImplementation(async (o: { amount: number }) => ({ id: 'order_1', amount: o.amount, currency: 'INR' }))
  m.fetch.mockResolvedValue({ id: 'order_1', notes: { purpose: 'site_design', owner_id: 'o-1', session_id: 'sess-1', kind: 'ai' } })
  m.start.mockResolvedValue(true)
})

describe('designQuote', () => {
  it('half its worth, with GST on top in India and none abroad; a theme paid for counts toward the AI', async () => {
    expect(await designQuote('o-1', null)).toMatchObject({
      pay: 'india',
      ai: { listInr: 2000, priceInr: 1000, creditInr: 0, gstInr: 180, totalInr: 1180 },
      theme: { listInr: 1000, priceInr: 500, gstInr: 90, totalInr: 590 },
    })
    m.region.mockResolvedValue({ isIndia: false })
    expect(await designQuote('o-1', null)).toMatchObject({ pay: 'ask' })
    m.intl.mockResolvedValue(true)
    expect(await designQuote('o-1', session({ design_payments: [themePaid] }))).toMatchObject({ pay: 'card', ai: { creditInr: 500, gstInr: 0, totalInr: 500 } })
  })
})

describe('themeAllowed', () => {
  it('once paid for, promised free, used before, or from abroad without online payment', async () => {
    expect(await themeAllowed('o-1', session())).toBe(false)
    expect(await themeAllowed('o-1', session({ design_paid_at: 'x', design_kind: 'ai' }))).toBe(true)
    expect(await themeAllowed('o-1', session({ free_promised_at: 'x' }))).toBe(true)
    expect(await themeAllowed('o-1', session({ free_used_at: 'x' }))).toBe(true)
    m.region.mockResolvedValue({ isIndia: false })
    expect(await themeAllowed('o-1', session())).toBe(true)
  })
})

describe('createDesignOrder', () => {
  it('orders the total in paise with the session in its notes, and records it before checkout', async () => {
    const r = await createDesignOrder('o-1', session(), 'ai')
    expect(r).toEqual({ ok: true, orderId: 'order_1', amount: 118000, currency: 'INR', keyId: 'rzp_test' })
    expect(m.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 118000, currency: 'INR', notes: expect.objectContaining({ purpose: 'site_design', owner_id: 'o-1', session_id: 'sess-1', kind: 'ai', price_inr: '1000', gst_inr: '180' }) }))
    expect(m.addOrder).toHaveBeenCalledWith('sess-1', expect.objectContaining({ order: 'order_1', kind: 'ai', inr: 1000, gst: 180 }))
  })

  it('refuses what is paid, promised free, not ready, or not payable online', async () => {
    expect(await createDesignOrder('o-1', session({ design_paid_at: 'x', design_kind: 'ai' }), 'theme')).toMatchObject({ ok: false, code: 'paid' })
    expect(await createDesignOrder('o-1', session({ design_paid_at: 'x', design_kind: 'theme' }), 'theme')).toMatchObject({ ok: false, code: 'paid' })
    expect(await createDesignOrder('o-1', session({ free_promised_at: 'x' }), 'ai')).toMatchObject({ ok: false, code: 'promised' })
    expect(await createDesignOrder('o-1', session({ direction: null }), 'ai')).toMatchObject({ ok: false, code: 'not_ready' })
    m.region.mockResolvedValue({ isIndia: false })
    expect(await createDesignOrder('o-1', session(), 'ai')).toMatchObject({ ok: false, code: 'pay_offline' })
    expect(m.create).not.toHaveBeenCalled()
  })
})

describe('confirmDesignPayment', () => {
  const p = { orderId: 'order_1', paymentId: 'pay_1', signature: sign('order_1', 'pay_1') }

  it('refuses a bad signature, or an order made for another owner or session', async () => {
    expect(await confirmDesignPayment('o-1', session(), { ...p, signature: 'f'.repeat(64) })).toMatchObject({ ok: false, code: 'bad_signature' })
    m.fetch.mockResolvedValue({ notes: { purpose: 'site_design', owner_id: 'o-2', session_id: 'sess-1' } })
    expect(await confirmDesignPayment('o-1', session(), p)).toMatchObject({ ok: false, code: 'not_yours' })
    expect(m.mark).not.toHaveBeenCalled()
  })

  it('marks it paid and starts the AI’s build at once', async () => {
    const paid = session({ design_paid_at: 'now', design_kind: 'ai', design_payments: [{ order: 'order_1', kind: 'ai', inr: 1000, gst: 180, at: 'x', payment: 'pay_1', paidAt: 'now' }] })
    m.mark.mockResolvedValue(paid)
    m.byId.mockResolvedValue({ ...paid, status: 'building' })
    expect(await confirmDesignPayment('o-1', session(), p)).toMatchObject({ ok: true, session: { status: 'building' } })
    expect(m.mark).toHaveBeenCalledWith('sess-1', 'order_1', 'pay_1')
    expect(m.start).toHaveBeenCalledWith(paid)
    expect(m.invoice).not.toHaveBeenCalled()
  })

  it('a second confirmation of the same payment starts nothing', async () => {
    m.mark.mockResolvedValue(null)
    m.byId.mockResolvedValue(session({ design_paid_at: 'now', design_kind: 'ai' }))
    expect(await confirmDesignPayment('o-1', session(), p)).toMatchObject({ ok: true })
    expect(m.start).not.toHaveBeenCalled()
  })

  it('a theme starts no build; the invoice goes out at once when the store is bound', async () => {
    m.fetch.mockResolvedValue({ notes: { purpose: 'site_design', owner_id: 'o-1', session_id: 'sess-1', kind: 'theme' } })
    m.mark.mockResolvedValue(session({ tenant_id: 't-1', design_paid_at: 'now', design_kind: 'theme', design_payments: [{ ...themePaid, order: 'order_1', payment: 'pay_1' }] }))
    await confirmDesignPayment('o-1', session(), p)
    expect(m.start).not.toHaveBeenCalled()
    expect(m.invoice).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 't-1', kind: 'site_design', externalRef: 'pay_1', amountInr: 500, pricesIncludeGst: false }))
  })
})

describe('the webhook and the invoice', () => {
  it('the webhook settles only a design payment', async () => {
    expect(await onDesignPaymentCaptured({ id: 'pay_1', order_id: 'order_1', notes: { purpose: 'wallet_topup' } })).toBe(false)
    m.mark.mockResolvedValue(null)
    expect(await onDesignPaymentCaptured({ id: 'pay_1', order_id: 'order_1', notes: { purpose: 'site_design', session_id: 'sess-1' } })).toBe(true)
    expect(m.mark).toHaveBeenCalledWith('sess-1', 'order_1', 'pay_1')
  })

  it('submission invoices each paid design for the new store, never an unpaid order', async () => {
    m.byOwner.mockResolvedValue(session({ design_payments: [themePaid, { order: 'order_2', kind: 'ai', inr: 500, gst: 90, at: 'x' }] }))
    await invoiceStoreDesign('o-1', 't-9')
    expect(m.invoice).toHaveBeenCalledTimes(1)
    expect(m.invoice).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 't-9', externalRef: 'pay_t', description: 'Ready-made site theme' }))
  })
})
