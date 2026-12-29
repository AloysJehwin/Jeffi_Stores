// @vitest-environment node
//
// DB-backed (jeffi_test): a business buyer's order in an Indian store carries the GSTIN of its account, whichever way it
// was placed, through the real routes and writers: its invoice then names it and GSTR-1 lists the sale under B2B. And
// the tax an order takes, CGST and SGST or IGST, is that of the state these papers name, also after its address changed.
import { randomUUID } from 'node:crypto'
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, FIXTURES, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeCustomerSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

vi.mock('next-intl/server', async () => (await import('../../../infra/shared/store-core/tests/helpers/next-intl')).server)
// The document service (quotations, invoices) on the same connections.
vi.mock('@jeffi/tenancy', async orig => {
  const { query, queryOne, queryMany, withTransaction } = await import('@/lib/shared/db')
  return { ...(await orig<object>()), query, queryOne, queryMany, withTransaction }
})
// The store sits in Tamil Nadu and charges GST; its stock isn't what is tried here.
const store = vi.hoisted(() => async (orig: () => Promise<unknown>) => {
  const real = (await orig()) as typeof import('@/lib/catalog/site-controls')
  return {
    ...real,
    getFeatureFlags: async () => ({ ...(await real.getFeatureFlags()), gstEnabled: true, codEnabled: true, inventoryValidationEnabled: false }),
    getBusinessValues: async () => ({ ...(await real.getBusinessValues()), businessStateCode: '33' }),
  }
})
vi.mock('@/lib/catalog/site-controls', store)
vi.mock('../../../document-service/src/lib/site-controls', store)
// The carrier, and what follows an order: mails, its draft invoice, its way to processing.
vi.mock('@/lib/shipping/serviceability', () => ({ checkoutServiceability: async () => ({ serviceable: true, cod: true }) }))
vi.mock('@/lib/shared/mail-audit', () => ({ sendAuditedMail: async () => ({ messageId: 'test' }) }))
vi.mock('@/lib/documents/invoice', () => ({ createDraftInvoice: async () => {}, generateOrderInvoice: async () => {} }))
vi.mock('@/lib/orders/placement', async orig => ({ ...(await orig<object>()), afterOrderPlaced: async () => {} }))

const GSTIN = '33AAAPS1234S1ZH'
const GSTIN_KARNATAKA = '29AAAPS1234S1ZH'
// As the checkout page sends a saved address.
const CHENNAI = {
  fullName: 'Asha Traders', addressLine1: '4 Mount Road', addressLine2: null, landmark: null, city: 'Chennai', state: 'Tamil Nadu',
  postalCode: '600002', country: 'India', phone: '9000000001',
}
const BENGALURU = { ...CHENNAI, addressLine1: '12 Residency Road', city: 'Bengaluru', state: 'Karnataka', postalCode: '560025' }

