// @vitest-environment node
//
// A coupon on a store's site design, against real SQL: held by the order whose checkout opens, moved to a newer one, used
// by the one that is paid (once, whoever confirms it), and the owner's again when nobody pays. The Razorpay SDK is a fake;
// the AI's build, the theme, the invoice and the staff's bell are stubbed.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'
import type { CouponBenefit } from '@controller/lib/platform-coupons/types'

const m = vi.hoisted(() => {
  const orders = new Map<string, any>()
  return {
    orders,
    rzp: {
      orders: {
        create: vi.fn(async (o: any) => {
          const id = `order_${Math.random().toString(36).slice(2, 12)}`
          orders.set(id, { ...o, id, status: 'created' })
          return orders.get(id)
        }),
        fetch: vi.fn(async (id: string) => {
          if (!orders.has(id)) throw { statusCode: 400 }
          return orders.get(id)
        }),
        fetchPayments: vi.fn(async (id: string) => ({ items: orders.get(id)?.payment ? [{ id: orders.get(id).payment, status: 'captured' }] : [] })),
      },
    },
    build: vi.fn(async () => null),
    theme: vi.fn(async (s: any) => ({ ok: true, session: s })),
    invoice: vi.fn(),
    notify: vi.fn(async () => {}),
  }
})
vi.mock('@/lib/payments/razorpay', async orig => ({ ...((await orig()) as object), getCentralRazorpay: async () => m.rzp }))
vi.mock('@/lib/integrations/central', async orig => ({ ...((await orig()) as object), centralRazorpay: async () => ({ key_id: 'rzp_test', key_secret: 'secret' }) }))
vi.mock('@/lib/billing/platform-invoice', () => ({ issuePlatformInvoiceLater: m.invoice }))
vi.mock('@/lib/shared/admin-notify', async orig => ({ ...((await orig()) as object), createAdminNotification: m.notify }))
vi.mock('@/lib/site/ai-status', async orig => ({ ...((await orig()) as object), siteAiAvailable: async () => true }))
vi.mock('@controller/lib/site-studio/build', () => ({ runStudioBuild: m.build }))
vi.mock('@controller/lib/site-studio/themes', () => ({ applyTheme: m.theme }))

const off = (percentOff: number, design: 'ai' | 'theme' | 'any' = 'ai'): CouponBenefit => ({ kind: 'design', design, percentOff })

