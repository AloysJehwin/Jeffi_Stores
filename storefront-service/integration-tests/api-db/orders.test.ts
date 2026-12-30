// @vitest-environment node
//
// DB-backed API test (jeffi_test tier) — storefront (public) orders routes.
// Covers the DB-direct read/write routes: GET /orders (list), GET/DELETE /orders/[id] (detail, cart-restore delete).
// Routes that hit external providers (track → Delhivery, cancel/refund/invoice, create-direct/draft → shipping+payment)
// are only exercised on their pre-provider guard paths (401/404) or skipped — see notes at the bottom of this file.
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, FIXTURES, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeCustomerSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

// The routes translate their messages; this tier has no setup file to stand in for next-intl.
vi.mock('next-intl/server', async () => (await import('../../../infra/shared/store-core/tests/helpers/next-intl')).server)

const MIGRATION = fs.readFileSync(path.resolve(__dirname, '../../database/migrations/2026-12-26_business_orders_their_account.sql'), 'utf8')

describe.skipIf(!API_DB_ENABLED)('storefront orders API (real DB)', () => {
  let listGET: (req: any) => Promise<Response>
  let detailGET: (req: any, ctx: any) => Promise<Response>
  let detailDELETE: (req: any, ctx: any) => Promise<Response>
  let trackGET: (req: any, ctx: any) => Promise<Response>
  let returnGET: (req: any, ctx: any) => Promise<Response>
  let policyGET: (req: any, ctx: any) => Promise<Response>
  let confirmPOST: (req: any, ctx: any) => Promise<Response>
  let rejectPOST: (req: any, ctx: any) => Promise<Response>
  let canAnswerForOrder: typeof import('@/lib/orders/order-owner').canAnswerForOrder
  let db: typeof import('@/lib/shared/db')
  let sid = ''
  let bizSid = ''
  let buyerSid = ''
  const userId = FIXTURES.customerId
  const p1 = FIXTURES.product1
  const p2 = FIXTURES.product2

  // Per-file seeded order ids (unique to avoid cross-file collisions).
  const sfx = uniqueSuffix()
  const confirmedId = `00000000-0000-4000-c111-${sfx.slice(0, 12)}`
  const draftId = `00000000-0000-4000-c222-${sfx.slice(0, 12)}`
  const deletableId = `00000000-0000-4000-c333-${sfx.slice(0, 12)}`
  const otherUserId = `00000000-0000-4000-c444-${sfx.slice(0, 12)}`
  const otherOrderId = `00000000-0000-4000-c555-${sfx.slice(0, 12)}`
  // No account on the order. Made out to our customer's email alone:
  const guestOrderId = `00000000-0000-4000-c666-${sfx.slice(0, 12)}`
  // To the email and the phone of an account: a business order, one staff typed, and that one's draft. Then the phone alone.
  const buyer = { id: `00000000-0000-4000-c888-${sfx.slice(0, 12)}`, email: `buyer-${sfx}@jeffi.test`, phone: String(9e9 + (parseInt(sfx.slice(0, 7), 16) % 1e9)) }
  const bizOrderId = `00000000-0000-4000-c777-${sfx.slice(0, 12)}`
  const typedId = `00000000-0000-4000-c999-${sfx.slice(0, 12)}`
  const typedDraftId = `00000000-0000-4000-caaa-${sfx.slice(0, 12)}`
  const phoneOnlyId = `00000000-0000-4000-cbbb-${sfx.slice(0, 12)}`
  // Business orders: to the buyer's mail address with another phone, and one from their request made out to a colleague.
  const mailOnlyId = `00000000-0000-4000-cccc-${sfx.slice(0, 12)}`
  const requestedId = `00000000-0000-4000-cddd-${sfx.slice(0, 12)}`
  const allOrderIds = [confirmedId, draftId, deletableId, otherOrderId, guestOrderId, bizOrderId, typedId, typedDraftId, phoneOnlyId, mailOnlyId, requestedId]

  async function seedOrder(
    id: string, uid: string | null, status: string, paymentStatus: string, num: string, source = 'online',
    to: { email: string | null; phone: string | null } = { email: 'apitest-customer@jeffi.test', phone: null }
  ) {
    await db.query(
      `INSERT INTO orders (id, order_number, user_id, customer_email, customer_phone, customer_name,
        status, payment_status, subtotal, total_amount, source, payment_mode)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'razorpay')`,
      [id, num, uid, to.email, to.phone, 'API Customer', status, paymentStatus, 100, 100, source]
    )
  }

  // A change of the order's items waiting for the customer's answer.
  async function seedChange(orderId: string) {
    const row = await db.queryOne<{ id: string }>(
      `INSERT INTO order_adjustments (order_id, settlement_type, net_diff, old_subtotal, new_subtotal, old_total, new_total)
       VALUES ($1,'none',-50,100,50,100,50) RETURNING id`,
      [orderId]
    )
    return row!.id
  }
  const changeStatus = async (id: string) => (await db.queryOne<{ status: string }>('SELECT status FROM order_adjustments WHERE id = $1', [id]))!.status
  let guestChange = ''
  let bizChange = ''

  async function seedItem(orderId: string, productId: string, name: string, qty: number, price: number) {
    await db.query(
      `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price, buy_mode, is_digital)
       VALUES ($1,$2,$3,$4,$5,$6,'unit',false)`,
      [orderId, productId, name, qty, price, price * qty]
    )
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    const auth = await import('@/lib/auth/auth-sessions')
    listGET = (await import('@storefront/app/api/(public)/orders/route')).GET as any
    const detail = await import('@storefront/app/api/(public)/orders/[id]/route')
    detailGET = detail.GET as any
    detailDELETE = detail.DELETE as any
    trackGET = (await import('@storefront/app/api/(public)/orders/[id]/track/route')).GET as any
    returnGET = (await import('@storefront/app/api/(public)/orders/[id]/return/route')).GET as any
    policyGET = (await import('@storefront/app/api/(public)/orders/[id]/return-policy/route')).GET as any
    confirmPOST = (await import('@storefront/app/api/(public)/orders/[id]/adjustments/[adjId]/confirm/route')).POST as any
    rejectPOST = (await import('@storefront/app/api/(public)/orders/[id]/adjustments/[adjId]/reject/route')).POST as any
    ;({ canAnswerForOrder } = await import('@/lib/orders/order-owner'))
    ;({ sid } = await makeCustomerSession(auth, userId))

    // A second user that owns otherOrderId — proves ownership scoping (404 for our customer).
    await db.query(
      `INSERT INTO users (id, email, first_name, last_name, is_active) VALUES ($1,$2,'Other','User',true)`,
      [otherUserId, `other-${sfx}@jeffi.test`]
    )
    // Signed in to the shop and to the business portal.
    await db.query(`INSERT INTO users (id, email, phone, first_name, last_name, is_active) VALUES ($1,$2,$3,'Asha','Rao',true)`, [buyer.id, buyer.email, buyer.phone])
    ;({ sid: buyerSid } = await makeCustomerSession(auth, buyer.id))
    ;({ sid: bizSid } = await auth.createSession({ principalType: 'business', principalId: buyer.id, ttlSeconds: 3600 }))

    // Clean leftover rows from a prior run, then seed fresh.
    await db.query(`DELETE FROM order_adjustments WHERE order_id = ANY($1::uuid[])`, [allOrderIds]).catch(() => {})
    await db.query(`DELETE FROM order_items WHERE order_id = ANY($1::uuid[])`, [allOrderIds]).catch(() => {})
    await db.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [allOrderIds]).catch(() => {})
    await db.query(`DELETE FROM cart_items WHERE user_id = $1 AND product_id = ANY($2::uuid[])`, [userId, [p1, p2]]).catch(() => {})

    await seedOrder(confirmedId, userId, 'confirmed', 'paid', `ORD-SFT-${sfx}-A`)
    await seedItem(confirmedId, p1, 'API Test Bolt', 2, 50)
    await seedOrder(draftId, userId, 'draft', 'unpaid', `ORD-SFT-${sfx}-D`)
    await seedOrder(deletableId, userId, 'pending', 'unpaid', `ORD-SFT-${sfx}-X`)
    await seedItem(deletableId, p1, 'API Test Bolt', 3, 50)
    await seedItem(deletableId, p2, 'API Test Nut', 1, 25)
    await seedOrder(otherOrderId, otherUserId, 'confirmed', 'paid', `ORD-SFT-${sfx}-O`)
    await seedOrder(guestOrderId, null, 'confirmed', 'paid', `ORD-SFT-${sfx}-G`)
    await seedOrder(bizOrderId, null, 'confirmed', 'unpaid', `ORD-SFT-${sfx}-B`, 'business', buyer)
    await seedOrder(typedId, null, 'delivered', 'paid', `ORD-SFT-${sfx}-T`, 'offline', buyer)
    await seedItem(typedId, p1, 'API Test Bolt', 2, 50)
    await seedOrder(typedDraftId, null, 'draft', 'unpaid', `ORD-SFT-${sfx}-TD`, 'offline', buyer)
    await seedOrder(phoneOnlyId, null, 'delivered', 'paid', `ORD-SFT-${sfx}-P`, 'business', { email: `someone-${sfx}@jeffi.test`, phone: buyer.phone })
    await seedOrder(mailOnlyId, null, 'delivered', 'paid', `ORD-SFT-${sfx}-M`, 'business', { email: buyer.email, phone: '9000000098' })
    await seedOrder(requestedId, null, 'delivered', 'paid', `ORD-SFT-${sfx}-R`, 'business', { email: `colleague-${sfx}@jeffi.test`, phone: null })
    guestChange = await seedChange(guestOrderId)
    bizChange = await seedChange(bizOrderId)
  })

  afterAll(async () => {
    await db.query(`DELETE FROM order_adjustments WHERE order_id = ANY($1::uuid[])`, [allOrderIds]).catch(() => {})
    await db.query(`DELETE FROM order_items WHERE order_id = ANY($1::uuid[])`, [allOrderIds]).catch(() => {})
    await db.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [allOrderIds]).catch(() => {})
    await db.query(`DELETE FROM cart_items WHERE user_id = $1 AND product_id = ANY($2::uuid[])`, [userId, [p1, p2]]).catch(() => {})
    await db.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [[otherUserId, buyer.id]]).catch(() => {})
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = ANY($1::uuid[]) AND principal_type IN ('customer','business')`, [[userId, buyer.id]]).catch(() => {})
    await endPool()
  })

  // ---- GET /orders (list) ----

  it('GET /orders 401 without a session', async () => {
    const res = await listGET(await apiRequest('GET', 'http://localhost/api/orders') as any)
    expect(res.status).toBe(401)
  })

  it('GET /orders returns the customer orders, excluding drafts', async () => {
    const res = await listGET(await apiRequest('GET', 'http://localhost/api/orders', { sid }) as any)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(Array.isArray(body.orders)).toBe(true)
    const ids = body.orders.map((o: any) => o.id)
    expect(ids).toContain(confirmedId)
    expect(ids).toContain(deletableId)
    // Draft is filtered by `status != 'draft'`, and the other user's order never matches.
    expect(ids).not.toContain(draftId)
    expect(ids).not.toContain(otherOrderId)
    // The confirmed order carries its seeded item.
    const confirmed = body.orders.find((o: any) => o.id === confirmedId)
    expect(confirmed.order_items.length).toBe(1)
    expect(confirmed.order_items[0].product_id).toBe(p1)
    expect(Number(confirmed.order_items[0].quantity)).toBe(2)
  })

  it('GET /orders paginates (page=2 of our seeded set is empty but well-formed)', async () => {
    const res = await listGET(await apiRequest('GET', 'http://localhost/api/orders?page=2', { sid }) as any)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.page).toBe(2)
    expect(body.pageSize).toBe(10)
    expect(typeof body.total).toBe('number')
  })

  // ---- GET /orders/[id] (detail) ----

  it('GET /orders/[id] 401 without a session', async () => {
    const res = await detailGET(await apiRequest('GET', `http://localhost/api/orders/${confirmedId}`) as any, {
      params: Promise.resolve({ id: confirmedId }),
    })
    expect(res.status).toBe(401)
  })

  it('GET /orders/[id] 404 for an order owned by another user', async () => {
    const res = await detailGET(await apiRequest('GET', `http://localhost/api/orders/${otherOrderId}`, { sid }) as any, {
      params: Promise.resolve({ id: otherOrderId }),
    })
    expect(res.status).toBe(404)
  })

  it('GET /orders/[id] 404 for a draft (hidden by status != draft)', async () => {
    const res = await detailGET(await apiRequest('GET', `http://localhost/api/orders/${draftId}`, { sid }) as any, {
      params: Promise.resolve({ id: draftId }),
    })
    expect(res.status).toBe(404)
  })

  it('GET /orders/[id] returns the real order with items for the owner', async () => {
    const res = await detailGET(await apiRequest('GET', `http://localhost/api/orders/${confirmedId}`, { sid }) as any, {
      params: Promise.resolve({ id: confirmedId }),
    })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.order.id).toBe(confirmedId)
    expect(body.order.status).toBe('confirmed')
    expect(body.order.paymentStatus).toBe('paid')
    expect(body.order.totalAmount).toBe(100)
    expect(body.order.items.length).toBe(1)
    expect(body.order.items[0].productId).toBe(p1)
    // detail route returns quantity straight from numeric(10,3) → string '2.000'
    expect(Number(body.order.items[0].quantity)).toBe(2)
  })

  // Staff typed it for a customer, or its buyer had no account: made out to an account's mail address and phone. The mail
  // address alone is enough for a business order in the portal; the phone alone never is.
  it('every order "My Orders" lists opens, with its tracking, return policy and return, and no other does', async () => {
    const ask = async (route: (req: any, ctx: any) => Promise<Response>, id: string, portal: boolean) => {
      const req = await apiRequest('GET', `http://localhost/api/orders/${id}`, portal ? { sid: bizSid, headers: { 'X-Auth-Portal': 'business' } } : { sid: buyerSid })
      const res = await route(req as any, { params: Promise.resolve({ id }) })
      return { status: res.status, body: await res.json() }
    }
    const listed = async (portal: boolean) => (await ask(listGET, '', portal)).body.orders.map((o: any) => o.id).sort()
    expect(await listed(false)).toEqual([typedId])
    expect(await listed(true)).toEqual([bizOrderId, typedId, mailOnlyId].sort())

    for (const portal of [false, true]) {
      const mine = await listed(portal)
      for (const id of [typedId, bizOrderId, mailOnlyId, typedDraftId, phoneOnlyId, guestOrderId, otherOrderId]) {
        const status = mine.includes(id) ? 200 : 404
        expect((await ask(detailGET, id, portal)).status).toBe(status)
        expect((await ask(trackGET, id, portal)).status).toBe(status)
        expect(Object.values((await ask(returnGET, id, portal)).body.returnableLines ?? {})).toEqual(id === typedId ? [100] : [])
      }
    }
    expect((await ask(policyGET, typedId, false)).status).toBe(200)
    expect((await ask(policyGET, bizOrderId, false)).status).toBe(404)
  })

  it('an order made from a quotation request gets the account that asked, once, and one that has an account keeps it', async () => {
    const quoted = async (orderId: string, no: number) => {
      const q = (await db.queryOne<{ id: string }>(`INSERT INTO quotations (quote_number, status, converted_order_id) VALUES ($1,'final',$2) RETURNING id`, [`QT-SFT-${sfx}-${no}`, orderId]))!
      await db.query(`INSERT INTO business_rfqs (rfq_number, user_id, status, converted_quotation_id) VALUES ($1,$2,'converted',$3)`, [`RFQ-SFT-${sfx}-${no}`, buyer.id, q.id])
    }
    const stands = async () => db.queryMany('SELECT id, user_id, updated_at FROM orders WHERE id = ANY($1::uuid[]) ORDER BY id', [[otherOrderId, requestedId, mailOnlyId]])
    try {
      await quoted(requestedId, 1)
      await quoted(otherOrderId, 2)
      const before = await stands()
      expect(await canAnswerForOrder(requestedId, buyer.id, true)).toBe(false)
      for (const _ of [1, 2]) {
        await db.query(MIGRATION)
        expect(await stands()).toEqual(before.map((o: any) => (o.id === requestedId ? { ...o, user_id: buyer.id } : o)))
      }
      expect(await canAnswerForOrder(requestedId, buyer.id, true)).toBe(true)
      expect((await db.queryOne<any>(`SELECT tgenabled FROM pg_trigger WHERE tgname = 'update_orders_updated_at' AND tgrelid = 'public.orders'::regclass`))!.tgenabled).toBe('O')
    } finally {
      await db.query('DELETE FROM business_rfqs WHERE user_id = $1', [buyer.id])
      await db.query('DELETE FROM quotations WHERE quote_number LIKE $1', [`QT-SFT-${sfx}-%`])
      await db.query('UPDATE orders SET user_id = NULL WHERE id = $1', [requestedId])
    }
  })

  // ---- DELETE /orders/[id] (delete pending/unpaid + restore to cart) ----

  it('DELETE /orders/[id] 401 without a session', async () => {
    const res = await detailDELETE(await apiRequest('DELETE', `http://localhost/api/orders/${deletableId}`) as any, {
      params: Promise.resolve({ id: deletableId }),
    })
    expect(res.status).toBe(401)
  })

  it('DELETE /orders/[id] 404 for a non-owned order', async () => {
    const res = await detailDELETE(await apiRequest('DELETE', `http://localhost/api/orders/${otherOrderId}`, { sid }) as any, {
      params: Promise.resolve({ id: otherOrderId }),
    })
    expect(res.status).toBe(404)
  })

  it('DELETE /orders/[id] 400 when the order is not in a deletable state (confirmed+paid)', async () => {
    const res = await detailDELETE(await apiRequest('DELETE', `http://localhost/api/orders/${confirmedId}`, { sid }) as any, {
      params: Promise.resolve({ id: confirmedId }),
    })
    expect(res.status).toBe(400)
    // Real side-effect check: the order still exists (nothing deleted).
    const row = await db.queryOne('SELECT id FROM orders WHERE id = $1', [confirmedId])
    expect(row).toBeTruthy()
  })

  it('DELETE /orders/[id] removes a pending/unpaid order and restores its items to the cart', async () => {
    const res = await detailDELETE(await apiRequest('DELETE', `http://localhost/api/orders/${deletableId}`, { sid }) as any, {
      params: Promise.resolve({ id: deletableId }),
    })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.deleted).toBe(true)
    // The order row is gone.
    const gone = await db.queryOne('SELECT id FROM orders WHERE id = $1', [deletableId])
    expect(gone).toBeNull()
    // Both non-digital items are back in the cart for this user.
    const cart = await db.queryMany<{ product_id: string; quantity: string }>(
      'SELECT product_id, quantity FROM cart_items WHERE user_id = $1 AND product_id = ANY($2::uuid[])',
      [userId, [p1, p2]]
    )
    const cartIds = cart.map(c => c.product_id)
    expect(cartIds).toContain(p1)
    expect(cartIds).toContain(p2)
    const bolt = cart.find(c => c.product_id === p1)
    expect(Number(bolt!.quantity)).toBe(3)
  })

  // ---- GET /orders/[id]/track (pre-provider guards only; trackOrder → Delhivery is external) ----

  it('GET /orders/[id]/track 401 without a session', async () => {
    const res = await trackGET(await apiRequest('GET', `http://localhost/api/orders/${confirmedId}/track`) as any, {
      params: Promise.resolve({ id: confirmedId }),
    })
    expect(res.status).toBe(401)
  })

  it('GET /orders/[id]/track 404 for a non-owned order (before any courier call)', async () => {
    const res = await trackGET(await apiRequest('GET', `http://localhost/api/orders/${otherOrderId}/track`, { sid }) as any, {
      params: Promise.resolve({ id: otherOrderId }),
    })
    expect(res.status).toBe(404)
  })

  // ---- POST /orders/[id]/adjustments/[adjId]/confirm|reject: only who can open the order answers its change ----

  const answer = async (route: (req: any, ctx: any) => Promise<Response>, orderId: string, adjId: string, portal = false) =>
    route(
      await apiRequest('POST', `http://localhost/api/orders/${orderId}/adjustments/${adjId}/x`, portal ? { sid: bizSid, headers: { 'X-Auth-Portal': 'business' } } : { sid }) as any,
      { params: Promise.resolve({ id: orderId, adjId }) }
    )

  it('tells who can answer for an order: their own, and as a business buyer a business order made out to them', async () => {
    expect(await canAnswerForOrder(confirmedId, userId, false)).toBe(true)
    expect(await canAnswerForOrder(otherOrderId, userId, true)).toBe(false)
    expect(await canAnswerForOrder(draftId, userId, false)).toBe(false)
    expect(await canAnswerForOrder(guestOrderId, userId, true)).toBe(false)
    expect(await canAnswerForOrder(typedId, buyer.id, false)).toBe(true)
    expect(await canAnswerForOrder(bizOrderId, buyer.id, false)).toBe(false)
    expect(await canAnswerForOrder(bizOrderId, buyer.id, true)).toBe(true)
    expect(await canAnswerForOrder(mailOnlyId, buyer.id, false)).toBe(false)
    expect(await canAnswerForOrder(mailOnlyId, buyer.id, true)).toBe(true)
    expect(await canAnswerForOrder(phoneOnlyId, buyer.id, true)).toBe(false)
  })

  it("a guest order's change can't be confirmed or declined from someone's account", async () => {
    expect((await answer(confirmPOST, guestOrderId, guestChange)).status).toBe(404)
    expect((await answer(rejectPOST, guestOrderId, guestChange)).status).toBe(404)
    expect((await answer(rejectPOST, guestOrderId, guestChange, true)).status).toBe(404)
    expect(await changeStatus(guestChange)).toBe('pending_customer')
  })

  it('the business buyer it is made out to declines it in the portal, once', async () => {
    expect((await answer(rejectPOST, bizOrderId, bizChange)).status).toBe(404)
    expect(await changeStatus(bizChange)).toBe('pending_customer')
    expect((await answer(rejectPOST, bizOrderId, bizChange, true)).status).toBe(200)
    expect(await changeStatus(bizChange)).toBe('rejected')
    expect((await answer(rejectPOST, bizOrderId, bizChange, true)).status).toBe(409)
    expect(await changeStatus(bizChange)).toBe('rejected')
  })
})