describe.skipIf(!API_DB_ENABLED)("a business buyer's GSTIN on their orders (real DB)", () => {
  const sfx = uniqueSuffix()
  const userId = randomUUID()
  let product = ''
  let installation = ''
  let inShop = ''
  let inPortal = ''
  let db: typeof import('@/lib/shared/db')

  const rows = async (sql: string, params: unknown[] = []) => (await db.query(sql, params as any[])).rows as any[]
  const accountGstin = (typed: string) => db.query(`UPDATE business_profiles SET gst_number = $2 WHERE user_id = $1`, [userId, typed])
  const toCart = async (addons: string[] = []) => {
    await db.query(`DELETE FROM cart_items WHERE user_id = $1`, [userId])
    await db.query(
      `INSERT INTO cart_items (user_id, product_id, quantity, price_at_addition, buy_mode, addon_ids) VALUES ($1, $2, 1, 1180, 'unit', $3)`,
      [userId, product, addons]
    )
  }
  const savedAddress = async (a: typeof CHENNAI): Promise<string> =>
    (await rows(
      `INSERT INTO addresses (user_id, full_name, phone, address_line1, city, state, postal_code, country) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [userId, a.fullName, a.phone, a.addressLine1, a.city, a.state, a.postalCode, a.country]
    ))[0].id

  async function answered(res: Response) {
    const answer = await res.json()
    expect(res.status, JSON.stringify(answer)).toBe(200)
    return answer
  }
  /** A request of the buyer's own, from the portal unless said otherwise. */
  async function send(route: (req: any, ctx?: any) => Promise<Response>, body: unknown, sid = inPortal, params = {}) {
    const req = await apiRequest('POST', 'http://localhost/api/test', { sid, body, headers: sid === inPortal ? { 'x-auth-portal': 'business' } : {} })
    return answered(await route(req, { params: Promise.resolve(params) }))
  }
  /** Staff's, in the document service. */
  async function staff(route: unknown, id: string) {
    const claims = { internal: true, adminId: FIXTURES.adminId, role: 'administrator', scopes: [] }
    const req = Object.assign(new Request('http://localhost/x', { method: 'POST', body: '{}' }), { claims })
    return answered(await (route as (req: any, ctx: any) => Promise<Response>)(req, { params: Promise.resolve({ id }) }))
  }

  async function fromCart(paymentMethod: string, to = CHENNAI, sid = inPortal, addons: string[] = []): Promise<string> {
    await toCart(addons)
    const { POST } = await import('@storefront/app/api/(public)/orders/create/route')
    return (await send(POST, { paymentMethod, shippingAddress: to }, sid)).order.id
  }

  async function boughtNow(to = CHENNAI): Promise<string> {
    const { POST } = await import('@storefront/app/api/(public)/orders/create-direct/route')
    return (await send(POST, { paymentMethod: 'manual', item: { productId: product, qty: 1 }, shippingAddress: to })).order.id
  }

  /** What every online payment ends in. */
  async function paidOnline(to = CHENNAI): Promise<string> {
    await toCart()
    const { loadActiveCart, cartSubtotal, cartTaxAmount, commitOrder } = await import('@/lib/orders/order-commit')
    const cartItems = await loadActiveCart(userId)
    const [user] = await rows(`SELECT * FROM users WHERE id = $1`, [userId])
    const order = await commitOrder({
      mode: 'cart', userId, user, addressId: await savedAddress(to), cartItems, subtotal: cartSubtotal(cartItems, true), taxAmount: cartTaxAmount(cartItems, true),
      appliedDiscount: 0, businessDiscountAmount: 0, shippingAmount: 0, codFeeAmount: 0, notes: null, couponId: null,
      paymentRecord: { gatewayOrderId: `order_${randomUUID()}`, paymentId: `pay_${randomUUID()}`, signature: '', amountPaise: 118000 },
    })
    return order.id
  }

  async function subscribed(to = CHENNAI): Promise<string> {
    const [{ id }] = await rows(
      `INSERT INTO subscriptions (user_id, product_id, interval_minutes, next_renewal_at, unit_price_paise, gst_rate, hsn_code, address_id, address_snapshot)
       VALUES ($1, $2, 43200, NOW(), 118000, 18, '8467', $3, (SELECT to_jsonb(a) FROM addresses a WHERE a.id = $3)) RETURNING id`,
      [userId, product, await savedAddress(to)]
    )
    const { commitCycle } = await import('@/lib/subscriptions/cycle')
    return (await commitCycle({ subscriptionId: id, paymentId: `pay_${randomUUID()}`, amountPaise: 118000 })).orderId!
  }

  /** The buyer accepts an offer in the portal; staff make the quotation of it, and the invoice of that. */
  async function quoted(): Promise<string> {
    const [{ id }] = await rows(`INSERT INTO business_rfqs (rfq_number, user_id, status) VALUES ($1, $2, 'negotiating') RETURNING id`, [`RFQ-${randomUUID()}`, userId])
    await db.query(`INSERT INTO business_rfq_items (rfq_id, product_id, description, quantity, unit, requested_price) VALUES ($1, $2, 'Drill', 1, 'Nos', 1180)`, [id, product])
    const { POST: respond } = await import('@storefront/app/api/(public)/business/rfqs/[id]/respond/route')
    expect(await send(respond, { action: 'accept' }, inPortal, { id })).toMatchObject({ newStatus: 'offer_accepted' })
    const { quotationId } = await staff((await import('../../../document-service/src/admin/quotations/rfq-convert')).POST, id)
    // Without an address to write to: no mail goes out.
    await db.query(`UPDATE quotations SET status = 'final', consignee_email = NULL WHERE id = $1`, [quotationId])
    await staff((await import('../../../document-service/src/admin/quotations/convert-to-invoice')).POST, quotationId)
    return (await rows(`SELECT converted_order_id AS id FROM quotations WHERE id = $1`, [quotationId]))[0].id
  }

  /** The order's invoice as its page and PDF are drawn from it, and its line in GSTR-1's two tables. */
  async function papers(orderId: string) {
    const [order] = await rows(`SELECT invoice_number, view_token FROM orders WHERE id = $1`, [orderId])
    const { issueOrderInvoice } = await import('@/lib/orders/issue-invoice')
    const number = order.invoice_number ?? (await db.withTransaction(c => issueOrderInvoice(c, orderId))).invoiceNumber
    const { loadInvoice } = await import('../../../document-service/src/tenant/loaders')
    const { getGstr1 } = await import('@/lib/gst/returns')
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
    const report = await getGstr1(day(-1), day(1))
    const listed = (table: 'b2b' | 'b2c') => report[table].filter(r => r.invoice_number === number)
    return { invoice: (await loadInvoice(order.view_token))!.order, b2b: listed('b2b'), b2c: listed('b2c') }
  }

  /** The order's tax and total, and the same tax summed over its lines and the services bought with them. */
  const taxOf = async (orderId: string) =>
    (await rows(
      `SELECT o.is_igst, o.cgst_amount::float8 AS cgst, o.sgst_amount::float8 AS sgst, o.igst_amount::float8 AS igst, o.total_amount::float8 AS total,
              (SELECT json_build_array(SUM(l.cgst_amount), SUM(l.sgst_amount), SUM(l.igst_amount))
                 FROM (SELECT cgst_amount, sgst_amount, igst_amount FROM order_items WHERE order_id = o.id
                       UNION ALL SELECT cgst_amount, sgst_amount, igst_amount FROM order_item_addons WHERE order_id = o.id) l) AS lines
         FROM orders o WHERE o.id = $1`,
      [orderId]
    ))[0]

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    await db.query(`INSERT INTO users (id, email, first_name, last_name, user_type) VALUES ($1, $2, 'Asha', 'Rao', 'business')`, [userId, `gstin-${sfx}@jeffi.test`])
    await db.query(
      `INSERT INTO business_profiles (user_id, company_name, gst_number, business_address, industry, approval_status)
       VALUES ($1, 'Asha Traders', '', '4 Mount Road, Chennai, Tamil Nadu, 600002', 'Retail', 'approved')`,
      [userId]
    )
    ;[{ id: product }] = await rows(
      `INSERT INTO products (sku, name, slug, base_price, price_ex_gst, gst_percentage, hsn_code, weight_grams, inventory_quantity, is_active, is_cod_allowed, stock_status)
       VALUES ($1, 'Drill', $1, 1180, 1000, 18, '8467', 500, 100, true, true, 'In Stock') RETURNING id`,
      [`gstin-${sfx}`]
    )
    ;[{ id: installation }] = await rows(
      `INSERT INTO product_addons (product_id, kind, name, price, gst_rate, hsn_code) VALUES ($1, 'service', 'Installation', 354, 18, '998719') RETURNING id`,
      [product]
    )
    const auth = await import('@/lib/auth/auth-sessions')
    ;({ sid: inShop } = await makeCustomerSession(auth, userId))
    ;({ sid: inPortal } = await auth.createSession({ principalType: 'business', principalId: userId, ttlSeconds: 3600, approvalStatus: 'approved' }))
  }, 60_000)

  afterAll(async () => {
    const orders = `(SELECT id FROM orders WHERE user_id = $1)`
    const quotations = `(SELECT converted_quotation_id FROM business_rfqs WHERE user_id = $1)`
    // The invoice of a quotation has an address row of its own, which belongs to nobody.
    const typed = await rows(`SELECT a.id FROM orders o JOIN addresses a ON a.id = o.shipping_address_id WHERE o.user_id = $1 AND a.user_id IS NULL`, [userId])
    for (const sql of [
      `DELETE FROM admin_notifications WHERE entity_id IN (SELECT id::text FROM orders WHERE user_id = $1
         UNION SELECT r.id::text FROM address_change_requests r WHERE r.requested_by_user_id = $1)`,
      `DELETE FROM subscription_cycle_orders WHERE order_id IN ${orders}`,
      `UPDATE quotations SET converted_order_id = NULL WHERE id IN ${quotations}`,
      `DELETE FROM payments WHERE order_id IN ${orders}`,
      `DELETE FROM invoices WHERE order_id IN ${orders}`,
      `DELETE FROM order_items WHERE order_id IN ${orders}`,
      `DELETE FROM orders WHERE user_id = $1`,
      `DELETE FROM subscriptions WHERE user_id = $1`,
      `WITH gone AS (DELETE FROM business_rfqs WHERE user_id = $1 RETURNING converted_quotation_id) DELETE FROM quotations WHERE id IN (SELECT converted_quotation_id FROM gone)`,
      `DELETE FROM addresses WHERE user_id = $1`,
      `DELETE FROM cart_items WHERE user_id = $1`,
      `DELETE FROM business_profiles WHERE user_id = $1`,
      `DELETE FROM auth_sessions WHERE principal_id = $1`,
      `DELETE FROM users WHERE id = $1`,
    ]) await db.query(sql, [userId]).catch(() => {})
    await db.query(`DELETE FROM addresses WHERE id = ANY($1::uuid[])`, [typed.map(a => a.id)]).catch(() => {})
    await db.query(`DELETE FROM products WHERE id = $1`, [product]).catch(() => {})
    await endPool()
  })

  describe.each([
    ['written as one, in small letters', ` ${GSTIN.toLowerCase()} `, GSTIN],
    ['other text', 'Applied for', null],
  ])("the account's GSTIN is %s", (_, typed, kept) => {
    beforeAll(async () => {
      await accountGstin(typed)
    })

    it.each<[string, () => Promise<string>]>([
      ["the portal's cart, to be paid on delivery", () => fromCart('cod')],
      ["the portal's cart, to be paid later", () => fromCart('manual')],
      ['the cart of the shop or the app', () => fromCart('cod', CHENNAI, inShop)],
      ['buy now', () => boughtNow()],
      ['an online payment', () => paidOnline()],
      ["a subscription's cycle", () => subscribed()],
      ['a quote they accepted', quoted],
    ])('%s', async (_way, order) => {
      const id = await order()
      const { invoice, b2b, b2c } = await papers(id)
      expect((await rows(`SELECT buyer_gstin FROM orders WHERE id = $1`, [id]))[0].buyer_gstin).toBe(kept)
      expect(invoice.buyer_tax_id).toBe(kept)
      expect([b2b.map(r => r.buyer_gstin), b2c.map(r => r.buyer_gstin)]).toEqual(kept ? [[kept], []] : [[], [null]])
    }, 30_000)
  })

  // A state written in another way counts by its PIN, as in GSTR-1.
  it.each<[string, (to: typeof CHENNAI) => Promise<string>]>([
    ['the cart', to => fromCart('manual', to)],
    ['buy now', boughtNow],
    ['an online payment', paidOnline],
    ["a subscription's cycle", subscribed],
  ])('takes the kind of tax of the state GSTR-1 names: %s', async (_way, order) => {
    await accountGstin(GSTIN)
    for (const [to, igst, state] of [[{ ...BENGALURU, state: 'KA' }, true, '29-Karnataka'], [{ ...CHENNAI, state: 'TN' }, false, '33-Tamil Nadu']] as const) {
      const id = await order(to)
      expect(await taxOf(id)).toMatchObject({ is_igst: igst, igst: igst ? 180 : 0, cgst: igst ? 0 : 90, total: 1180 })
      expect((await papers(id)).b2b).toMatchObject([{ is_igst: igst, place_of_supply: state }])
    }
  }, 30_000)

  describe('delivered to another state than ordered, the buyer billed where they were', () => {
    const AT_HOME = { is_igst: false, cgst: 117, sgst: 117, igst: 0, total: 1534, lines: [117, 117, 0] }
    const BETWEEN = { is_igst: true, cgst: 0, sgst: 0, igst: 234, total: 1534, lines: [0, 0, 234] }

    it.each([
      ['a GSTIN of another state: IGST, as before', GSTIN_KARNATAKA, BENGALURU, CHENNAI, BETWEEN, BETWEEN, '29', 'Karnataka'],
      ["a GSTIN of the store's state: CGST and SGST, as before", GSTIN, CHENNAI, BENGALURU, AT_HOME, AT_HOME, '33', 'Tamil Nadu'],
      ['no GSTIN: the tax of the state it goes to', 'Applied for', CHENNAI, BENGALURU, AT_HOME, BETWEEN, '29', 'Karnataka'],
    ])('%s', async (_, typed, from, to, before, after, code, state) => {
      await accountGstin(typed)
      const id = await fromCart('manual', from, inPortal, [installation])
      expect(await taxOf(id)).toEqual(before)

      await db.query(`UPDATE orders SET status = 'confirmed' WHERE id = $1`, [id])
      const { submitAddressChange, ORDER_ADDRESS_SELECT } = await import('@/lib/orders/address-change-request')
      const asked = await submitAddressChange((await rows(`${ORDER_ADDRESS_SELECT} WHERE o.id = $1`, [id]))[0], await savedAddress(to), userId)
      if (!asked.ok) throw new Error(asked.error)
      const { applyAddressChange } = await import('@/lib/orders/address-change')
      expect(await applyAddressChange({ requestId: asked.request.id, orderId: id, adminId: FIXTURES.adminId })).toMatchObject({ applied: true, gstSplitChanged: before !== after })
      expect(await taxOf(id)).toEqual(after)

      // All the papers name the state whose tax it is.
      const { invoice, b2b, b2c } = await papers(id)
      expect([...b2b, ...b2c]).toMatchObject([{ is_igst: after.is_igst, place_of_supply: `${code}-${state}` }])
      const { invoiceOrderOf } = await import('../../../document-service/src/lib/invoice-order')
      expect(invoiceOrderOf(invoice)).toMatchObject({ is_igst: after.is_igst, place_of_supply: state })
      const { orderSupplyParties } = await import('@/lib/shipping/buyer-state')
      expect(orderSupplyParties(invoice, '33').pos).toBe(code)
    }, 30_000)
  })
})
