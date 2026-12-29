// @vitest-environment node
//
// DB-backed API tests (jeffi_test tier) — coupons/[id]/eligible-users (POST/DELETE) and coupons/user-pool (GET).
// eligible-users requires coupons:write; user-pool requires customers:read. Real coupon_eligible_users writes/reads.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb, FIXTURES } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

describe.skipIf(!API_DB_ENABLED)('admin coupons eligible-users + user-pool API (real DB)', () => {
  let eligiblePOST: (req: any, ctx: any) => Promise<Response>
  let eligibleDELETE: (req: any, ctx: any) => Promise<Response>
  let poolGET: (req: any) => Promise<Response>
  let db: typeof import('@/lib/shared/db')
  let fullSid = ''
  let narrowSid = ''
  const couponId = crypto.randomUUID()
  const userId = FIXTURES.customerId

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    const auth = await import('@/lib/auth/auth-sessions')
    const eligible = await import('@admin/app/api/(admin)/admin/coupons/[id]/eligible-users/route')
    const pool = await import('@admin/app/api/(admin)/admin/coupons/user-pool/route')
    eligiblePOST = eligible.POST as any
    eligibleDELETE = eligible.DELETE as any
    poolGET = pool.GET as any
    ;({ sid: fullSid } = await makeAdminSession(auth, FIXTURES.adminId, ['*'], 'administrator'))
    ;({ sid: narrowSid } = await makeAdminSession(auth, FIXTURES.adminId, ['dashboard:read'], 'manager'))
    await db.query(`INSERT INTO coupons (id, code, discount_type, discount_value) VALUES ($1,$2,'fixed',5)`, [couponId, `ELIG${crypto.randomBytes(4).toString('hex').toUpperCase()}`])
  })

  afterAll(async () => {
    await db.query(`DELETE FROM coupon_eligible_users WHERE coupon_id=$1`, [couponId]).catch(() => {})
    await db.query(`DELETE FROM coupons WHERE id=$1`, [couponId]).catch(() => {})
    await db.query(`DELETE FROM auth_sessions WHERE principal_id=$1 AND principal_type='admin'`, [FIXTURES.adminId]).catch(() => {})
    await endPool()
  })

  // --- eligible-users POST (coupons:write) ---
  it('eligible POST 401 without a session', async () => {
    const res = await eligiblePOST(await apiRequest('POST', `http://localhost/api/admin/coupons/${couponId}/eligible-users`, { body: { user_id: userId } }) as any, { params: Promise.resolve({ id: couponId }) })
    expect(res.status).toBe(401)
  })

  it('eligible POST 403 for an admin lacking coupons:write', async () => {
    const res = await eligiblePOST(await apiRequest('POST', `http://localhost/api/admin/coupons/${couponId}/eligible-users`, { sid: narrowSid, body: { user_id: userId } }) as any, { params: Promise.resolve({ id: couponId }) })
    expect(res.status).toBe(403)
  })

  it('eligible POST 400 when user_id is missing', async () => {
    const res = await eligiblePOST(await apiRequest('POST', `http://localhost/api/admin/coupons/${couponId}/eligible-users`, { sid: fullSid, body: {} }) as any, { params: Promise.resolve({ id: couponId }) })
    expect(res.status).toBe(400)
  })

  it('eligible POST 404 for a non-existent coupon', async () => {
    const ghost = crypto.randomUUID()
    const res = await eligiblePOST(await apiRequest('POST', `http://localhost/api/admin/coupons/${ghost}/eligible-users`, { sid: fullSid, body: { user_id: userId } }) as any, { params: Promise.resolve({ id: ghost }) })
    expect(res.status).toBe(404)
  })

  it('eligible POST 200 inserts the eligibility row', async () => {
    const res = await eligiblePOST(await apiRequest('POST', `http://localhost/api/admin/coupons/${couponId}/eligible-users`, { sid: fullSid, body: { user_id: userId } }) as any, { params: Promise.resolve({ id: couponId }) })
    expect(res.status).toBe(200)
    const rows = await db.query(`SELECT 1 FROM coupon_eligible_users WHERE coupon_id=$1 AND user_id=$2`, [couponId, userId])
    expect(rows.rows.length).toBe(1)
  })

  // --- eligible-users DELETE (coupons:write) ---
  it('eligible DELETE 403 for an admin lacking coupons:write', async () => {
    const res = await eligibleDELETE(await apiRequest('DELETE', `http://localhost/api/admin/coupons/${couponId}/eligible-users`, { sid: narrowSid, body: { user_id: userId } }) as any, { params: Promise.resolve({ id: couponId }) })
    expect(res.status).toBe(403)
  })

  it('eligible DELETE 400 when user_id is missing', async () => {
    const res = await eligibleDELETE(await apiRequest('DELETE', `http://localhost/api/admin/coupons/${couponId}/eligible-users`, { sid: fullSid, body: {} }) as any, { params: Promise.resolve({ id: couponId }) })
    expect(res.status).toBe(400)
  })

  it('eligible DELETE 200 removes the eligibility row', async () => {
    const res = await eligibleDELETE(await apiRequest('DELETE', `http://localhost/api/admin/coupons/${couponId}/eligible-users`, { sid: fullSid, body: { user_id: userId } }) as any, { params: Promise.resolve({ id: couponId }) })
    expect(res.status).toBe(200)
    const rows = await db.query(`SELECT 1 FROM coupon_eligible_users WHERE coupon_id=$1 AND user_id=$2`, [couponId, userId])
    expect(rows.rows.length).toBe(0)
  })

  // --- user-pool GET (customers:read) ---
  it('user-pool GET 401 without a session', async () => {
    const res = await poolGET(await apiRequest('GET', 'http://localhost/api/admin/coupons/user-pool?mode=all') as any)
    expect(res.status).toBe(401)
  })

  it('user-pool GET 403 for an admin lacking customers:read', async () => {
    const res = await poolGET(await apiRequest('GET', 'http://localhost/api/admin/coupons/user-pool?mode=all', { sid: narrowSid }) as any)
    expect(res.status).toBe(403)
  })

  it('user-pool GET 200 for mode=all returns real users + count', async () => {
    const res = await poolGET(await apiRequest('GET', 'http://localhost/api/admin/coupons/user-pool?mode=all', { sid: fullSid }) as any)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(Array.isArray(body.users)).toBe(true)
    expect(body.count).toBe(body.users.length)
  })

  it('user-pool GET 400 for an unknown segment', async () => {
    const res = await poolGET(await apiRequest('GET', 'http://localhost/api/admin/coupons/user-pool?mode=segment&segment=bogus', { sid: fullSid }) as any)
    expect(res.status).toBe(400)
  })

  it('user-pool GET 400 for an invalid mode', async () => {
    const res = await poolGET(await apiRequest('GET', 'http://localhost/api/admin/coupons/user-pool?mode=wat', { sid: fullSid }) as any)
    expect(res.status).toBe(400)
  })

  it('user-pool GET 200 for mode=segment&segment=lead (real query)', async () => {
    const res = await poolGET(await apiRequest('GET', 'http://localhost/api/admin/coupons/user-pool?mode=segment&segment=lead', { sid: fullSid }) as any)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(Array.isArray(body.users)).toBe(true)
  })

  it('user-pool GET picks the segments of the customers list', async () => {
    const pool = async (segment: string) => {
      const res = await poolGET(await apiRequest('GET', `http://localhost/api/admin/coupons/user-pool?mode=segment&segment=${segment}`, { sid: fullSid }) as any)
      expect([segment, res.status]).toEqual([segment, 200])
      return ((await res.json()).users as { id: string }[]).map(u => u.id)
    }
    const tag = crypto.randomBytes(4).toString('hex')
    const people: string[] = []
    const customer = async (orders: [number, string, string][]) => {
      const { rows } = await db.query(`INSERT INTO users (email, first_name, is_active) VALUES ($1, 'Pool', true) RETURNING id`, [`pool-${tag}-${people.length}@jeffi.test`])
      people.push(rows[0].id)
      for (const [i, [total, status, payment]] of orders.entries()) {
        await db.query(
          `INSERT INTO orders (order_number, user_id, status, payment_status, subtotal, total_amount, source) VALUES ($1, $2, $3, $4, $5, $5, 'online')`,
          [`POOL-${tag}-${people.length}-${i}`, rows[0].id, status, payment, total]
        )
      }
      return rows[0].id as string
    }
    try {
      const spender = await customer([[60000, 'granted', 'paid']])
      const owing = await customer([[60000, 'delivered', 'unpaid']])
      const cancelled = await customer([[60000, 'cancelled', 'refunded']])
      const company = await customer([])
      await db.query(`INSERT INTO customer_profiles (user_id, company_name) VALUES ($1, 'Pool Trading')`, [company])

      const vip = await pool('vip')
      expect([spender, owing, cancelled].map(id => vip.includes(id))).toEqual([true, false, false])
      const once = await pool('one_time')
      expect([spender, owing, cancelled].map(id => once.includes(id))).toEqual([true, true, false])
      const leads = await pool('lead')
      expect([spender, cancelled, company].map(id => leads.includes(id))).toEqual([false, true, true])
      expect(await pool('b2b')).toContain(company)
      for (const segment of ['loyal', 'repeat', 'new', 'at_risk', 'dormant']) await pool(segment)
    } finally {
      await db.query(`DELETE FROM orders WHERE user_id = ANY($1::uuid[])`, [people])
      await db.query(`DELETE FROM customer_profiles WHERE user_id = ANY($1::uuid[])`, [people])
      await db.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [people])
    }
  })

  it('user-pool GET 200 for mode=score (joins customer_health)', async () => {
    const res = await poolGET(await apiRequest('GET', 'http://localhost/api/admin/coupons/user-pool?mode=score&score_min=0&score_max=100', { sid: fullSid }) as any)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(Array.isArray(body.users)).toBe(true)
  })
})