describe.skipIf(!API_DB_ENABLED)('a coupon on a site design (real DB)', () => {
  let cp: any
  let pay: typeof import('@controller/lib/site-studio/design-payment')
  let studio: typeof import('@controller/lib/site-studio/sessions')
  let claims: typeof import('@controller/lib/platform-coupons/claims')
  const tag = crypto.randomBytes(3).toString('hex').toUpperCase()
  const owners: string[] = []

  /** An owner whose look is chosen, with a coupon of these benefits taken. */
  async function start(...benefits: CouponBenefit[]) {
    const id = crypto.randomUUID()
    const n = owners.push(id)
    await cp.query(`INSERT INTO owners (id, email, name) VALUES ($1, $2, 'Design Owner')`, [id, `design-coupon-${n}-${tag.toLowerCase()}@jeffi.test`])
    const s = await studio.startStudioSession(id)
    await studio.updateStudioSession(s.id, { status: 'direction', direction: { id: 'd-1', name: 'Ink' } as any })
    if (benefits.length) {
      const code = `D${n}-${tag}`
      await cp.query(`INSERT INTO platform_coupons (code, name, benefits) VALUES ($1, $1, $2::jsonb)`, [code, JSON.stringify(benefits)])
      expect((await claims.takeCoupon({ ownerId: id, code, from: 'your_site' })).ok).toBe(true)
    }
    return id
  }
  const session = async (owner: string) => (await studio.getStudioSession(owner))!
  const order = async (owner: string, kind: 'ai' | 'theme' = 'ai') => pay.createDesignOrder(owner, await session(owner), kind, kind === 'theme' ? 'minimalist.ocean' : undefined)
  const orderId = async (owner: string, kind: 'ai' | 'theme' = 'ai') => {
    const r = await order(owner, kind)
    if ('orderId' in r) return r.orderId
    throw new Error('code' in r ? r.code : 'no order')
  }
  /** Checkout's callback for a paid order. */
  const confirm = async (owner: string, id: string, payment = `pay_${id.slice(6)}`) => {
    Object.assign(m.orders.get(id), { status: 'paid', payment })
    const signature = crypto.createHmac('sha256', 'secret').update(`${id}|${payment}`).digest('hex')
    return pay.confirmDesignPayment(owner, await session(owner), { orderId: id, paymentId: payment, signature })
  }
  /** What happened to the owner's benefits, oldest first. */
  const uses = async (owner: string) =>
    (
      await cp.query(
        `SELECT u.state, u.ref, u.list_inr::float8 AS list, u.discount_inr::float8 AS off FROM platform_coupon_uses u JOIN platform_coupon_claims c ON c.id = u.claim_id
          WHERE c.owner_id = $1 ORDER BY u.held_at, u.id`,
        [owner]
      )
    ).rows
  const longAgo = (owner: string, days: number) =>
    cp.query(
      `WITH h AS (UPDATE platform_coupon_uses u SET held_at = u.held_at - make_interval(days => $2::int) FROM platform_coupon_claims c WHERE c.id = u.claim_id AND c.owner_id = $1)
       UPDATE site_studio_sessions SET design_payments = (SELECT jsonb_agg(e || jsonb_build_object('at', (e->>'at')::timestamptz - make_interval(days => $2::int))) FROM jsonb_array_elements(design_payments) e)
        WHERE owner_id = $1`,
      [owner, days]
    )

  beforeAll(async () => {
    requireTestDb()
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    pay = await import('@controller/lib/site-studio/design-payment')
    studio = await import('@controller/lib/site-studio/sessions')
    claims = await import('@controller/lib/platform-coupons/claims')
  })
  beforeEach(() => {
    vi.clearAllMocks()
  })
  afterAll(async () => {
    await cp.query(`DELETE FROM site_studio_sessions WHERE owner_id = ANY($1)`, [owners])
    await cp.query(`DELETE FROM platform_coupon_claims WHERE owner_id = ANY($1)`, [owners])
    await cp.query(`DELETE FROM platform_coupons WHERE code LIKE $1`, [`%-${tag}`])
    await cp.query(`DELETE FROM owners WHERE id = ANY($1)`, [owners])
    await endPool()
  })

  it('is held by the order whose checkout opens, used once when it is paid, and starts one build', async () => {
    const o = await start(off(50))
    expect((await pay.designQuote(o, await session(o))).ai).toMatchObject({ couponInr: 500, couponCode: `D1-${tag}`, totalInr: 500 })
    const id = await orderId(o)
    expect(m.orders.get(id)).toMatchObject({ amount: 50000, notes: { coupon: `D1-${tag}`, coupon_inr: '500' } })
    expect(await uses(o)).toEqual([{ state: 'held', ref: id, list: 1000, off: 500 }])
    // Its own order is offered it still; the checkout opened again pays the same one.
    expect((await pay.designQuote(o, await session(o))).ai.totalInr).toBe(500)
    expect(await orderId(o)).toBe(id)

    expect(await confirm(o, id)).toMatchObject({ ok: true, session: { design_kind: 'ai' } })
    expect(await pay.onDesignPaymentCaptured({ id: `pay_${id.slice(6)}`, order_id: id })).toBe(true)
    expect(await uses(o)).toEqual([{ state: 'used', ref: id, list: 1000, off: 500 }])
    expect((await session(o)).design_payments).toMatchObject([{ order: id, inr: 500, payment: `pay_${id.slice(6)}`, coupon: { code: `D1-${tag}`, inr: 500 } }])
    expect(m.build).toHaveBeenCalledTimes(1)
    expect(m.notify).not.toHaveBeenCalled()
  })

  it('two clicks at once get the same order', async () => {
    const o = await start(off(50))
    const s = await session(o)
    const both = await Promise.all([pay.createDesignOrder(o, s, 'ai'), pay.createDesignOrder(o, s, 'ai')])
    expect(both.every(r => r.ok)).toBe(true)
    const ids = both.map(r => 'orderId' in r && r.orderId)
    expect(ids[0]).toBe(ids[1])
    expect((await session(o)).design_payments.map(p => p.order)).toEqual([ids[0]])
    expect(await uses(o)).toMatchObject([{ state: 'held', ref: ids[0] }])
  })

  it('the theme picked last is the one an open order buys', async () => {
    const o = await start()
    const id = await orderId(o, 'theme')
    expect(await pay.createDesignOrder(o, await session(o), 'theme', 'glass.mint')).toMatchObject({ ok: true, orderId: id })
    expect((await session(o)).design_payments).toMatchObject([{ order: id, kind: 'theme', theme: 'glass.mint', inr: 500 }])
    await confirm(o, id)
    expect(m.theme).toHaveBeenCalledWith(expect.anything(), 'glass.mint')
    // Paid for: the record of what was bought stays.
    await studio.setDesignOrderTheme((await session(o)).id, id, 'minimalist.ocean')
    expect((await session(o)).design_payments).toMatchObject([{ order: id, theme: 'glass.mint', payment: `pay_${id.slice(6)}` }])
  })

  it('moves to the newer order of the studio, and back to the older one when that is paid after all', async () => {
    const o = await start(off(50, 'any'))
    const ai = await orderId(o)
    const theme = await orderId(o, 'theme')
    expect(m.orders.get(theme).amount).toBe(25000)
    expect(await uses(o)).toEqual([{ state: 'held', ref: theme, list: 500, off: 250 }])
    await confirm(o, ai)
    expect(await uses(o)).toEqual([{ state: 'used', ref: ai, list: 1000, off: 500 }])
    expect(m.notify).not.toHaveBeenCalled()
    // The theme's checkout still open in the other tab: its payment goes back.
    await confirm(o, theme)
    expect(await uses(o)).toMatchObject([{ state: 'used', ref: ai }])
    expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ type: 'site_design_overpaid', entityId: `pay_${theme.slice(6)}`, title: expect.stringContaining('₹250') }))
  })

  it('is not given to an order when another purchase has it: the price has changed', async () => {
    const o = await start(off(50))
    const c = (await claims.ownerCoupons(o))[0]
    const s = await session(o)
    // Between this tab's price and its hold.
    const { create } = m.rzp.orders
    create.mockImplementationOnce(async (a: any) => {
      await claims.holdBenefit({ claimId: c.claimId, index: 0, benefit: off(50), ref: 'order_elsewhere', listInr: 1000, offInr: 500 })
      return { ...a, id: 'order_never' }
    })
    expect(await pay.createDesignOrder(o, s, 'ai')).toMatchObject({ ok: false, code: 'price_changed' })
    expect((await session(o)).design_payments).toEqual([])
    expect((await pay.designQuote(o, await session(o))).ai).toMatchObject({ couponInr: null, totalInr: 1000 })
    expect(await uses(o)).toMatchObject([{ state: 'held', ref: 'order_elsewhere' }])

    // Given back in another tab meanwhile.
    const p = await start(off(50))
    create.mockImplementationOnce(async (a: any) => {
      expect(await claims.dropCoupon(p, (await claims.ownerCoupons(p))[0].claimId)).toBe(true)
      return { ...a, id: 'order_never' }
    })
    expect(await order(p)).toMatchObject({ ok: false, code: 'price_changed' })
  })

  it('is the owner’s again after a week without a payment, and still counts for that order when it is paid late', async () => {
    const o = await start(off(50))
    const id = await orderId(o)
    await longAgo(o, 6)
    await pay.sweepDesignPayments()
    expect(await uses(o)).toMatchObject([{ state: 'held', ref: id }])
    await longAgo(o, 2)
    await pay.sweepDesignPayments()
    expect(await uses(o)).toMatchObject([{ state: 'released', ref: id }])
    expect((await claims.ownerCoupons(o))[0].benefits[0].state).toBe('open')

    await confirm(o, id)
    expect(await uses(o)).toMatchObject([{ state: 'released', ref: id }, { state: 'used', ref: id }])
    expect(m.notify).not.toHaveBeenCalled()
  })

  it('the sweep settles a paid order nobody confirmed instead of releasing its coupon', async () => {
    const o = await start(off(50))
    const id = await orderId(o)
    Object.assign(m.orders.get(id), { status: 'paid', payment: `pay_late_${tag}` })
    await longAgo(o, 9)
    expect(await pay.sweepDesignPayments()).toBeGreaterThanOrEqual(1)
    expect(await uses(o)).toMatchObject([{ state: 'used', ref: id }])
    expect((await session(o)).design_kind).toBe('ai')
  })

  it('free with a coupon: two clicks at once use it once and start one build, without Razorpay and without a payment to count', async () => {
    const o = await start(off(100))
    const s = await session(o)
    expect((await pay.designQuote(o, s)).ai).toMatchObject({ couponInr: 1000, gstInr: 0, totalInr: 0 })
    const both = await Promise.all([pay.createDesignOrder(o, s, 'ai', undefined, 0), pay.createDesignOrder(o, s, 'ai', undefined, 0)])
    expect(both.map(r => ('session' in r ? r.session.status : 'code' in r && r.code)).sort()).toEqual(['building', 'paid'])
    const ref = `coupon:${(await claims.ownerCoupons(o))[0].claimId}:0`
    expect(await uses(o)).toEqual([{ state: 'used', ref, list: 1000, off: 1000 }])
    const after = await session(o)
    expect(after).toMatchObject({ design_kind: 'ai', status: 'building', design_payments: [{ order: ref, payment: ref, inr: 0, gst: 0, spent: 0, paidAt: expect.any(String) }] })
    expect(m.build).toHaveBeenCalledTimes(1)
    for (const none of [m.rzp.orders.create, m.invoice, m.notify]) expect(none).not.toHaveBeenCalled()
    // The next click, and a page loaded again.
    expect(await pay.createDesignOrder(o, after, 'ai', undefined, 0)).toMatchObject({ ok: false, code: 'paid' })
    expect((await pay.designQuote(o, after)).ai.couponInr).toBeNull()

    // No invoice is waited for, and the console counts no payment.
    expect((await studio.studiosWithOpenPayments()).map(x => x.owner_id)).not.toContain(o)
    const { PAID_DESIGNS_SQL } = await import('@controller/lib/site-studio/paid-designs')
    expect((await cp.query(`SELECT 1 FROM (${PAID_DESIGNS_SQL}) d WHERE d.owner_id = $1`, [o])).rows).toEqual([])
  })

  it('a free theme is applied at once, and the AI’s design after it costs its whole price', async () => {
    const o = await start(off(100, 'any'))
    expect(await pay.createDesignOrder(o, await session(o), 'theme', 'minimalist.ocean', 0)).toMatchObject({ ok: true, session: { design_kind: 'theme' } })
    expect(m.theme).toHaveBeenCalledTimes(1)
    expect(m.theme).toHaveBeenCalledWith(expect.objectContaining({ owner_id: o }), 'minimalist.ocean')
    expect((await pay.designQuote(o, await session(o))).ai).toMatchObject({ creditInr: 0, couponInr: null, totalInr: 1000 })
  })

  it('takes the coupon over from an open order, whose late payment goes back in full', async () => {
    const o = await start(off(50))
    const id = await orderId(o)
    // The theme paid for meanwhile: what is left of the AI's design is what the coupon takes off.
    await confirm(o, await orderId(o, 'theme'))
    expect((await pay.designQuote(o, await session(o))).ai).toMatchObject({ creditInr: 500, couponInr: 500, totalInr: 0 })
    expect(await pay.createDesignOrder(o, await session(o), 'ai', undefined, 0)).toMatchObject({ ok: true, session: { design_kind: 'ai' } })
    expect(await uses(o)).toMatchObject([{ state: 'used', ref: expect.stringMatching(/^coupon:/), list: 500, off: 500 }])
    expect(m.build).toHaveBeenCalledTimes(1)
    expect(m.notify).not.toHaveBeenCalled()
    await confirm(o, id)
    expect(await uses(o)).toHaveLength(1)
    expect(m.build).toHaveBeenCalledTimes(1)
    expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ entityId: `pay_${id.slice(6)}`, title: expect.stringContaining('₹500') }))
  })

  it('without a coupon an order is what it was', async () => {
    const o = await start()
    const id = await orderId(o)
    expect(m.orders.get(id)).toMatchObject({ amount: 100000, notes: { price_inr: '1000' } })
    expect(m.orders.get(id).notes).not.toHaveProperty('coupon')
    expect((await session(o)).design_payments).toEqual([{ order: id, kind: 'ai', inr: 1000, gst: 152.54, at: expect.any(String) }])
    expect(await uses(o)).toEqual([])
  })
})
