import { describe, it, expect, vi, beforeEach } from 'vitest'
import crypto from 'crypto'

// Paying for a store's site design in Your site: the price (half its regular price, GST included in India, a theme
// counting toward the AI's design, less the owner's coupon), one order for a second click or tab, its confirmation once, a
// payment found again on return or by the daily sweep, the build started or the theme applied at once, a double payment
// reported, and the invoice for the store (as the plan's: GST inside, SAC 998315). How a coupon's hold moves between
// orders stands on real SQL in integration-tests/api-db/design-coupon.test.ts.

vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  create: vi.fn(),
  fetch: vi.fn(),
  fetchPayments: vi.fn(),
  region: vi.fn(),
  intl: vi.fn(),
  addOrder: vi.fn(),
  setTheme: vi.fn(),
  mark: vi.fn(),
  byId: vi.fn(),
  byOwner: vi.fn(),
  start: vi.fn(),
  invoice: vi.fn(),
  byOrder: vi.fn(),
  store: vi.fn(),
  open: vi.fn(),
  promise: vi.fn(),
  apply: vi.fn(),
  notify: vi.fn(),
  fit: vi.fn(),
  hold: vi.fn(),
  couponUsed: vi.fn(),
  resting: vi.fn(),
  free: vi.fn(),
  used: vi.fn(),
  release: vi.fn(),
  draft: vi.fn(),
  storePay: vi.fn(),
}))
vi.mock('@/lib/tenant-registry', () => ({ getDraft: m.draft }))
vi.mock('@/lib/payments/razorpay', () => ({ getCentralRazorpay: async () => ({ orders: { create: m.create, fetch: m.fetch, fetchPayments: m.fetchPayments } }) }))
vi.mock('@/lib/integrations/central', () => ({ centralRazorpay: async () => ({ key_id: 'rzp_test', key_secret: 'secret' }) }))
vi.mock('@/lib/billing/platform-invoice', () => ({ issuePlatformInvoiceLater: m.invoice }))
vi.mock('@controller/lib/region/intl-billing', () => ({ intlBillingEnabled: m.intl, platformPay: m.storePay }))
vi.mock('@controller/lib/region/draft-region', () => ({ ownerDraftRegion: m.region }))
vi.mock('@controller/lib/site-studio/sessions', () => ({
  addDesignOrder: m.addOrder,
  setDesignOrderTheme: m.setTheme,
  markDesignPaid: m.mark,
  getStudioSessionById: m.byId,
  getStudioSession: m.byOwner,
  getStudioSessionByDesignOrder: m.byOrder,
  storeOfStudio: m.store,
  studiosWithOpenPayments: m.open,
  promiseFreeDesign: m.promise,
}))
vi.mock('@controller/lib/site-studio/setup', () => ({ startSavedDesign: m.start }))
vi.mock('@controller/lib/site-studio/themes', () => ({ applyTheme: m.apply }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: m.notify }))
vi.mock('@controller/lib/platform-coupons/claims', () => ({ benefitFor: m.fit, markBenefitsUsed: m.used, releaseBenefits: m.release }))
vi.mock('@controller/lib/site-studio/design-coupon', async orig => ({ ...(await orig<object>()), holdForOrder: m.hold, markCouponUsed: m.couponUsed, payByCoupon: m.free, restingHolds: m.resting }))

import {
  confirmDesignPayment,
  createDesignOrder,
  designQuote,
  designSubmitted,
  designUnpaid,
  designUnused,
  onDesignPaymentCaptured,
  reconcileDesignOrders,
  sweepDesignPayments,
  themeAllowed,
} from '@controller/lib/site-studio/design-payment'
import type { CouponBenefit } from '@controller/lib/platform-coupons/types'

const session = (over: Record<string, unknown> = {}) =>
  ({ id: 'sess-1', owner_id: 'o-1', product: 'store', direction: { id: 'd-1' }, free_used_at: null, free_promised_at: null, design_paid_at: null, design_kind: null, design_payments: [], tenant_id: null, ...over }) as any
const sign = (order: string, payment: string) => crypto.createHmac('sha256', 'secret').update(`${order}|${payment}`).digest('hex')
const themePaid = { order: 'order_t', kind: 'theme', inr: 500, gst: 76.27, at: 'x', payment: 'pay_t', paidAt: 'y' }
const openAi = (over: Record<string, unknown> = {}) => ({ order: 'order_open', kind: 'ai', inr: 1000, gst: 152.54, at: new Date().toISOString(), ...over })
const off = (percentOff: number, design = 'ai') => ({ kind: 'design', design, percentOff }) as CouponBenefit
/** The owner's coupons as claims.ts finds them: the one worth most, open or held by one of these orders (\`ref\`). */
const owns = (...list: { code: string; benefit: CouponBenefit; ref?: string }[]) =>
  m.fit.mockImplementation(async (_owner: string, worth: (b: CouponBenefit) => number, refs: string[] = []) => {
    const fits = list.filter(c => !c.ref || refs.includes(c.ref)).map(c => ({ claimId: `claim-${c.code}`, index: 0, code: c.code, benefit: c.benefit, offInr: worth(c.benefit) }))
    return fits.filter(f => f.offInr > 0).sort((a, b) => b.offInr - a.offInr)[0] ?? null
  })

