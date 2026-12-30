// @vitest-environment node
//
// Coupons of the platform against real SQL: taking a code over the owner's API, its limits, and a benefit held, moved,
// used and released on payments. Only next/headers is mocked, to feed the real owner session's cookie.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeOwnerSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'
import type { CouponBenefit } from '@controller/lib/platform-coupons/types'

let sid: string | undefined
vi.mock('next/headers', () => ({
  cookies: vi.fn().mockResolvedValue({ get: (name: string) => (name === 'owner_sid' && sid ? { value: sid } : undefined) }),
  headers: vi.fn().mockResolvedValue(new Headers()),
}))

describe.skipIf(!API_DB_ENABLED)('coupons of the platform (real DB)', () => {
  let api: typeof import('@controller/app/api/(ecom)/ecom/coupons/route')
  let drop: typeof import('@controller/app/api/(ecom)/ecom/coupons/[claimId]/route')
  let claims: typeof import('@controller/lib/platform-coupons/claims')
  let cp: any
  const tag = crypto.randomBytes(3).toString('hex').toUpperCase()
  const owners: { id: string; sid: string }[] = []
  const tenantId = crypto.randomUUID()
  const design: CouponBenefit = { kind: 'design', design: 'ai', percentOff: 100 }

  const coupon = async (name: string, over: Record<string, unknown> = {}) => {
    const code = `${name}-${tag}`
    const row = { code, name, benefits: JSON.stringify([design]), ...over }
    const cols = Object.keys(row)
    await cp.query(`INSERT INTO platform_coupons (${cols.join(', ')}) VALUES (${cols.map((c, i) => `$${i + 1}${c === 'benefits' ? '::jsonb' : ''}`).join(', ')})`, Object.values(row))
    return code
  }
  const as = (n: number) => (sid = owners[n].sid)
  const take = async (code: string, from = 'billing') => {
    const r = await api.POST((await apiRequest('POST', 'http://ecom.test/api/ecom/coupons', { body: { code, from } })) as any)
    return { status: r.status, ...(await r.json()) }
  }
  const mine = async () => (await (await api.GET((await apiRequest('GET', 'http://ecom.test/api/ecom/coupons')) as any)).json()) as { coupons: any[]; offer: any }

  beforeAll(async () => {
    requireTestDb()
    const ownerSession = await import('@/lib/auth/owner-session')
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    api = await import('@controller/app/api/(ecom)/ecom/coupons/route')
    drop = await import('@controller/app/api/(ecom)/ecom/coupons/[claimId]/route')
    claims = await import('@controller/lib/platform-coupons/claims')
    // The last one takes no part in the race for a coupon.
    for (const n of [0, 1, 2, 3]) {
      const s = await makeOwnerSession(ownerSession, `coupon-${n}-${tag.toLowerCase()}@jeffi.test`)
      owners.push({ id: s.owner.id, sid: s.sid })
    }
    await cp.query(`INSERT INTO tenants (id, slug, display_name, status, service_types) VALUES ($1, $2, 'Coupon Store', 'active', '{ecom}'::text[])`, [tenantId, `coupon-${tag.toLowerCase()}`])
    await cp.query(`INSERT INTO owner_tenants (owner_id, tenant_id) VALUES ($1, $2)`, [owners[1].id, tenantId])
  })

  afterAll(async () => {
    await cp.query(`DELETE FROM platform_coupon_claims WHERE owner_id = ANY($1)`, [owners.map(o => o.id)])
    await cp.query(`DELETE FROM platform_coupons WHERE code LIKE $1`, [`%-${tag}`])
    await cp.query(`DELETE FROM wallet_ledger WHERE tenant_id = $1`, [tenantId])
    await cp.query(`DELETE FROM owner_tenants WHERE tenant_id = $1`, [tenantId])
    await cp.query(`DELETE FROM tenants WHERE id = $1`, [tenantId])
    await cp.query(`DELETE FROM owners WHERE id = ANY($1)`, [owners.map(o => o.id)])
    await endPool()
  })

  it('needs an owner', async () => {
    sid = undefined
    expect((await take('ANY-CODE')).status).toBe(401)
  })

  it('an owner takes a code once, before there is a store, and sees what it gives', async () => {
    const code = await coupon('FREEAI', { use_within_days: 30 })
    as(0)
    const r = await take(` ${code.toLowerCase()} `, 'your_site')
    expect(r).toMatchObject({ status: 200, coupon: { code, benefits: [{ benefit: design, state: 'open' }] } })
    expect(Date.parse(r.coupon.usableUntil)).toBeGreaterThan(Date.now() + 29 * 86_400_000)
    // Typed again: the same claim, not a second one.
    expect((await take(code)).coupon.claimId).toBe(r.coupon.claimId)
    expect((await mine()).coupons).toHaveLength(1)
    expect((await cp.query(`SELECT source FROM platform_coupon_claims WHERE id = $1`, [r.coupon.claimId])).rows).toEqual([{ source: 'your_site' }])
  })

  it('says why a code is refused', async () => {
    as(0)
    expect(await take('NO-SUCH-CODE')).toMatchObject({ status: 404, reason: 'unknown' })
    expect(await take(await coupon('OVER', { ends_at: '2020-01-01T00:00:00Z' }))).toMatchObject({ status: 409, reason: 'ended' })
    expect(await take(await coupon('OTHER', { emails: ['someone@jeffi.test'] }))).toMatchObject({ status: 409, reason: 'notForYou' })
    expect(await take(await coupon('ABROAD', { region: 'abroad' }))).toMatchObject({ status: 409, reason: 'region' })
  })

  it('a link’s code is answered once: its cookie goes with either answer, a newer link’s stays', async () => {
    as(1)
    const cookieAfter = async (code: string, kept: string, from = 'link') =>
      (await api.POST((await apiRequest('POST', 'http://ecom.test/api/ecom/coupons', { body: { code, from }, cookies: { jeffi_coupon: kept } })) as any)).cookies.get('jeffi_coupon')?.value
    const code = await coupon('BYLINK')
    expect(await cookieAfter(code, code, 'your_site')).toBeUndefined()
    expect(await cookieAfter(code, 'NEWER-LINK')).toBeUndefined()
    expect(await cookieAfter(code, code)).toBe('')
    const over = await coupon('BYLINK2', { ends_at: '2020-01-01T00:00:00Z' })
    expect(await cookieAfter(over, over)).toBe('')
  })

  it('two owners at once can’t both take the last one', async () => {
    const code = await coupon('LAST', { max_claims: 1 })
    const both = await Promise.all([0, 2].map(n => claims.takeCoupon({ ownerId: owners[n].id, code, from: 'plan' })))
    expect(both.filter(r => r.ok)).toHaveLength(1)
    expect(both.find(r => !r.ok)).toEqual({ ok: false, reason: 'usedUp' })
  })

  it('a benefit is held by one payment, moves to a newer one, is released and used once', async () => {
    const code = await coupon('HOLD')
    const taken = await claims.takeCoupon({ ownerId: owners[3].id, code, from: 'plan' })
    const claimId = taken.ok ? taken.coupon.claimId : ''
    const hold = (ref: string, from?: string) => claims.holdBenefit({ claimId, index: 0, benefit: design, ref, from, listInr: 1000, offInr: 1000 })
    const worth = (b: CouponBenefit) => (b.kind === 'design' ? 1000 : 0)
    const state = async () => (await claims.ownerCoupons(owners[3].id)).find(c => c.claimId === claimId)!.benefits[0].state

    expect(await hold('order_1')).toBeTruthy()
    expect(await hold('order_1')).toBeTruthy()
    expect(await hold('order_2')).toBeNull()
    // Still offered to its own payment, to no other.
    expect(await claims.benefitFor(owners[3].id, worth)).toBeNull()
    expect(await claims.benefitFor(owners[3].id, worth, 'order_1')).toMatchObject({ claimId, code, offInr: 1000 })
    expect(await claims.benefitFor(owners[3].id, worth, ['order_0', 'order_1'])).toMatchObject({ claimId })
    expect(await claims.benefitFor(owners[3].id, worth, ['order_0'])).toBeNull()
    expect(await hold('order_2', 'order_1')).toBeTruthy()
    expect(await claims.markBenefitsUsed('order_1')).toBe(false)
    expect(await claims.releaseBenefits('order_2')).toBe(true)
    expect(await state()).toBe('open')

    expect(await hold('order_3')).toBeTruthy()
    expect(await claims.markBenefitsUsed('order_3')).toBe(true)
    expect(await claims.markBenefitsUsed('order_3')).toBe(false)
    expect(await claims.releaseBenefits('order_3')).toBe(false)
    expect(await hold('order_4', 'order_3')).toBeNull()
    expect(await state()).toBe('used')
    expect(await claims.takeCoupon({ ownerId: owners[3].id, code, from: 'plan' })).toEqual({ ok: false, reason: 'taken' })
  })

  it('a coupon goes back only while nothing of it is held', async () => {
    const code = await coupon('BACK')
    as(0)
    const { coupon: c } = await take(code)
    const del = async () => (await drop.DELETE((await apiRequest('DELETE', `http://ecom.test/api/ecom/coupons/${c.claimId}`)) as any, { params: Promise.resolve({ claimId: c.claimId }) })).status
    await claims.holdBenefit({ claimId: c.claimId, index: 0, benefit: design, ref: 'order_b', listInr: 1000, offInr: 1000 })
    expect(await del()).toBe(409)
    await claims.releaseBenefits('order_b')
    as(2)
    expect(await del()).toBe(409)
    as(0)
    expect(await del()).toBe(200)
    expect((await mine()).coupons.some(x => x.code === code)).toBe(false)
  })

  it('wallet credit reaches a running store at once, and one that opens later with the sweep; each once', async () => {
    const credit = JSON.stringify([{ kind: 'wallet_credit', amountInr: 250 }])
    const balance = async () => Number((await cp.query(`SELECT COALESCE(sum(amount), 0) AS n FROM wallet_ledger WHERE tenant_id = $1`, [tenantId])).rows[0].n)
    as(1)
    const r = await take(await coupon('CREDIT', { benefits: credit }))
    expect(r.coupon.benefits[0].state).toBe('used')
    expect(await balance()).toBe(250)
    expect(await claims.creditWalletCoupons(owners[1].id, tenantId)).toBe(0)

    await cp.query(`UPDATE tenants SET status = 'provisioning' WHERE id = $1`, [tenantId])
    const later = await take(await coupon('LATER', { benefits: credit }))
    expect(later.coupon.benefits[0].state).toBe('open')
    await cp.query(`UPDATE tenants SET status = 'active' WHERE id = $1`, [tenantId])
    expect(await claims.sweepWalletCoupons()).toBe(250)
    expect(await claims.sweepWalletCoupons()).toBe(0)
    expect(await balance()).toBe(500)
  })

  it('offers the newest offered coupon the owner can take, until they have it', async () => {
    as(2)
    await coupon('SHOWN', { offered: true })
    await coupon('NOTMINE', { offered: true, region: 'abroad' })
    const { offer } = await mine()
    expect(offer).toMatchObject({ code: `SHOWN-${tag}`, benefits: [design] })
    await take(offer.code, 'offer')
    expect((await mine()).offer).toBeNull()
  })

  it('“new” means nothing was ever paid', async () => {
    const code = await coupon('NEWONLY', { audience: 'new' })
    const sub = crypto.randomUUID()
    await cp.query(
      `INSERT INTO billing_subscriptions (id, tenant_id, razorpay_subscription_id, razorpay_plan_id, mode, status, is_current, billing_interval, amount_paise, upfront_paise, lines)
       VALUES ($1, $2, $3, 'plan_x', 'test', 'active', true, 'monthly', 100000, 0, '[]'::jsonb)`,
      [sub, tenantId, `sub_${tag}`]
    )
    await cp.query(`INSERT INTO billing_charges (tenant_id, subscription_id, razorpay_payment_id, amount_paise, lines) VALUES ($1, $2, $3, 100000, '[]'::jsonb)`, [tenantId, sub, `pay_${tag}`])
    as(1)
    expect(await take(code)).toMatchObject({ status: 409, reason: 'notNew' })
    as(0)
    expect((await take(code)).status).toBe(200)
    await cp.query(`DELETE FROM billing_charges WHERE subscription_id = $1`, [sub])
    await cp.query(`DELETE FROM billing_subscriptions WHERE id = $1`, [sub])
  })
})
