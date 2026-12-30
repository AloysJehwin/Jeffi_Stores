// @vitest-environment node
//
// Marketing > Coupons in the console against real SQL, over its real routes and a real controller session: staff make a
// coupon, owners take it (lib/platform-coupons/claims.ts), and what may still change then.
import crypto from 'crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'
import type { CouponBenefit } from '@controller/lib/platform-coupons/types'

const BASE = '/api/controller/marketing/coupons'

describe.skipIf(!API_DB_ENABLED)('coupons in the console (real DB)', () => {
  let list: typeof import('@controller/app/api/(controller)/controller/marketing/coupons/route')
  let one: typeof import('@controller/app/api/(controller)/controller/marketing/coupons/[id]/route')
  let claims: typeof import('@controller/lib/platform-coupons/claims')
  let admin: typeof import('@controller/lib/platform-coupons/admin')
  let cp: any
  let sid = ''
  let staff = ''
  const tag = crypto.randomBytes(3).toString('hex').toUpperCase()
  const owners: string[] = []
  const tenantId = crypto.randomUUID()
  const slug = `coupon-plan-${tag.toLowerCase()}`
  const design: CouponBenefit = { kind: 'design', design: 'ai', percentOff: 100 }
  const plan: CouponBenefit = { kind: 'plan', percentOff: 50, amountOffInr: null, months: 3, plans: [slug] }

  const call = async (method: string, path = '', body?: unknown) => {
    const { NextRequest } = await import('next/server')
    const req = new NextRequest(`http://controller.localhost${BASE}${path}`, {
      method,
      headers: { 'x-forwarded-host': 'controller.localhost', cookie: `controller_sid=${sid}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    const id = path.match(/^\/([^/?]+)/)?.[1]
    const ctx = { params: Promise.resolve({ id: id ?? '' }) }
    const r: Response = id ? await (one as any)[method](req, ctx) : await (list as any)[method](req)
    return { status: r.status, ...(await r.json()) }
  }
  const make = async (name: string, over: Record<string, unknown> = {}) => (await call('POST', '', { code: `${name}-${tag}`, name, benefits: [design, plan], ...over })).coupon
  const take = (n: number, code: string) => claims.takeCoupon({ ownerId: owners[n], code, from: 'plan' })
  const row = async (id: string) => (await call('GET', `?search=${tag}`)).coupons.find((c: any) => c.id === id)

  beforeAll(async () => {
    requireTestDb()
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    list = await import('@controller/app/api/(controller)/controller/marketing/coupons/route')
    one = await import('@controller/app/api/(controller)/controller/marketing/coupons/[id]/route')
    claims = await import('@controller/lib/platform-coupons/claims')
    admin = await import('@controller/lib/platform-coupons/admin')
    const { createControllerSession } = await import('@/lib/controller-auth/sessions')
    staff = (
      await cp.query(
        `INSERT INTO controller_users (email, name, role, status, scopes, email_verified_at, totp_step_at, recovery_codes_at, terms_accepted_at, onboarded_at)
         VALUES ($1, 'Coupons', 'viewer', 'active', '["marketing:write"]'::jsonb, now(), now(), now(), now(), now()) RETURNING id::text`,
        [`coupons-${tag.toLowerCase()}@ctl.test`]
      )
    ).rows[0].id
    sid = (await createControllerSession({ userId: staff, methods: ['totp'], stepUpMethod: 'totp' })).sid
    for (const n of [0, 1, 2]) owners.push((await cp.query(`INSERT INTO owners (email, name) VALUES ($1, $2) RETURNING id`, [`console-coupon-${n}-${tag.toLowerCase()}@jeffi.test`, `Owner ${n}`])).rows[0].id)
    await cp.query(`INSERT INTO tenants (id, slug, display_name, status, service_types) VALUES ($1, $2, 'Coupon Store', 'active', '{ecom}'::text[])`, [tenantId, `console-coupon-${tag.toLowerCase()}`])
    await cp.query(`INSERT INTO owner_tenants (owner_id, tenant_id) VALUES ($1, $2)`, [owners[1], tenantId])
    await cp.query(`INSERT INTO plans (slug, name, tier, monthly_price_inr, product, is_active) VALUES ($1, 'Coupon plan', 5, 2000, 'store', true)`, [slug])
  })

  afterAll(async () => {
    await cp.query(`DELETE FROM platform_coupon_claims WHERE owner_id = ANY($1)`, [owners])
    await cp.query(`DELETE FROM platform_coupons WHERE code LIKE $1`, [`%-${tag}`])
    await cp.query(`DELETE FROM controller_audit_log WHERE actor_id = $1`, [staff])
    await cp.query(`DELETE FROM controller_sessions WHERE user_id = $1`, [staff])
    await cp.query(`DELETE FROM controller_users WHERE id = $1`, [staff])
    await cp.query(`DELETE FROM owner_tenants WHERE tenant_id = $1`, [tenantId])
    await cp.query(`DELETE FROM tenants WHERE id = $1`, [tenantId])
    await cp.query(`DELETE FROM owners WHERE id = ANY($1)`, [owners])
    await cp.query(`DELETE FROM plans WHERE slug = $1`, [slug])
    await endPool()
  })

  it('a coupon staff made is there with its days in Indian time, and its code is taken', async () => {
    const r = await call('POST', '', { code: ` made ${tag} `.replace(tag, `-${tag}`), name: 'Made', benefits: [design], startsOn: '2027-01-10', endsOn: '2027-01-31', maxClaims: 50, useWithinDays: 30, emails: ['A@Shop.in'], region: 'india' })
    expect(r).toMatchObject({
      status: 201,
      coupon: { code: `MADE-${tag}`, benefits: [design], startsAt: '2027-01-09T18:30:00.000Z', endsAt: '2027-01-31T18:29:59.999Z', maxClaims: 50, useWithinDays: 30, emails: ['a@shop.in'], region: 'india', audience: 'everyone', offered: false, status: 'active' },
    })
    expect((await cp.query(`SELECT created_by::text AS by FROM platform_coupons WHERE id = $1`, [r.coupon.id])).rows).toEqual([{ by: staff }])
    expect(await call('POST', '', { code: `MADE-${tag}`, name: 'Twice', benefits: [design] })).toMatchObject({ status: 409, problem: 'codeTaken', field: 'code' })
    const other = await make('OTHER')
    expect(await call('PATCH', `/${other.id}`, { code: `MADE-${tag}` })).toMatchObject({ status: 409, problem: 'codeTaken' })
    expect(await call('POST', '', { code: `BAD-${tag}`, name: 'Bad', benefits: [{ ...design, percentOff: 0 }] })).toMatchObject({ status: 400, problem: 'percent', field: 'benefits.0.percentOff' })
    expect(await call('POST', '', { code: `BAD-${tag}`, name: 'Bad', benefits: [design, { ...plan, plans: ['no-such-plan'] }] })).toMatchObject({ status: 400, problem: 'planUnknown', field: 'benefits.1.plans' })
    // A page's address with a word for an id finds nothing instead of failing.
    expect(await admin.getCoupon('new')).toBeNull()
  })

  it('counts who took it and what they saved', async () => {
    const c = await make('COUNT', { useWithinDays: 10 })
    expect(await row(c.id)).toMatchObject({ state: 'active', taken: 0, used: 0, discountInr: 0 })
    const before = (await call('GET')).totals
    const first = await take(0, c.code)
    await take(1, c.code)
    const claimId = first.ok ? first.coupon.claimId : ''
    await claims.holdBenefit({ claimId, index: 1, benefit: plan, ref: `order-${tag}`, listInr: 6000, offInr: 3000 })
    expect(await row(c.id)).toMatchObject({ taken: 2, used: 0, discountInr: 0 })
    await claims.markBenefitsUsed(`order-${tag}`)
    expect(await row(c.id)).toMatchObject({ taken: 2, used: 1, discountInr: 3000, creditInr: 0 })

    const { coupon, takers } = await call('GET', `/${c.id}`)
    expect(coupon).toMatchObject({ code: c.code, taken: 2, note: null })
    expect(takers).toMatchObject([
      { owner: { id: owners[1], name: 'Owner 1' }, store: { id: tenantId, name: 'Coupon Store' }, source: 'plan', states: ['open', 'open'], discountInr: 0 },
      { owner: { id: owners[0] }, store: null, states: ['open', 'used'], discountInr: 3000 },
    ])
    expect(Date.parse(takers[0].usableUntil) - Date.parse(takers[0].takenAt)).toBe(10 * 86_400_000)
    expect(await admin.storeCoupons(tenantId)).toMatchObject([{ couponId: c.id, code: c.code, benefits: [{ benefit: design, state: 'open' }, { state: 'open' }] }])
    const { totals } = await call('GET', '?state=paused')
    expect(totals.owners - before.owners).toBe(2)
    expect(totals.discountInr - before.discountInr).toBe(3000)
  })

  it('says in the list how many owners it names, never who', async () => {
    const named = await row((await make('NAMED', { emails: ['one@shop.in', 'two@shop.in'] })).id)
    expect(named.named).toBe(2)
    expect(named).not.toHaveProperty('emails')
    expect((await row((await make('OPEN')).id)).named).toBe(0)
  })

  it('wallet credit is counted apart from the discounts', async () => {
    const c = await make('WALLET', { benefits: [{ kind: 'wallet_credit', amountInr: 250 }] })
    const taken = await take(0, c.code)
    await claims.holdBenefit({ claimId: taken.ok ? taken.coupon.claimId : '', index: 0, benefit: c.benefits[0], ref: `credit-${tag}`, listInr: 250, offInr: 250 })
    await claims.markBenefitsUsed(`credit-${tag}`)
    expect(await row(c.id)).toMatchObject({ used: 1, discountInr: 0, creditInr: 250 })
  })

  it('locks its code and benefits once an owner took it; the rest still changes', async () => {
    const c = await make('LOCK')
    expect(await call('PATCH', `/${c.id}`, { code: `LOCKED-${tag}`, benefits: [plan] })).toMatchObject({ status: 200, coupon: { code: `LOCKED-${tag}`, benefits: [plan] } })
    for (const n of [0, 1]) expect((await take(n, `LOCKED-${tag}`)).ok).toBe(true)
    expect(await call('PATCH', `/${c.id}`, { code: `LOCK-${tag}` })).toMatchObject({ status: 409, problem: 'locked', field: 'code', taken: 2 })
    expect(await call('PATCH', `/${c.id}`, { benefits: [{ ...plan, months: 4 }] })).toMatchObject({ status: 409, problem: 'locked', field: 'benefits' })
    expect(await call('PATCH', `/${c.id}`, { maxClaims: 1 })).toMatchObject({ status: 409, problem: 'fewerThanTaken', field: 'maxClaims', taken: 2 })
    // The form sends everything back, the locked fields as they are.
    expect(await call('PATCH', `/${c.id}`, { code: `LOCKED-${tag}`, benefits: [plan], maxClaims: 2, name: 'Renamed', note: 'x', endsOn: '2099-12-31', emails: ['b@shop.in'], offered: true })).toMatchObject({
      status: 200, coupon: { maxClaims: 2, name: 'Renamed', note: 'x', endsAt: '2099-12-31T18:29:59.999Z', emails: ['b@shop.in'], offered: true },
    })
    expect(await row(c.id)).toMatchObject({ state: 'allTaken', taken: 2 })
    expect((await call('GET', `?state=allTaken&search=renamed`)).coupons.map((x: any) => x.id)).toEqual([c.id])
  })

  it('a lower limit and an owner taking it at the same time never end with more owners than the limit', async () => {
    const c = await make('RACE')
    expect((await take(0, c.code)).ok).toBe(true)
    const [limit, second] = await Promise.all([call('PATCH', `/${c.id}`, { maxClaims: 1 }), take(1, c.code)])
    expect(limit.status === 200).toBe(!second.ok)
    expect((await row(c.id)).taken).toBe(second.ok ? 2 : 1)
  })

  it('paused, it goes to nobody new; it goes on, and ended is for good', async () => {
    const c = await make('PAUSE')
    await take(0, c.code)
    expect(await call('PATCH', `/${c.id}`, { status: 'paused' })).toMatchObject({ status: 200, coupon: { status: 'paused' } })
    expect(await take(1, c.code)).toEqual({ ok: false, reason: 'ended' })
    expect((await take(0, c.code)).ok).toBe(true)
    expect(await call('PATCH', `/${c.id}`, { status: 'active' })).toMatchObject({ status: 200 })
    expect((await take(1, c.code)).ok).toBe(true)
    expect(await call('PATCH', `/${c.id}`, { status: 'ended' })).toMatchObject({ status: 200, coupon: { status: 'ended' } })
    expect(await call('PATCH', `/${c.id}`, { status: 'active' })).toMatchObject({ status: 409, problem: 'ended' })
    expect((await row(c.id)).state).toBe('ended')
  })

  it('is deleted only while nobody took it', async () => {
    const c = await make('DROP')
    const kept = await make('KEEP')
    await take(0, kept.code)
    expect(await call('DELETE', `/${kept.id}`)).toMatchObject({ status: 409, problem: 'taken', taken: 1 })
    expect(await call('DELETE', `/${c.id}`)).toEqual({ status: 200, ok: true })
    for (const r of [await call('GET', `/${c.id}`), await call('DELETE', `/${c.id}`), await call('PATCH', `/${c.id}`, { name: 'x' })]) expect(r).toMatchObject({ status: 404, problem: 'gone' })
    expect((await row(kept.id)).taken).toBe(1)
  })

  it('every change is in the audit log under the member’s name, the addresses only by number', async () => {
    const c = await make('AUDIT', { emails: ['one@shop.in', 'two@shop.in'] })
    await call('PATCH', `/${c.id}`, { maxClaims: 9 })
    await call('PATCH', `/${c.id}`, { maxClaims: 9 })
    await call('PATCH', `/${c.id}`, { emails: ['one@shop.in', 'three@shop.in'] })
    await call('PATCH', `/${c.id}`, { status: 'paused' })
    await call('PATCH', `/${c.id}`, { status: 'paused' })
    await call('DELETE', `/${c.id}`)
    const log = (await cp.query(`SELECT action, summary, metadata, actor_id::text AS by FROM controller_audit_log WHERE entity_type = 'platform_coupon' AND entity_id = $1 ORDER BY created_at, id`, [c.id])).rows
    expect(log.map((x: any) => [x.action, x.summary])).toEqual([
      ['create', `Coupon AUDIT-${tag} made`], ['update', `Coupon AUDIT-${tag} changed`], ['update', `Coupon AUDIT-${tag} changed`], ['update', `Coupon AUDIT-${tag} paused`], ['delete', `Coupon AUDIT-${tag} deleted`],
    ])
    expect(log.every((x: any) => x.by === staff)).toBe(true)
    expect(log[1].metadata.diff).toEqual({ maxClaims: { from: null, to: 9 } })
    expect(log[2].metadata).toMatchObject({ newAddresses: 1, diff: {} })
    expect(log[3].metadata.diff).toEqual({ status: { from: 'active', to: 'paused' } })
    expect(JSON.stringify(log)).not.toContain('@shop.in')
  })
})