beforeEach(() => {
  vi.clearAllMocks()
  m.region.mockResolvedValue({ isIndia: true })
  m.intl.mockResolvedValue(false)
  m.storePay.mockResolvedValue('india')
  m.draft.mockResolvedValue({ status: 'draft', data: {} })
  m.create.mockImplementation(async (o: { amount: number }) => ({ id: 'order_1', amount: o.amount, currency: 'INR' }))
  m.fetch.mockResolvedValue({ id: 'order_1', notes: { purpose: 'site_design', owner_id: 'o-1', session_id: 'sess-1', kind: 'ai' } })
  m.start.mockResolvedValue(true)
  m.store.mockImplementation(async (s: { tenant_id: string | null }) => s.tenant_id)
  m.open.mockResolvedValue([])
  m.apply.mockImplementation(async (s: object) => ({ ok: true, session: { ...s, status: 'ready' } }))
  m.notify.mockResolvedValue(undefined)
  m.hold.mockImplementation(async (_session: string, order: { order: string }) => order.order)
  m.couponUsed.mockResolvedValue(undefined)
  m.resting.mockResolvedValue([])
  owns()
})

describe('designQuote', () => {
  it('half its regular price, GST included in India and none abroad; a theme paid for counts toward the AI', async () => {
    expect(await designQuote('o-1', null)).toMatchObject({
      pay: 'india',
      ai: { listInr: 2000, priceInr: 1000, creditInr: 0, gstInr: 152.54, totalInr: 1000 },
      theme: { listInr: 1000, priceInr: 500, gstInr: 76.27, totalInr: 500 },
    })
    m.region.mockResolvedValue({ isIndia: false })
    expect(await designQuote('o-1', null)).toMatchObject({ pay: 'ask' })
    m.intl.mockResolvedValue(true)
    expect(await designQuote('o-1', session({ design_payments: [themePaid] }))).toMatchObject({ pay: 'card', ai: { creditInr: 500, gstInr: 0, totalInr: 500 } })
  })

  it('a coupon comes off what is left, the GST inside the rest; the one worth most where several fit', async () => {
    expect(await designQuote('o-1', null)).toMatchObject({ ai: { couponInr: null, couponCode: null }, theme: { couponInr: null, couponCode: null } })
    owns({ code: 'START50', benefit: off(50) }, { code: 'ANY20', benefit: off(20, 'any') })
    expect(await designQuote('o-1', null)).toMatchObject({
      ai: { priceInr: 1000, creditInr: 0, couponInr: 500, couponCode: 'START50', gstInr: 76.27, totalInr: 500 },
      theme: { priceInr: 500, couponInr: 100, couponCode: 'ANY20', gstInr: 61.02, totalInr: 400 },
    })
    // The theme paid for and the coupon together: nothing is left, never less than nothing.
    expect(await designQuote('o-1', session({ design_paid_at: 'x', design_kind: 'theme', design_payments: [themePaid] }))).toMatchObject({ ai: { creditInr: 500, couponInr: 500, gstInr: 0, totalInr: 0 } })
  })

  it('a coupon held by an order of this studio still counts, one held by another purchase does not', async () => {
    owns({ code: 'START50', benefit: off(50), ref: 'order_open' })
    expect(await designQuote('o-1', session({ design_payments: [openAi({ inr: 500 })] }))).toMatchObject({ ai: { couponCode: 'START50', totalInr: 500 } })
    expect(await designQuote('o-1', session({ design_payments: [openAi({ order: 'order_x' })] }))).toMatchObject({ ai: { couponCode: null, totalInr: 1000 } })
  })

  it('a coupon waits while online payment is off, and is not looked for where nothing is left to pay', async () => {
    owns({ code: 'START50', benefit: off(50, 'any') })
    m.region.mockResolvedValue({ isIndia: false })
    expect(await designQuote('o-1', null)).toMatchObject({ pay: 'ask', ai: { couponInr: null, totalInr: 1000 } })
    m.region.mockResolvedValue({ isIndia: true })
    await designQuote('o-1', session({ design_paid_at: 'x', design_kind: 'ai' }))
    await designQuote('o-1', session({ free_promised_at: 'x' }))
    expect(m.fit).not.toHaveBeenCalled()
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

describe('designUnpaid', () => {
  const chose = (mode?: string) => m.draft.mockResolvedValue({ data: { site: mode ? { mode } : {} } })

  it('a theme or the AI chosen with nothing paid, promised or begun, while it can be paid here', async () => {
    m.byOwner.mockResolvedValue(session())
    for (const mode of ['theme', 'ai']) {
      chose(mode)
      expect(await designUnpaid('o-1')).toBe(true)
    }
    m.byOwner.mockResolvedValue(null)
    expect(await designUnpaid('o-1')).toBe(true)
  })

  it('never for our standard design, chosen or with no choice, nor without a draft', async () => {
    for (const mode of ['self', undefined]) {
      chose(mode)
      expect(await designUnpaid('o-1')).toBe(false)
    }
    m.draft.mockResolvedValue(null)
    expect(await designUnpaid('o-1')).toBe(false)
    expect(m.byOwner).not.toHaveBeenCalled()
  })

  it('not once paid for (a theme paid for covers only a theme), promised, begun, made or building', async () => {
    chose('theme')
    for (const over of [{ design_paid_at: 'x', design_kind: 'theme' }, { design_paid_at: 'x', design_kind: 'ai' }, { free_promised_at: 'x' }, { free_used_at: 'x' }, { status: 'building' }, { pages: { 'store:home': {} } }]) {
      m.byOwner.mockResolvedValue(session(over))
      expect(await designUnpaid('o-1')).toBe(false)
    }
    chose('ai')
    m.byOwner.mockResolvedValue(session({ design_paid_at: 'x', design_kind: 'theme' }))
    expect(await designUnpaid('o-1')).toBe(true)
  })

  it('not from abroad while online payment there is off', async () => {
    chose('ai')
    m.byOwner.mockResolvedValue(session())
    m.region.mockResolvedValue({ isIndia: false })
    expect(await designUnpaid('o-1')).toBe(false)
    m.intl.mockResolvedValue(true)
    expect(await designUnpaid('o-1')).toBe(true)
  })

  it('as the application says, whatever country the draft still holds', async () => {
    chose('ai')
    m.byOwner.mockResolvedValue(session())
    expect(await designUnpaid('o-1', true)).toBe(false)
    m.region.mockResolvedValue({ isIndia: false })
    expect(await designUnpaid('o-1', false)).toBe(true)
    expect(m.region).not.toHaveBeenCalled()
  })

  it('never when the earlier store’s site comes back with its data', async () => {
    m.byOwner.mockResolvedValue(session())
    for (const back of [{ restorePreviousData: true }, { restore: { database: true, media: false } }]) {
      m.draft.mockResolvedValue({ data: { site: { mode: 'ai' }, ...back } })
      expect(await designUnpaid('o-1')).toBe(false)
    }
    m.draft.mockResolvedValue({ data: { site: { mode: 'ai' }, restore: { database: false, media: true } } })
    expect(await designUnpaid('o-1')).toBe(true)
  })
})

describe('designUnused', () => {
  const paid = { design_paid_at: 'x', design_kind: 'theme' }

  it('a paid design left for our standard one, or for the site that comes back with the store’s data', async () => {
    m.byOwner.mockResolvedValue(session(paid))
    for (const data of [{ site: { mode: 'self', skip: true } }, { site: { mode: 'theme' }, restorePreviousData: true }]) {
      m.draft.mockResolvedValue({ data })
      expect(await designUnused('o-1')).toBe(true)
    }
    for (const site of [{ mode: 'theme' }, { mode: 'ai' }, {}]) {
      m.draft.mockResolvedValue({ data: { site } })
      expect(await designUnused('o-1')).toBe(false)
    }
  })

  it('nothing paid for, or in a store already: nothing to ask', async () => {
    m.draft.mockResolvedValue({ data: { site: { mode: 'self' } } })
    for (const s of [null, session(), session({ free_promised_at: 'x' }), session({ ...paid, installed_at: 'x' })]) {
      m.byOwner.mockResolvedValue(s)
      expect(await designUnused('o-1')).toBe(false)
    }
  })
})

describe('createDesignOrder', () => {
  it('orders the total in paise with the session in its notes, and records it before checkout', async () => {
    const r = await createDesignOrder('o-1', session(), 'ai')
    expect(r).toEqual({ ok: true, orderId: 'order_1', amount: 100000, currency: 'INR', keyId: 'rzp_test' })
    expect(m.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 100000, currency: 'INR', notes: expect.objectContaining({ purpose: 'site_design', owner_id: 'o-1', session_id: 'sess-1', kind: 'ai', price_inr: '1000', gst_inr: '152.54' }) }))
    expect(m.addOrder).toHaveBeenCalledWith('sess-1', expect.objectContaining({ order: 'order_1', kind: 'ai', inr: 1000, gst: 152.54 }))
  })

  it('a second click or tab gets the order already open, never a second one', async () => {
    m.fetch.mockResolvedValue({ id: 'order_open', status: 'attempted' })
    expect(await createDesignOrder('o-1', session({ design_payments: [openAi()] }), 'ai')).toEqual({ ok: true, orderId: 'order_open', amount: 100000, currency: 'INR', keyId: 'rzp_test' })
    expect(m.create).not.toHaveBeenCalled()
    expect(m.addOrder).not.toHaveBeenCalled()
  })

  it('an open order handed out again for another theme buys that one', async () => {
    m.fetch.mockResolvedValue({ id: 'order_open', status: 'created' })
    const s = session({ design_payments: [openAi({ kind: 'theme', theme: 'minimalist.ocean', inr: 500, gst: 76.27 })] })
    expect(await createDesignOrder('o-1', s, 'theme', 'minimalist.ocean')).toMatchObject({ ok: true, orderId: 'order_open' })
    expect(m.setTheme).not.toHaveBeenCalled()
    expect(await createDesignOrder('o-1', s, 'theme', 'glass.mint')).toMatchObject({ ok: true, orderId: 'order_open' })
    expect(m.setTheme).toHaveBeenCalledWith('sess-1', 'order_open', 'glass.mint')
    expect(m.create).not.toHaveBeenCalled()
  })

  it('an open order already paid is settled instead of paid again', async () => {
    const paid = session({ design_paid_at: 'now', design_kind: 'ai', design_payments: [openAi({ payment: 'pay_9', paidAt: 'now' })] })
    m.fetch.mockResolvedValue({ id: 'order_open', status: 'paid' })
    m.fetchPayments.mockResolvedValue({ items: [{ id: 'pay_8', status: 'failed' }, { id: 'pay_9', status: 'captured' }] })
    m.mark.mockResolvedValue(paid)
    m.byId.mockResolvedValue({ ...paid, status: 'building' })
    expect(await createDesignOrder('o-1', session({ design_payments: [openAi()] }), 'ai')).toMatchObject({ ok: false, code: 'paid' })
    expect(m.mark).toHaveBeenCalledWith('sess-1', 'order_open', 'pay_9')
    expect(m.start).toHaveBeenCalledWith(paid)
    expect(m.create).not.toHaveBeenCalled()
  })

  it('an open order at another price, or older than a day, is not reused', async () => {
    await createDesignOrder('o-1', session({ design_payments: [openAi({ inr: 1180 })] }), 'ai')
    await createDesignOrder('o-1', session({ design_payments: [openAi({ at: '2020-01-01T00:00:00Z' })] }), 'ai')
    expect(m.create).toHaveBeenCalledTimes(2)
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

  it('refuses a payment nothing would come of: the application sent from another tab, or the earlier site coming back', async () => {
    m.draft.mockResolvedValue({ status: 'submitted', data: { site: { mode: 'ai' } } })
    expect(await createDesignOrder('o-1', session(), 'ai')).toMatchObject({ ok: false, status: 409, code: 'submitted' })
    m.draft.mockResolvedValue({ status: 'draft', data: { site: { mode: 'ai' }, restorePreviousData: true } })
    expect(await createDesignOrder('o-1', session(), 'ai')).toMatchObject({ ok: false, status: 409, code: 'restored' })
    expect(m.create).not.toHaveBeenCalled()
  })

  const start50 = { claimId: 'claim-START50', index: 0, code: 'START50', inr: 500 }

  it('a coupon is held for the order before it is handed out, and stands on it', async () => {
    owns({ code: 'START50', benefit: off(50) })
    expect(await createDesignOrder('o-1', session(), 'ai')).toMatchObject({ ok: true, orderId: 'order_1', amount: 50000 })
    expect(m.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 50000, notes: expect.objectContaining({ price_inr: '500', gst_inr: '76.27', coupon: 'START50', coupon_inr: '500' }) }))
    expect(m.hold).toHaveBeenCalledWith('sess-1', expect.objectContaining({ order: 'order_1', kind: 'ai', inr: 500, gst: 76.27, coupon: start50 }), expect.objectContaining({ claimId: 'claim-START50', offInr: 500 }))
    // Recorded with the hold, not beside it.
    expect(m.addOrder).not.toHaveBeenCalled()
  })

  it('never hands out an order the coupon could not be held for, and gives the one another tab opened meanwhile', async () => {
    owns({ code: 'START50', benefit: off(50) })
    m.byId.mockResolvedValue(session())
    m.hold.mockResolvedValue(null)
    expect(await createDesignOrder('o-1', session(), 'ai')).toMatchObject({ ok: false, status: 409, code: 'price_changed' })
    m.hold.mockResolvedValue('order_tab2')
    expect(await createDesignOrder('o-1', session(), 'ai')).toMatchObject({ ok: true, orderId: 'order_tab2', amount: 50000 })
  })

  it('an open order is paid again only at the price and with the coupon of now', async () => {
    m.fetch.mockResolvedValue({ status: 'created' })
    m.byId.mockResolvedValue(session())
    owns({ code: 'START50', benefit: off(50), ref: 'order_open' })
    const held = openAi({ inr: 500, coupon: start50 })
    expect(await createDesignOrder('o-1', session({ design_payments: [held] }), 'ai')).toMatchObject({ ok: true, orderId: 'order_open', amount: 50000 })
    expect(m.hold).toHaveBeenCalledWith('sess-1', held, expect.objectContaining({ claimId: 'claim-START50' }))
    expect(m.create).not.toHaveBeenCalled()
    // Used in another tab since.
    m.hold.mockResolvedValue(null)
    expect(await createDesignOrder('o-1', session({ design_payments: [held] }), 'ai')).toMatchObject({ ok: false, code: 'price_changed' })
    m.hold.mockResolvedValue('order_1')
    // A coupon taken since the full price was ordered; one gone since; another one worth as much.
    owns({ code: 'START50', benefit: off(50) })
    await createDesignOrder('o-1', session({ design_payments: [openAi()] }), 'ai')
    owns()
    await createDesignOrder('o-1', session({ design_payments: [held] }), 'ai')
    owns({ code: 'OTHER50', benefit: off(50) })
    await createDesignOrder('o-1', session({ design_payments: [held] }), 'ai')
    expect(m.create.mock.calls.map(c => c[0].amount)).toEqual([50000, 100000, 50000])
  })

  it('free with a coupon, the design is paid for without Razorpay and its build starts, with no invoice', async () => {
    owns({ code: 'FREE', benefit: off(100, 'any') })
    m.store.mockResolvedValue('t-1')
    m.free.mockImplementation(async (_id: string, entry: { order: string; kind: string }) =>
      session({ design_paid_at: 'now', design_kind: entry.kind, design_payments: [{ ...entry, payment: entry.order, paidAt: 'now', spent: 0 }] })
    )
    m.byId.mockResolvedValue(session({ status: 'building' }))
    expect(await createDesignOrder('o-1', session(), 'ai', undefined, 0)).toMatchObject({ ok: true, session: { status: 'building' } })
    expect(m.free).toHaveBeenCalledWith(
      'sess-1',
      expect.objectContaining({ order: 'coupon:claim-FREE:0', kind: 'ai', inr: 0, gst: 0, coupon: { claimId: 'claim-FREE', index: 0, code: 'FREE', inr: 1000 } }),
      expect.objectContaining({ offInr: 1000 })
    )
    expect(m.start).toHaveBeenCalledTimes(1)
    m.apply.mockImplementation(async (s: object) => ({ ok: true, session: { ...s, pages: { 'store:home': {} } } }))
    expect(await createDesignOrder('o-1', session(), 'theme', 'minimalist.ocean', 0)).toMatchObject({ ok: true, session: { design_kind: 'theme', pages: { 'store:home': {} } } })
    expect(m.apply).toHaveBeenCalledWith(expect.objectContaining({ id: 'sess-1' }), 'minimalist.ocean')
    for (const none of [m.create, m.addOrder, m.hold, m.mark, m.invoice, m.notify]) expect(none).not.toHaveBeenCalled()
  })

  it('a second click on the free design finds it paid for; a coupon gone elsewhere is a changed price', async () => {
    owns({ code: 'FREE', benefit: off(100) })
    m.free.mockResolvedValue(null)
    m.byId.mockResolvedValue(session({ design_paid_at: 'now', design_kind: 'ai' }))
    expect(await createDesignOrder('o-1', session(), 'ai', undefined, 0)).toMatchObject({ ok: false, code: 'paid' })
    m.byId.mockResolvedValue(session())
    expect(await createDesignOrder('o-1', session(), 'ai', undefined, 0)).toMatchObject({ ok: false, code: 'price_changed' })
    expect(m.start).not.toHaveBeenCalled()
    // A page from before coupons names no total: it asks again before a coupon is used up.
    m.free.mockClear()
    expect(await createDesignOrder('o-1', session(), 'ai')).toMatchObject({ ok: false, code: 'price_changed' })
    expect(m.free).not.toHaveBeenCalled()
  })

  it('orders only the total the owner was shown', async () => {
    owns({ code: 'START50', benefit: off(50) })
    expect(await createDesignOrder('o-1', session(), 'ai', undefined, 1000)).toMatchObject({ ok: false, status: 409, code: 'price_changed' })
    expect(m.create).not.toHaveBeenCalled()
    expect(await createDesignOrder('o-1', session(), 'ai', undefined, 500)).toMatchObject({ ok: true, amount: 50000 })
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
    const paid = session({ design_paid_at: 'now', design_kind: 'ai', design_payments: [{ order: 'order_1', kind: 'ai', inr: 1000, gst: 152.54, at: 'x', payment: 'pay_1', paidAt: 'now' }] })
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

  it('the payment uses the coupon it was priced with, on any confirmation, and the build starts whatever becomes of that', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const paid = session({ design_paid_at: 'now', design_kind: 'ai', design_payments: [openAi({ order: 'order_1', inr: 500, payment: 'pay_1', paidAt: 'now', coupon: { claimId: 'c-1', index: 0, code: 'START50', inr: 500 } })] })
    m.mark.mockResolvedValue(paid)
    m.byId.mockResolvedValue({ ...paid, status: 'building' })
    m.couponUsed.mockRejectedValueOnce(new Error('db away'))
    expect(await confirmDesignPayment('o-1', session(), p)).toMatchObject({ ok: true, session: { status: 'building' } })
    expect(m.couponUsed).toHaveBeenLastCalledWith(paid, 'order_1')
    expect(m.notify).not.toHaveBeenCalled()
    // The webhook after it: marked before, the coupon is used now.
    m.mark.mockResolvedValue(null)
    m.byId.mockResolvedValue(paid)
    await confirmDesignPayment('o-1', session(), p)
    expect(m.couponUsed).toHaveBeenCalledTimes(2)
    expect(m.start).toHaveBeenCalledTimes(1)
  })

  const paidTheme = (over: Record<string, unknown> = {}) =>
    session({ design_paid_at: 'now', design_kind: 'theme', pages: {}, design_payments: [{ ...themePaid, order: 'order_1', payment: 'pay_1', theme: 'minimalist.mono-ink' }], ...over })

  it('a theme starts no build; the invoice goes out at once when the owner has applied for the store', async () => {
    m.store.mockResolvedValue('t-1')
    m.mark.mockResolvedValue(paidTheme())
    await confirmDesignPayment('o-1', session(), p)
    expect(m.start).not.toHaveBeenCalled()
    expect(m.invoice).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 't-1', kind: 'site_design', externalRef: 'pay_1', sac: '998315', amountInr: 500, pricesIncludeGst: true }))
    expect(m.notify).not.toHaveBeenCalled()
  })

  it('a theme paid for is applied by the payment itself, never over a site that stands', async () => {
    m.mark.mockResolvedValue(paidTheme())
    expect(await confirmDesignPayment('o-1', session(), p)).toMatchObject({ ok: true, session: { status: 'ready' } })
    expect(m.apply).toHaveBeenCalledWith(paidTheme(), 'minimalist.mono-ink')
    m.apply.mockClear()
    m.mark.mockResolvedValue(paidTheme({ pages: { 'store:home': {} } }))
    await confirmDesignPayment('o-1', session(), p)
    expect(m.apply).not.toHaveBeenCalled()
  })

  it('keeps the payment when the theme could not be applied', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    m.mark.mockResolvedValue(paidTheme())
    m.apply.mockRejectedValue(new Error('no template'))
    expect(await confirmDesignPayment('o-1', session(), p)).toMatchObject({ ok: true, session: { design_kind: 'theme' } })
  })

  it('tells staff what to refund when a theme and the AI’s design were both paid in full', async () => {
    const ai = { order: 'order_1', kind: 'ai', inr: 1000, gst: 152.54, at: 'x', payment: 'pay_1', paidAt: 'now' }
    m.byId.mockResolvedValue(session())
    m.mark.mockResolvedValue(session({ design_paid_at: 'now', design_kind: 'ai', design_payments: [themePaid, ai] }))
    await confirmDesignPayment('o-1', session(), p)
    expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ type: 'site_design_overpaid', category: 'finance', entityId: 'pay_1', title: expect.stringContaining('500') }))
    m.notify.mockClear()
    // The theme counted toward the AI's design: nothing over.
    m.mark.mockResolvedValue(session({ design_paid_at: 'now', design_kind: 'ai', design_payments: [themePaid, { ...ai, inr: 500, gst: 76.27 }] }))
    await confirmDesignPayment('o-1', session(), p)
    expect(m.notify).not.toHaveBeenCalled()
  })

  it('what was owed is the price less the coupon: the full price paid beside it goes back', async () => {
    m.byId.mockResolvedValue(session())
    const ai = (order: string, payment: string, inr: number, off = 0) =>
      openAi({ order, payment, inr, paidAt: 'now', ...(off ? { coupon: { claimId: 'c-1', index: 0, code: 'START50', inr: off } } : {}) })
    const settle = async (...design_payments: object[]) => {
      m.notify.mockClear()
      m.mark.mockResolvedValue(session({ design_paid_at: 'now', design_kind: 'ai', design_payments }))
      await confirmDesignPayment('o-1', session(), p)
      return m.notify.mock.calls[0]?.[0]
    }
    expect(await settle(ai('order_1', 'pay_1', 500, 500))).toBeUndefined()
    // The theme paid for first, the coupon on what was left.
    expect(await settle(themePaid, ai('order_1', 'pay_1', 300, 200))).toBeUndefined()
    // The same design paid for in two tabs, both with the coupon: this payment goes back.
    expect(await settle(ai('order_0', 'pay_0', 500, 500), ai('order_1', 'pay_1', 500, 500))).toMatchObject({ entityId: 'pay_1', title: expect.stringContaining('₹500'), message: expect.stringContaining('START50') })
    // Free with a coupon, and the full price paid in a tab left open: all of it goes back.
    expect(await settle(ai('coupon:c-1:0', 'coupon:c-1:0', 0, 1000), ai('order_1', 'pay_1', 1000))).toMatchObject({ entityId: 'pay_1', title: expect.stringContaining('₹1,000') })
    // An order at the full price paid before the coupon's: the full one goes back.
    expect(await settle(ai('order_0', 'pay_0', 1000), ai('order_1', 'pay_1', 500, 500))).toMatchObject({ entityId: 'pay_0', link: expect.stringContaining('pay_0'), title: expect.stringContaining('₹1,000') })
  })
})

