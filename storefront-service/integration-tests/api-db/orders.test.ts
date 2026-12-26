// @vitest-environment node
//
// DB-backed API test (jeffi_test tier) — storefront (public) orders routes.
// Covers the DB-direct read/write routes: GET /orders (list), GET/DELETE /orders/[id] (detail, cart-restore delete).
// Routes that hit external providers (track → Delhivery, cancel/refund/invoice, create-direct/draft → shipping+payment)
// are only exercised on their pre-provider guard paths (401/404) or skipped — see notes at the bottom of this file.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, FIXTURES, uniqueSuffix } from '../../../packages/store-core/integration-tests/db/harness'
import { makeCustomerSession, apiRequest, endPool } from '../../../packages/store-core/integration-tests/db/helpers'

// The routes translate their messages; this tier has no setup file to stand in for next-intl.
vi.mock('next-intl/server', async () => (await import('../../../packages/store-core/tests/helpers/next-intl')).server)

describe.skipIf(!API_DB_ENABLED)('storefront orders API (real DB)', () => {
  let listGET: (req: any) => Promise<Response>
  let detailGET: (req: any, ctx: any) => Promise<Response>
  let detailDELETE: (req: any, ctx: any) => Promise<Response>
  let trackGET: (req: any, ctx: any) => Promise<Response>
  let confirmPOST: (req: any, ctx: any) => Promise<Response>
  let rejectPOST: (req: any, ctx: any) => Promise<Response>
  let canAnswerForOrder: typeof import('@/lib/orders/order-owner').canAnswerForOrder
  let db: typeof import('@/lib/shared/db')
  let sid = ''
  let bizSid = ''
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
  // No account on the order: a guest's, and a business order staff made out to our customer's email.
  const guestOrderId = `00000000-0000-4000-c666-${sfx.slice(0, 12)}`
  const bizOrderId = `00000000-0000-4000-c777-${sfx.slice(0, 12)}`
  const allOrderIds = [confirmedId, draftId, deletableId, otherOrderId, guestOrderId, bizOrderId]

  async function seedOrder(id: string, uid: string | null, status: string, paymentStatus: string, num: string, source = 'online') {
    await db.query(
      `INSERT INTO orders (id, order_number, user_id, customer_email, customer_phone, customer_name,
        status, payment_status, subtotal, total_amount, source, payment_mode)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'razorpay')`,
      [id, num, uid, 'apitest-customer@jeffi.test', null, 'API Customer', status, paymentStatus, 100, 100, source]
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
    confirmPOST = (await import('@storefront/app/api/(public)/orders/[id]/adjustments/[adjId]/confirm/route')).POST as any
    rejectPOST = (await import('@storefront/app/api/(public)/orders/[id]/adjustments/[adjId]/reject/route')).POST as any
    ;({ canAnswerForOrder } = await import('@/lib/orders/order-owner'))
    ;({ sid } = await makeCustomerSession(auth, userId))
    // The same person signed in to the business portal.
    ;({ sid: bizSid } = await auth.createSession({ principalType: 'business', principalId: userId, ttlSeconds: 3600 }))

    // A second user that owns otherOrderId — proves ownership scoping (404 for our customer).
    await db.query(
      `INSERT INTO users (id, email, first_name, last_name, is_active) VALUES ($1,$2,'Other','User',true)`,
      [otherUserId, `other-${sfx}@jeffi.test`]
    )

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
    await seedOrder(bizOrderId, null, 'confirmed', 'unpaid', `ORD-SFT-${sfx}-B`, 'business')
    guestChange = await seedChange(guestOrderId)
    bizChange = await seedChange(bizOrderId)
  })

  afterAll(async () => {
    await db.query(`DELETE FROM order_adjustments WHERE order_id = ANY($1::uuid[])`, [allOrderIds]).catch(() => {})
    await db.query(`DELETE FROM order_items WHERE order_id = ANY($1::uuid[])`, [allOrderIds]).catch(() => {})
    await db.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [allOrderIds]).catch(() => {})
    await db.query(`DELETE FROM cart_items WHERE user_id = $1 AND product_id = ANY($2::uuid[])`, [userId, [p1, p2]]).catch(() => {})
    await db.query(`DELETE FROM users WHERE id = $1`, [otherUserId]).catch(() => {})
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type IN ('customer','business')`, [userId]).catch(() => {})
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
    expect(await canAnswerForOrder(bizOrderId, userId, false)).toBe(false)
    expect(await canAnswerForOrder(bizOrderId, userId, true)).toBe(true)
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
