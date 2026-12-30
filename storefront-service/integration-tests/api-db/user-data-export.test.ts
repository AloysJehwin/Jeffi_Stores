// @vitest-environment node
//
// DB-backed API test (jeffi_test tier): GET /api/user/data-export holds only the signed-in shopper's own rows.
// Two shoppers with an address and an order each; neither export may carry the other's rows, staff notes, SKUs or ids.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, FIXTURES, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeCustomerSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

// The routes translate their messages; this tier has no setup file to stand in for next-intl.
vi.mock('next-intl/server', async () => (await import('../../../infra/shared/store-core/tests/helpers/next-intl')).server)

describe.skipIf(!API_DB_ENABLED)('storefront data export API (real DB)', () => {
  let GET: (req: any) => Promise<Response>
  let db: typeof import('@/lib/shared/db')
  let redis: any
  let sidA = ''
  let sidB = ''
  let emailA = ''
  const userA = FIXTURES.customerId
  const sfx = uniqueSuffix()
  const id = (group: string) => `00000000-0000-4000-${group}-${sfx.slice(0, 12)}`
  const userB = id('d111')
  const addrA = id('d222')
  const addrB = id('d333')
  const orderA = id('d444')
  const orderB = id('d555')
  const draftA = id('d666')
  const orderIds = [orderA, orderB, draftA]
  const addressIds = [addrA, addrB]
  const emailB = `export-other-${sfx}@jeffi.test`
  const limitKeys = [`data-export:${userA}`, `data-export:${userB}`]

  async function seedOrder(orderId: string, uid: string, addressId: string, status: string, num: string, note: string | null) {
    await db.query(
      `INSERT INTO orders (id, order_number, user_id, customer_email, customer_name, status, payment_status, subtotal, total_amount,
         source, payment_mode, shipping_address_id, admin_notes)
       VALUES ($1,$2,$3,$4,'Export Shopper',$5,$6,100,100,'online','razorpay',$7,$8)`,
      [orderId, num, uid, uid === userA ? emailA : emailB, status, status === 'draft' ? 'unpaid' : 'paid', addressId, note]
    )
    await db.query(
      `INSERT INTO order_items (order_id, product_id, product_name, product_sku, quantity, unit_price, total_price, buy_mode, is_digital)
       VALUES ($1,$2,$3,$4,1,100,100,'unit',false)`,
      [orderId, FIXTURES.product1, `Export Item ${num}`, `SKU-${sfx}-${num}`]
    )
  }

  async function cleanup() {
    await db.query(`DELETE FROM order_items WHERE order_id = ANY($1::uuid[])`, [orderIds]).catch(() => {})
    await db.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [orderIds]).catch(() => {})
    await db.query(`DELETE FROM addresses WHERE id = ANY($1::uuid[])`, [addressIds]).catch(() => {})
    for (const key of limitKeys) await Promise.resolve(redis.del(key)).catch(() => {})
  }

  async function download(sid?: string) {
    const res = await GET((await apiRequest('GET', 'http://localhost/api/user/data-export', sid ? { sid } : {})) as any)
    const text = res.status === 200 ? await res.text() : ''
    return { res, text, body: text ? JSON.parse(text) : null }
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    redis = (await import('@/lib/shared/redis')).default
    const auth = await import('@/lib/auth/auth-sessions')
    GET = (await import('@storefront/app/api/(public)/user/data-export/route')).GET as any
    emailA = ((await db.queryOne<{ email: string }>(`SELECT email FROM users WHERE id = $1`, [userA]))?.email ?? '') as string

    await cleanup()
    await db.query(`INSERT INTO users (id, email, first_name, last_name, is_active) VALUES ($1,$2,'Other','Shopper',true)`, [userB, emailB])
    await db.query(
      `INSERT INTO addresses (id, user_id, full_name, phone, address_line1, city, state, postal_code)
       VALUES ($1,$2,'Export Owner','0000000000',$3,'Pune','Maharashtra','411001'),
              ($4,$5,'Export Other','0000000000',$6,'Raipur','Chhattisgarh','492001')`,
      [addrA, userA, `${sfx} Owner Lane`, addrB, userB, `${sfx} Other Lane`]
    )
    await seedOrder(orderA, userA, addrA, 'confirmed', `ORD-EXP-${sfx}-A`, `staff only ${sfx}`)
    await seedOrder(draftA, userA, addrA, 'draft', `ORD-EXP-${sfx}-D`, null)
    await seedOrder(orderB, userB, addrB, 'confirmed', `ORD-EXP-${sfx}-B`, null)
    await db.query(`UPDATE orders SET awb_number = $2, courier_name = 'DHL Paket', shipping_provider = 'manual' WHERE id = $1`, [orderA, `AWB-${sfx}`])
    ;({ sid: sidA } = await makeCustomerSession(auth, userA))
    ;({ sid: sidB } = await makeCustomerSession(auth, userB))
  })

  afterAll(async () => {
    await cleanup()
    await db.query(`DELETE FROM users WHERE id = $1`, [userB]).catch(() => {})
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = ANY($1::uuid[]) AND principal_type='customer'`, [[userA, userB]]).catch(() => {})
    await endPool()
  })

  it('401 without a session', async () => {
    expect((await download()).res.status).toBe(401)
  })

  it('downloads the shopper’s own profile, address and orders, without drafts', async () => {
    const { res, body } = await download(sidA)
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Disposition')).toContain('attachment')
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
    expect(body.profile.email).toBe(emailA)
    expect(body.addresses.map((a: any) => a.address_line1)).toContain(`${sfx} Owner Lane`)
    const numbers = body.orders.map((o: any) => o.order_number)
    expect(numbers).toContain(`ORD-EXP-${sfx}-A`)
    expect(numbers).not.toContain(`ORD-EXP-${sfx}-D`)
    const order = body.orders.find((o: any) => o.order_number === `ORD-EXP-${sfx}-A`)
    expect(order.items).toEqual([expect.objectContaining({ product_name: `Export Item ORD-EXP-${sfx}-A`, quantity: 1 })])
    expect(order.shipping_address).toMatchObject({ address_line1: `${sfx} Owner Lane`, city: 'Pune' })
    expect(typeof order.currency).toBe('string')
    expect(order).toMatchObject({ courier_name: 'DHL Paket', tracking_number: `AWB-${sfx}` })
  })

  it('never carries a second user’s rows, staff notes, SKUs or internal ids', async () => {
    const a = await download(sidA)
    const b = await download(sidB)
    expect(a.res.status).toBe(200)
    expect(b.res.status).toBe(200)

    for (const leak of [emailB, `${sfx} Other Lane`, `ORD-EXP-${sfx}-B`]) expect(a.text).not.toContain(leak)
    for (const leak of [emailA, `${sfx} Owner Lane`, `ORD-EXP-${sfx}-A`, `ORD-EXP-${sfx}-D`]) expect(b.text).not.toContain(leak)
    expect(b.body.orders.map((o: any) => o.order_number)).toEqual([`ORD-EXP-${sfx}-B`])

    for (const { text, body } of [a, b]) {
      expect(text).not.toContain(`staff only ${sfx}`)
      expect(text).not.toContain(`SKU-${sfx}`)
      expect(body.profile).not.toHaveProperty('id')
      // The shared fixture customer's own id is left out: a picture URL may carry it.
      for (const rowId of [userB, ...addressIds, ...orderIds]) expect(text).not.toContain(rowId)
    }
  })
})