describe('reconcileDesignOrders', () => {
  it('settles an open order Razorpay holds a captured payment for (paid with the tab closed)', async () => {
    const back = session({ design_paid_at: 'now', design_kind: 'ai', status: 'building' })
    m.fetch.mockResolvedValue({ id: 'order_open', status: 'paid' })
    m.fetchPayments.mockResolvedValue({ items: [{ id: 'pay_3', status: 'captured' }] })
    m.mark.mockResolvedValue(session({ design_paid_at: 'now', design_kind: 'ai', design_payments: [openAi({ payment: 'pay_3', paidAt: 'now' })] }))
    m.byId.mockResolvedValue(back)
    expect(await reconcileDesignOrders(session({ design_payments: [openAi()] }))).toBe(back)
    expect(m.mark).toHaveBeenCalledWith('sess-1', 'order_open', 'pay_3')
  })

  it('leaves an order not paid yet, and asks nothing once the AI’s design is paid', async () => {
    m.fetch.mockResolvedValue({ id: 'order_open', status: 'attempted' })
    expect(await reconcileDesignOrders(session({ design_payments: [openAi()] }))).toBeNull()
    expect(m.mark).not.toHaveBeenCalled()
    m.fetch.mockClear()
    expect(await reconcileDesignOrders(session({ design_paid_at: 'x', design_kind: 'ai', design_payments: [openAi({ kind: 'theme' })] }))).toBeNull()
    expect(m.fetch).not.toHaveBeenCalled()
  })
})

describe('the webhook and the invoice', () => {
  it('the webhook settles a payment by its design order; the payment\'s notes decide nothing', async () => {
    m.byOrder.mockResolvedValue(null)
    const forged = { id: 'pay_1', order_id: 'order_x', notes: { purpose: 'site_design', session_id: 'sess-1' } }
    expect(await onDesignPaymentCaptured(forged)).toBe(false)
    expect(await onDesignPaymentCaptured({ id: 'pay_1' })).toBe(false)
    expect(m.mark).not.toHaveBeenCalled()
    m.byOrder.mockResolvedValue(session())
    m.mark.mockResolvedValue(null)
    expect(await onDesignPaymentCaptured({ id: 'pay_1', order_id: 'order_1' })).toBe(true)
    expect(m.byOrder).toHaveBeenLastCalledWith('order_1')
    expect(m.mark).toHaveBeenCalledWith('sess-1', 'order_1', 'pay_1')
  })

  it('submission invoices each paid design for the new store, never an unpaid order', async () => {
    m.byOwner.mockResolvedValue(session({ design_paid_at: 'x', design_kind: 'theme', design_payments: [themePaid, { order: 'order_2', kind: 'ai', inr: 500, gst: 76.27, at: 'x' }] }))
    await designSubmitted('o-1', 't-9')
    expect(m.invoice).toHaveBeenCalledTimes(1)
    expect(m.invoice).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 't-9', externalRef: 'pay_t', description: 'Ready-made site theme' }))
    expect(m.promise).not.toHaveBeenCalled()
    // With a coupon: what was really paid, and the coupon's code.
    m.byOwner.mockResolvedValue(
      session({ design_paid_at: 'x', design_kind: 'ai', design_payments: [openAi({ order: 'order_1', payment: 'pay_1', paidAt: 'x', inr: 500, coupon: { claimId: 'c-1', index: 0, code: 'START50', inr: 500 } })] })
    )
    await designSubmitted('o-1', 't-9')
    expect(m.invoice).toHaveBeenLastCalledWith(expect.objectContaining({ externalRef: 'pay_1', amountInr: 500, description: 'AI site design (coupon START50)' }))
  })

  it('submission from abroad keeps the design free while the store cannot pay online, and only then', async () => {
    m.byOwner.mockResolvedValue(session())
    await designSubmitted('o-1', 't-9')
    expect(m.promise).not.toHaveBeenCalled()
    m.storePay.mockResolvedValue('ask')
    await designSubmitted('o-1', 't-9')
    expect(m.storePay).toHaveBeenCalledWith('t-9')
    expect(m.promise).toHaveBeenCalledWith('sess-1')
    m.promise.mockClear()
    m.storePay.mockResolvedValue('card')
    await designSubmitted('o-1', 't-9')
    m.byOwner.mockResolvedValue(null)
    await designSubmitted('o-1', 't-9')
    expect(m.promise).not.toHaveBeenCalled()
  })
})

describe('sweepDesignPayments', () => {
  it('settles what Razorpay took and nobody confirmed, and sends the invoices still owed', async () => {
    m.open.mockResolvedValue([
      session({ design_payments: [openAi({ order: 'order_paid' }), openAi({ order: 'order_old', at: '2020-01-01T00:00:00Z' })] }),
      session({ id: 'sess-2', tenant_id: 't-2', design_paid_at: 'x', design_kind: 'theme', design_payments: [themePaid] }),
    ])
    m.fetch.mockImplementation(async (id: string) => ({ id, status: 'paid' }))
    m.fetchPayments.mockResolvedValue({ items: [{ id: 'pay_7', status: 'captured' }] })
    m.mark.mockResolvedValue(session({ design_paid_at: 'now', design_kind: 'ai', design_payments: [openAi({ order: 'order_paid', payment: 'pay_7', paidAt: 'now' })] }))
    m.byId.mockResolvedValue(session({ status: 'building' }))
    expect(await sweepDesignPayments()).toBe(1)
    expect(m.fetch.mock.calls.map(c => c[0])).toEqual(['order_paid'])
    expect(m.mark).toHaveBeenCalledWith('sess-1', 'order_paid', 'pay_7')
    expect(m.invoice).toHaveBeenCalledTimes(1)
    expect(m.invoice).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 't-2', externalRef: 'pay_t' }))
  })

  it('a coupon an order held for a week without a payment is the owner’s again, once Razorpay says it was not paid', async () => {
    const hold = (order: string, over: object = {}) => ({ order, sessionId: 'sess-1', paid: false, ...over })
    m.resting.mockResolvedValue([hold('order_marked', { paid: true }), hold('order_left'), hold('order_away'), hold('order_unknown'), hold('order_late'), hold('order_gone', { sessionId: null })])
    m.fetch.mockImplementation(async (id: string) => {
      if (id === 'order_away') throw new Error('socket hang up')
      if (id === 'order_unknown') throw { statusCode: 400, error: { description: 'The id provided does not exist' } }
      return { id, status: id === 'order_late' ? 'paid' : 'created' }
    })
    m.fetchPayments.mockResolvedValue({ items: [{ id: 'pay_late', status: 'captured' }] })
    m.mark.mockResolvedValue(session({ design_paid_at: 'now', design_kind: 'ai', design_payments: [openAi({ order: 'order_late', payment: 'pay_late' })] }))
    m.byId.mockResolvedValue(session({ status: 'building' }))
    expect(await sweepDesignPayments()).toBe(1)
    expect(m.used.mock.calls).toEqual([['order_marked']])
    expect(m.release.mock.calls).toEqual([['order_left'], ['order_unknown'], ['order_gone']])
    expect(m.mark).toHaveBeenCalledWith('sess-1', 'order_late', 'pay_late')
  })
})
