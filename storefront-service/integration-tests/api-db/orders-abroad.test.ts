// @vitest-environment node
//
// DB-backed (jeffi_test): shoppers' orders in stores outside India, through the real routes. The store's own zones price
// the delivery in its currency, no GST is taken, the shopper pays by a manual method, and a store in Europe takes
// withdrawals. Each store is a tenant whose database is jeffi_test; the settings changed here are put back at the end.
import { randomUUID } from 'node:crypto'
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix, FIXTURES } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, makeCustomerSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'
import type { TenantContext } from '@/lib/tenancy/tenant-context'

interface Mail {
  to: string | string[]
  subject: string
  html?: string
  templateName?: string | null
}

// Caught here: no mail leaves the test.
const { mails } = vi.hoisted(() => ({ mails: [] as Mail[] }))
vi.mock('@/lib/shared/mail-audit', () => ({
  sendAuditedMail: async (mail: Mail) => {
    mails.push(mail)
    return { messageId: 'test' }
  },
}))

const PAYPAL = {
  id: 'paypal-test', type: 'paypal', name: 'PayPal', payee: { account: 'pay@brezel.test' }, link: '', qrUrl: '', instructions: '',
  requireReference: true, requireScreenshot: false, enabled: true,
}
const SETTINGS: Record<string, string> = {
  business_name: 'Brezel Haus',
  business_email: 'hallo@brezel.test',
  business_phone: '+81355501234',
  business_address: 'Invalidenstrasse 1, 10115 Berlin',
  business_city: 'Berlin',
  order_default_status: 'confirmed',
  feature_manual_payments_enabled: 'true',
  manual_payment_methods: JSON.stringify([PAYPAL]),
  // Left on: a store outside India ignores them.
  feature_gst_enabled: 'true',
  feature_cod_enabled: 'true',
  feature_razorpay_enabled: 'true',
}
const GERMANY = { store_country: 'DE', store_currency: 'EUR', store_time_zone: 'Europe/Berlin' }
const JAPAN = { store_country: 'JP', store_currency: 'JPY', store_time_zone: 'Asia/Tokyo' }
const AMERICA = { store_country: 'US', store_currency: 'USD', store_time_zone: 'America/Los_Angeles' }
const LANGUAGES = { locale_default: 'en', locales_enabled: 'en,de' }
const KEYS = [...Object.keys({ ...SETTINGS, ...GERMANY, ...LANGUAGES }), 'tax_regime']

// As the checkout page sends a saved address.
const BERLIN = {
  fullName: 'Lena Vogel', addressLine1: 'Torstrasse 5', addressLine2: null, landmark: null, city: 'Berlin', state: 'Berlin',
  postalCode: '10119', country: 'Germany', phone: '+493055512345',
}
const PARIS = { ...BERLIN, addressLine1: '12 rue de Rivoli', city: 'Paris', state: '', postalCode: '75001', country: 'France' }
const LOS_ANGELES = { ...BERLIN, addressLine1: '700 S Flower St', city: 'Los Angeles', state: 'California', postalCode: '90017', country: 'United States', phone: '+12135550123' }
const RIO = { ...BERLIN, addressLine1: 'Rua Aires 9', city: 'Rio de Janeiro', state: 'RJ', postalCode: '20040-020', country: 'Brazil' }

describe.skipIf(!API_DB_ENABLED)('orders of stores outside India (real DB)', () => {
  const sfx = uniqueSuffix()
  const userId = randomUUID()
  const email = `abroad-${sfx}@jeffi.test`
  const productIds: string[] = []
  const zoneIds: string[] = []
  const TAX_NAMES = [`VAT ${sfx}`, `Sales tax ${sfx}`]
  let sid = ''
  let before: { key: string; value: string | null }[] = []
  let db: typeof import('@/lib/shared/db')
  let runWithTenantContext: typeof import('@/lib/tenancy/tenant-context').runWithTenantContext
  let routes: Record<'rate' | 'tax' | 'intent' | 'cartOrder' | 'buyNowOrder' | 'pay' | 'withdraw', (req: any, ctx?: any) => Promise<Response>>

  const rows = async (sql: string, params: unknown[]) => (await db.query(sql, params as any[])).rows as any[]

  /** Saves these settings and answers the store they make, a new tenant each time since every cache is per tenant. */
  async function openStore(region: Record<string, string>): Promise<TenantContext> {
    for (const [key, value] of Object.entries({ ...SETTINGS, ...region })) {
      await db.query(`INSERT INTO site_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [key, value])
    }
    const url = new URL(process.env.DATABASE_URL!)
    return {
      tenantId: randomUUID(),
      slug: `abroad-${sfx}-${region.store_country.toLowerCase()}`,
      displayName: 'Brezel Haus',
      plan: null,
      infra: { rdsEndpoint: url.hostname, rdsDb: url.pathname.slice(1), rdsPort: Number(url.port || 5432), dbSecretRef: null, iamAuth: false, s3Bucket: null, region: 'us-east-1' },
    }
  }

  async function addZone(name: string, countries: string[], rate: number, bands: { upToKg: number; price: number }[] = []) {
    const [zone] = await rows(
      `INSERT INTO shipping_zones (name, countries, base_rate, weight_bands, sort_order, transit_days_min, transit_days_max)
       VALUES ($1, $2, $3, $4, $5, 2, 4) RETURNING id`,
      [name, countries, rate, JSON.stringify(bands), zoneIds.length]
    )
    zoneIds.push(zone.id)
  }

  /** Saved as an Indian form would, with GST inside the price: abroad the price typed is the price charged. */
  async function addProduct(price: number, grams: number): Promise<string> {
    const [product] = await rows(
      `INSERT INTO products (sku, name, slug, base_price, price_ex_gst, gst_percentage, weight_grams, inventory_quantity, is_active, stock_status)
       VALUES ($1, 'Blue mug', $1, $2, round($2::numeric / 1.18, 2), 18, $3, 50, true, 'In Stock') RETURNING id`,
      [`abroad-${sfx}-${productIds.length}`, price, grams]
    )
    productIds.push(product.id)
    return product.id
  }

  const putInCart = (productId: string, quantity: number) =>
    db.query(`INSERT INTO cart_items (user_id, product_id, quantity, price_at_addition, buy_mode) VALUES ($1, $2, $3, 0, 'unit')`, [userId, productId, quantity])

  async function post(store: TenantContext, route: keyof typeof routes, body: unknown, headers?: Record<string, string>) {
    const req = await apiRequest('POST', 'http://localhost/api/test', { sid, body, headers })
    const res = await runWithTenantContext({ ...store }, () => routes[route](req))
    return { status: res.status, body: await res.json() }
  }

  /** The order as saved, with its payment and its one line. */
  async function saved(orderId: string) {
    const [order] = await rows(
      `SELECT o.currency, o.subtotal::float8 AS subtotal, o.shipping_amount::float8 AS shipping, o.tax_amount::float8 AS tax, o.taxable_amount::float8 AS taxable,
              o.total_amount::float8 AS total, o.payment_mode, o.payment_status, o.status, o.shipping_address_snapshot->>'country_code' AS country,
              p.currency AS paid_in, p.amount::float8 AS due, p.status AS payment, i.unit_price::float8 AS unit_price, i.gst_rate, i.hsn_code
         FROM orders o JOIN payments p ON p.order_id = o.id JOIN order_items i ON i.order_id = o.id
        WHERE o.id = $1`,
      [orderId]
    )
    return order
  }

  /** The mail about an order or a withdrawal, sent after the answer; without that number, whose letters are random. */
  async function mailed(templateName: string, about: string): Promise<string> {
    return vi.waitFor(() => {
      const mail = mails.find(m => m.templateName === templateName && `${m.subject} ${m.html}`.includes(about))
      if (!mail) throw new Error(`no ${templateName} mail about ${about}`)
      return (mail.html ?? '').replaceAll(about, '')
    }, { timeout: 15_000 })
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    ;({ runWithTenantContext } = await import('@/lib/tenancy/tenant-context'))
    routes = {
      rate: (await import('@storefront/app/api/(public)/shipping/rate/route')).POST,
      tax: (await import('@storefront/app/api/(public)/checkout/tax/route')).POST,
      intent: (await import('@storefront/app/api/(public)/checkout/intents/route')).POST,
      cartOrder: (await import('@storefront/app/api/(public)/orders/create/route')).POST,
      buyNowOrder: (await import('@storefront/app/api/(public)/orders/create-direct/route')).POST,
      pay: (await import('@storefront/app/api/(public)/orders/[id]/manual-payment/route')).POST,
      withdraw: (await import('@storefront/app/api/(public)/withdrawal/route')).POST,
    }
    before = await rows(`SELECT key, value FROM site_settings WHERE key = ANY($1::text[])`, [KEYS])
    await db.query(`INSERT INTO users (id, email, first_name, last_name, user_type) VALUES ($1, $2, 'Lena', 'Vogel', 'customer')`, [userId, email])
    ;({ sid } = await makeCustomerSession(await import('@/lib/auth/auth-sessions'), userId))
  }, 60_000)

  afterAll(async () => {
    const orders = `(SELECT id FROM orders WHERE user_id = $1)`
    for (const sql of [
      `DELETE FROM tasks WHERE source_ref_id::text IN (SELECT id::text FROM withdrawal_requests WHERE user_id = $1 UNION SELECT id::text FROM orders WHERE user_id = $1)`,
      `DELETE FROM admin_notifications WHERE entity_id IN (SELECT id::text FROM orders WHERE user_id = $1 UNION SELECT id::text FROM withdrawal_requests WHERE user_id = $1)`,
      `DELETE FROM withdrawal_requests WHERE user_id = $1`,
      `DELETE FROM bank_transfer_proofs WHERE order_id IN ${orders}`,
      `DELETE FROM payments WHERE order_id IN ${orders}`,
      `DELETE FROM order_items WHERE order_id IN ${orders}`,
      `DELETE FROM orders WHERE user_id = $1`,
      `DELETE FROM addresses WHERE user_id = $1`,
      `DELETE FROM cart_items WHERE user_id = $1`,
      `DELETE FROM auth_sessions WHERE principal_id = $1`,
      `DELETE FROM users WHERE id = $1`,
    ]) await db.query(sql, [userId]).catch(() => {})
    await db.query(`DELETE FROM products WHERE id = ANY($1::uuid[])`, [productIds]).catch(() => {})
    await db.query(`DELETE FROM shipping_zones WHERE id = ANY($1::uuid[])`, [zoneIds]).catch(() => {})
    await db.query(`DELETE FROM tax_rates WHERE name = ANY($1::text[])`, [TAX_NAMES]).catch(() => {})
    await db.query(`DELETE FROM site_settings WHERE key = ANY($1::text[])`, [KEYS])
    for (const { key, value } of before) await db.query(`INSERT INTO site_settings (key, value) VALUES ($1, $2)`, [key, value])
    const pools: Map<string, { end(): Promise<void> }> | undefined = (globalThis as any).__tenantPools
    await Promise.all([...(pools?.values() ?? [])].map(p => p.end().catch(() => {})))
    await endPool()
  })

  describe('in Germany', () => {
    let store: TenantContext
    let mug = ''
    let orderNumber = ''

    beforeAll(async () => {
      store = await openStore(GERMANY)
      mug = await addProduct(39.95, 800)
      await addZone('Germany', ['DE'], 0, [{ upToKg: 1, price: 4.9 }, { upToKg: 5, price: 7.5 }])
      await addZone('Europe', ['FR', 'AT', 'NL'], 12.9)
    })

    const quote = async (country: string, destinationPin: string, quantity: number) =>
      (await post(store, 'rate', { country, destinationPin, cartItems: [{ productId: mug, quantity }], subtotal: 0 })).body

    it('prices the delivery by country and weight, and says why it cannot ship', async () => {
      expect(await quote('DE', '10119', 1)).toMatchObject({ serviceable: true, charge: 4.9, zone: 'Germany', transitDaysMin: 2 })
      expect(await quote('DE', '10119', 2)).toMatchObject({ serviceable: true, charge: 7.5 })
      expect(await quote('FR', '75001', 2)).toMatchObject({ serviceable: true, charge: 12.9, zone: 'Europe' })
      expect(await quote('DE', '10119', 7)).toMatchObject({ serviceable: false, refusal: 'weight' })
      expect(await quote('BR', '20040-020', 1)).toMatchObject({ serviceable: false, refusal: 'country' })
    })

    it('takes a cart order in euros, without GST, to pay by PayPal', async () => {
      await putInCart(mug, 2)
      const placed = await post(store, 'cartOrder', { paymentMethod: 'manual_method', manualMethodId: PAYPAL.id, shippingAddress: BERLIN, shippingAmount: 0 })
      expect(placed).toMatchObject({ status: 200, body: { requiresPayment: false } })
      const { id, orderNumber: number } = placed.body.order
      orderNumber = number
      // The browser's delivery price (0) is not taken.
      expect(await saved(id)).toEqual({
        currency: 'EUR', subtotal: 79.9, shipping: 7.5, tax: 0, taxable: 0, total: 87.4, payment_mode: 'manual_method', payment_status: 'pending',
        status: 'confirmed', country: 'DE', paid_in: 'EUR', due: 87.4, payment: 'pending', unit_price: 39.95, gst_rate: null, hsn_code: null,
      })
      expect(await rows(`SELECT id FROM cart_items WHERE user_id = $1`, [userId])).toEqual([])

      const shopper = await mailed('order_confirmation', number)
      for (const text of ['€87.40', 'Shipping: €7.50', 'PayPal', 'Your Right of Withdrawal (14 Days)', 'Brezel Haus, Invalidenstrasse 1, 10115 Berlin']) expect(shopper).toContain(text)
      // Its own phone number is for the store's legal pages only.
      expect(shopper).not.toMatch(/₹|GST|355501234/)
      const staff = await mailed('new_order_admin', number)
      expect(staff).toContain('€87.40')
      expect(staff).not.toMatch(/₹|GST/)
    }, 30_000)

    it('keeps the payment the shopper reports until staff check it, and tells them', async () => {
      const [order] = await rows(`SELECT id FROM orders WHERE order_number = $1`, [orderNumber])
      const form = new FormData()
      for (const [field, value] of Object.entries({ reference: '7XY12345AB678901C', amount: '87,40', paidOn: new Date().toISOString().slice(0, 10) })) form.set(field, value)
      const { NextRequest } = await import('next/server')
      const req = new NextRequest(`http://localhost/api/orders/${order.id}/manual-payment`, { method: 'POST', headers: { Authorization: `Bearer ${sid}` }, body: form })
      const res = await runWithTenantContext({ ...store }, () => routes.pay(req, { params: Promise.resolve({ id: order.id }) }))
      expect(res.status).toBe(201)
      expect(await rows(`SELECT status, utr, amount::float8 AS amount FROM bank_transfer_proofs WHERE order_id = $1`, [order.id])).toEqual([
        { status: 'pending', utr: '7XY12345AB678901C', amount: 87.4 },
      ])
      expect((await saved(order.id)).payment_status).toBe('pending')

      const staff = await mailed('payment_recorded_admin', orderNumber)
      for (const text of ['PayPal', '€87.40', '7XY12345AB678901C', `/orders/${order.id}`]) expect(staff).toContain(text)
      expect(staff).not.toMatch(/₹|INR/)
      expect(await rows(`SELECT category, scope, link, message FROM admin_notifications WHERE type = 'payment_recorded' AND entity_id = $1`, [order.id])).toEqual([
        { category: 'orders', scope: 'orders:read', link: `/admin/orders/${order.id}`, message: 'PayPal: €87.40' },
      ])
    })

    it('takes a buy-now order to France at that zone’s price', async () => {
      const { body: signed } = await post(store, 'intent', { productId: mug, qty: 1 })
      const placed = await post(store, 'buyNowOrder', { paymentMethod: 'manual_method', manualMethodId: PAYPAL.id, intent: signed.intent, shippingAddress: PARIS })
      expect(placed.status).toBe(200)
      expect(await saved(placed.body.order.id)).toMatchObject({ currency: 'EUR', subtotal: 39.95, shipping: 12.9, tax: 0, total: 52.85, country: 'FR', paid_in: 'EUR', due: 52.85 })
    })

    it("keeps a business buyer's tax ID on the order, and the person as its customer", async () => {
      const type = (user_type: string) => db.query(`UPDATE users SET user_type = $2 WHERE id = $1`, [userId, user_type])
      await type('business')
      await db.query(
        `INSERT INTO business_profiles (user_id, company_name, gst_number, business_address, industry)
         VALUES ($1, 'Vogel Handel GmbH', ' DE811234567 ', 'Torstrasse 5, Berlin', 'Retail')`,
        [userId]
      )
      try {
        const { body: signed } = await post(store, 'intent', { productId: mug, qty: 1 })
        const placed = await post(store, 'buyNowOrder', { paymentMethod: 'manual_method', manualMethodId: PAYPAL.id, intent: signed.intent, shippingAddress: BERLIN })
        expect(placed.status).toBe(200)
        expect(await rows(`SELECT buyer_gstin, customer_name FROM orders WHERE id = $1`, [placed.body.order.id])).toEqual([
          { buyer_gstin: 'DE811234567', customer_name: 'Lena Vogel' },
        ])
      } finally {
        await db.query(`DELETE FROM business_profiles WHERE user_id = $1`, [userId])
        await type('customer')
      }
    })

    it('refuses what it does not offer and saves nothing', async () => {
      await putInCart(mug, 1)
      const count = async () => (await rows(`SELECT count(*)::int AS n FROM orders WHERE user_id = $1`, [userId]))[0].n
      const orders = await count()
      const paypal = { paymentMethod: 'manual_method', manualMethodId: PAYPAL.id }
      expect(await post(store, 'cartOrder', { ...paypal, shippingAddress: RIO })).toMatchObject({ status: 422, body: { unserviceable: true } })
      expect((await post(store, 'cartOrder', paypal)).status).toBe(400)
      expect((await post(store, 'cartOrder', { ...paypal, manualMethodId: 'another', shippingAddress: BERLIN })).status).toBe(422)
      for (const paymentMethod of ['cod', 'razorpay', 'bank_transfer']) {
        expect((await post(store, 'cartOrder', { paymentMethod, shippingAddress: BERLIN })).status, paymentMethod).toBe(422)
      }
      expect(await count()).toBe(orders)
    })

    it('records a withdrawal, confirms it in Berlin time and tells the staff', async () => {
      const sent = await post(store, 'withdraw', { name: 'Lena Vogel', order: `#${orderNumber}`, items: '1 Blue mug', email })
      expect(sent).toMatchObject({ status: 200, body: { ok: true } })
      expect(sent.body.received).toMatch(/ CES?T$/)
      const [kept] = await rows(
        `SELECT w.id, o.order_number, w.items, (SELECT count(*)::int FROM tasks t WHERE t.source_kind = 'review_withdrawal' AND t.source_ref_id::text = w.id::text) AS tasks
           FROM withdrawal_requests w LEFT JOIN orders o ON o.id = w.order_id WHERE w.user_id = $1`,
        [userId]
      )
      expect(kept).toMatchObject({ order_number: orderNumber, items: '1 Blue mug', tasks: 1 })
      expect(await mailed('withdrawal_confirmation', orderNumber)).toContain(sent.body.received)
      expect(await mailed('withdrawal_staff', orderNumber)).toContain('1 Blue mug')
    })
  })

  describe('read in German', () => {
    const chosen = async () => (await rows(`SELECT preferred_locale FROM users WHERE id = $1`, [userId]))[0].preferred_locale
    async function order(mug: string, store: TenantContext, language: string) {
      const { body: signed } = await post(store, 'intent', { productId: mug, qty: 1 })
      const placed = await post(
        store, 'buyNowOrder', { paymentMethod: 'manual_method', manualMethodId: PAYPAL.id, intent: signed.intent, shippingAddress: BERLIN },
        { 'x-jeffi-locale': language }
      )
      expect(placed.status).toBe(200)
      return mailed('order_confirmation', placed.body.order.orderNumber)
    }

    it('mails the order with its contract in the language of the page, unless the shopper chose another', async () => {
      const store = await openStore({ ...GERMANY, ...LANGUAGES })
      const mug = await addProduct(39.95, 800)
      const choose = (locale: string | null) => db.query(`UPDATE users SET preferred_locale = $2 WHERE id = $1`, [userId, locale])
      try {
        expect(await chosen()).toBeNull()
        const german = await order(mug, store, 'de')
        expect(await chosen()).toBe('de')
        for (const text of ['<html lang="de"', '/de/account/orders/', 'Ihr Vertrag']) expect(german).toContain(text)

        await choose('en')
        const english = await order(mug, store, 'de')
        expect(await chosen()).toBe('en')
        expect(english).toContain('Your contract')
      } finally {
        await choose(null)
      }
    }, 30_000)
  })

  describe('in Japan', () => {
    it('charges whole yen, with no European contract or withdrawal', async () => {
      const store = await openStore(JAPAN)
      await db.query(`DELETE FROM cart_items WHERE user_id = $1`, [userId])
      const mug = await addProduct(1250.5, 800)
      await addZone('Japan', ['JP'], 650.4)
      await putInCart(mug, 3)
      const address = { ...BERLIN, addressLine1: '1-1 Chiyoda', city: 'Chiyoda-ku', state: 'Tokyo', postalCode: '100-0001', country: 'Japan', phone: '+81355509876' }
      const placed = await post(store, 'cartOrder', { paymentMethod: 'manual_method', manualMethodId: PAYPAL.id, shippingAddress: address })
      expect(placed.status).toBe(200)
      const order = await saved(placed.body.order.id)
      expect(order).toMatchObject({ currency: 'JPY', shipping: 650, tax: 0, country: 'JP', paid_in: 'JPY', due: order.total })
      expect(order.subtotal).toBe(3 * order.unit_price)
      expect(order.total).toBe(order.subtotal + 650)
      expect([order.unit_price, order.subtotal, order.total].every(Number.isInteger)).toBe(true)

      const shopper = await mailed('order_confirmation', placed.body.order.orderNumber)
      expect(shopper).toContain(`¥${order.total.toLocaleString('en-US')}`)
      expect(shopper).not.toMatch(/₹|GST|355501234|Right of Withdrawal/)
      expect((await post(store, 'withdraw', { name: 'Lena Vogel', order: placed.body.order.orderNumber, email })).status).toBe(404)
    }, 30_000)
  })

  describe('where new orders go straight to processing', () => {
    it('starts processing once staff approve the payment, not before', async () => {
      const store = await openStore({ ...GERMANY, order_default_status: 'processing' })
      await db.query(`DELETE FROM cart_items WHERE user_id = $1`, [userId])
      const mug = await addProduct(20, 300)
      await putInCart(mug, 2)
      const placed = await post(store, 'cartOrder', { paymentMethod: 'manual_method', manualMethodId: PAYPAL.id, shippingAddress: BERLIN })
      expect(placed.status, JSON.stringify(placed.body)).toBe(200)
      const { id, total } = placed.body.order
      const now = async () => (await rows(`SELECT status, payment_status AS payment FROM orders WHERE id = $1`, [id]))[0]
      const { afterOrderPlaced } = await import('@/lib/orders/placement')
      const { decideBankProof } = await import('@/lib/payments/bank-transfer/decide')

      // What the checkout starts after its answer.
      await runWithTenantContext({ ...store }, () => afterOrderPlaced(id))
      expect(await now()).toEqual({ status: 'confirmed', payment: 'pending' })

      // One mug less before the money is there: what is still to be paid follows.
      const { createAdjustment } = await import('@/lib/orders/adjustments')
      const { agreeForCustomer } = await import('@/lib/orders/adjustment-decision')
      const { externalRefundCeiling } = await import('@/lib/payments/refund')
      const [line] = await rows(`SELECT id FROM order_items WHERE order_id = $1`, [id])
      await runWithTenantContext({ ...store }, async () => {
        const fewer = await createAdjustment({ orderId: id, lines: [{ orderItemId: line.id, action: 'quantity', quantity: 1 }], settlePayment: true })
        expect(await agreeForCustomer(fewer.id, id, randomUUID())).toEqual({ ok: true, settlement: 'none' })
      })
      const changed = Number(total) - 20
      expect(await saved(id)).toMatchObject({ total: changed, due: changed, payment: 'pending' })

      // One changed before it did comes right as well: staff approve what the order costs now.
      await db.query(`UPDATE payments SET amount = $2 WHERE order_id = $1`, [id, total])
      const [proof] = await rows(
        `INSERT INTO bank_transfer_proofs (order_id, utr, amount, paid_on, method, currency) VALUES ($1, $2, $3, CURRENT_DATE, $4, 'EUR') RETURNING id`,
        [id, `REF${sfx}`, changed, JSON.stringify(PAYPAL)]
      )
      await runWithTenantContext({ ...store }, () => decideBankProof(proof.id, 'approve', { adminId: null, store: null }))
      await vi.waitFor(async () => expect(await now()).toEqual({ status: 'processing', payment: 'paid' }), { timeout: 15_000 })
      expect(await saved(id)).toMatchObject({ total: changed, due: changed, payment: 'completed' })
      expect(await runWithTenantContext({ ...store }, () => externalRefundCeiling(id))).toBe(changed)
    }, 30_000)
  })

  describe('typed by staff', () => {
    type Route = (req: any, ctx: any) => Promise<Response>
    let store: TenantContext
    let staff: { sid: string; id: string }
    const ids: string[] = []

    beforeAll(async () => {
      store = await openStore(GERMANY)
      staff = await makeAdminSession(await import('@/lib/auth/auth-sessions'), FIXTURES.adminId, ['orders:write'])
    })
    afterAll(async () => {
      await db.query(`DELETE FROM payments WHERE order_id = ANY($1::uuid[])`, [ids])
      await db.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [ids])
      await db.query(`DELETE FROM auth_sessions WHERE id = $1`, [staff.id])
    })

    const answer = async (route: Route, method: string, id: string, body: unknown) => {
      const req = await apiRequest(method, 'http://localhost/api/test', { sid: staff.sid, body })
      const res = await runWithTenantContext({ ...store }, () => route(req, { params: Promise.resolve({ id }) }))
      return { status: res.status, body: await res.json() }
    }
    const call = async (...asked: Parameters<typeof answer>) => {
      const { status, body } = await answer(...asked)
      expect(status, JSON.stringify(body)).toBe(200)
    }
    /** An order of 20 euros nobody has paid. */
    const typed = async (what: string, cols: Record<string, unknown> = {}) => {
      const number = `STAFF-${what}-${sfx}`
      const row = { order_number: number, status: 'confirmed', payment_status: 'unpaid', source: 'offline', subtotal: 20, total_amount: 20, currency: 'EUR', customer_name: 'Lena Vogel', ...cols }
      const names = Object.keys(row)
      const [order] = await rows(`INSERT INTO orders (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, Object.values(row))
      ids.push(order.id)
      return { id: order.id as string, number }
    }

    it('is in its customer’s list and opens there, by mail address and phone together', async () => {
      const list = (await import('@storefront/app/api/(public)/orders/route')).GET
      const page = (await import('@storefront/app/api/(public)/orders/[id]/route')).GET
      const ask = async (route: (req: any, ctx?: any) => Promise<Response>, id = '') => {
        const res = await runWithTenantContext({ ...store }, async () => route(await apiRequest('GET', 'http://localhost/api/test', { sid }), { params: Promise.resolve({ id }) }))
        return { status: res.status, body: await res.json() }
      }
      const phone = `+4930${parseInt(sfx.slice(0, 7), 16)}`
      await db.query(`UPDATE users SET phone = $2 WHERE id = $1`, [userId, phone])
      const both = await typed('both', { customer_email: email, customer_phone: phone })
      const one = await typed('one', { customer_email: email, customer_phone: '+493055500000' })
      const listed = (await ask(list)).body.orders.map((o: any) => o.id)
      expect([listed.includes(both.id), listed.includes(one.id)]).toEqual([true, false])
      expect((await ask(page, both.id)).body.order).toMatchObject({ id: both.id, totalAmount: 20 })
      expect((await ask(page, one.id)).status).toBe(404)
      await db.query(`UPDATE users SET phone = NULL WHERE id = $1`, [userId])
    })

    it('is paid by the way and on the day staff name, and Finance counts it there', async () => {
      const change = (await import('@storefront/app/api/(public)/orders/[id]/route')).PATCH
      const { getTransactionsOverview } = await import('@/lib/finance/transactions')
      const byWay = async (day: string) => {
        const { by_method } = await runWithTenantContext({ ...store }, () => getTransactionsOverview(day, day))
        return Object.fromEntries(by_method.map(m => [m.method, m.inflow]))
      }
      const onCredit = { payment_mode: 'credit', status: 'shipped' }
      const cash = await typed('cash', onCredit)
      await call(change, 'PATCH', cash.id, { status: 'shipped', payment_status: 'paid', payment_mode: 'cash', paid_on: '2017-03-08' })
      expect(await rows(`SELECT paid_via, paid_at FROM orders WHERE id = $1`, [cash.id])).toEqual([{ paid_via: 'cash', paid_at: new Date('2017-03-08T11:00:00Z') }])
      // Credit is no way money comes in: nobody said one, also where a caller names it.
      const said = await typed('credit', onCredit)
      await call(change, 'PATCH', said.id, { payment_status: 'paid', payment_mode: 'credit', paid_on: '2017-03-09' })
      expect([await byWay('2017-03-08'), await byWay('2017-03-09')]).toEqual([{ cash: 20 }, { unknown: 20 }])

      // A day still to come is refused, and the order stays unpaid.
      const later = await typed('later')
      expect(await answer(change, 'PATCH', later.id, { payment_status: 'paid', payment_mode: 'cash', paid_on: '2999-01-01' })).toEqual({ status: 400, body: { error: 'Invalid paid_on' } })
      expect(await rows(`SELECT payment_status, paid_via FROM orders WHERE id = $1`, [later.id])).toEqual([{ payment_status: 'unpaid', paid_via: null }])
    })

    it('mails the customer of an order without an account what one with an account gets, and nobody without an address', async () => {
      const change = (await import('@storefront/app/api/(public)/orders/[id]/route')).PATCH
      const refund = (await import('@storefront/app/api/(public)/orders/[id]/refund/route')).POST
      const review = (await import('@storefront/app/api/(public)/orders/[id]/cancel-review/route')).POST
      const { applyLinkPayment } = await import('@/lib/payments/capture')
      /** The subjects an order's customer reads, through every way staff and the gateway settle it. */
      const read = async (n: number, account: string | null, to: string | null) => {
        const order = (what: string, status: string) => typed(`${n}${what}`, { status, customer_email: to, user_id: account, payment_link_id: `plink_STAFF-${n}${what}-${sfx}` })
        const steps = await order('a', 'pending')
        await call(change, 'PATCH', steps.id, { status: 'confirmed' })
        await call(change, 'PATCH', steps.id, { payment_status: 'paid' })
        await call(refund, 'POST', steps.id, { external: { method: 'bank_transfer' } })
        const cancelled = await order('b', 'cancel_requested')
        await call(review, 'POST', cancelled.id, { action: 'approve' })
        const linked = await order('c', 'confirmed')
        await runWithTenantContext({ ...store }, () => applyLinkPayment({ id: `plink_${linked.number}` }, { id: `pay_${linked.number}`, amount: 2000 }, null))
        await vi.waitFor(() => expect(mails.filter(m => m.templateName === 'new_order_admin' && m.subject.includes(linked.number))).toHaveLength(1), { timeout: 15_000 })
        await new Promise(r => setTimeout(r, 300))
        const about = mails.filter(m => m.templateName !== 'new_order_admin' && m.subject.includes(`STAFF-${n}`))
        expect(about.every(m => m.to === to && m.html?.includes('Lena Vogel'))).toBe(true)
        return about.map(m => m.subject.replace(`STAFF-${n}`, 'STAFF-').replace(sfx, '')).sort()
      }
      const known = await read(1, userId, email)
      // Confirmed, paid and refunded by hand; cancelled; ordered and paid by its payment link.
      expect(known).toHaveLength(6)
      expect(await read(2, null, `noaccount-${sfx}@jeffi.test`)).toEqual(known)
      expect(await read(3, null, null)).toEqual([])
    }, 60_000)
  })

  describe('with a tax of their own', () => {
    const addRate = (name: string, country: string, rate: number, more: { region?: [string, string]; taxClass?: string; onShipping?: boolean } = {}) =>
      db.query(
        `INSERT INTO tax_rates (name, country, region, region_name, tax_class, rate, on_shipping) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [name, country, more.region?.[0] ?? null, more.region?.[1] ?? null, more.taxClass ?? 'standard', rate, more.onShipping ?? true]
      )
    /** Asks the checkout's tax for these lines, places the order from the cart and answers it as saved. */
    const buy = async (store: TenantContext, shippingAddress: typeof BERLIN, shipping: number, lines: { productId?: string; amount: number }[]) => {
      const asked = await post(store, 'tax', { lines, shipping, country: shippingAddress.country, state: shippingAddress.state })
      const placed = await post(store, 'cartOrder', { paymentMethod: 'manual_method', manualMethodId: PAYPAL.id, shippingAddress })
      expect(placed.status, JSON.stringify(placed.body)).toBe(200)
      const [order] = await rows(
        `SELECT o.id, o.prices_include_tax, o.tax_lines, o.tax_amount::float8 AS tax, o.taxable_amount::float8 AS taxable, o.total_amount::float8 AS total,
                (SELECT p.amount::float8 FROM payments p WHERE p.order_id = o.id) AS due,
                (SELECT jsonb_agg(jsonb_build_array(i.gst_rate, i.taxable_amount, i.tax_amount) ORDER BY i.gst_rate DESC) FROM order_items i WHERE i.order_id = o.id) AS items
           FROM orders o WHERE o.id = $1`,
        [placed.body.order.id]
      )
      expect(Number(placed.body.order.total)).toBe(order.total)
      // The checkout showed what the order took.
      expect(asked.body.tax).toEqual({ lines: order.tax_lines, added: order.prices_include_tax ? 0 : order.tax, included: order.prices_include_tax })
      // And so does the mail, without India's rows.
      const mail = await mailed('order_confirmation', placed.body.order.orderNumber)
      for (const { name, rate } of order.tax_lines) expect(mail).toContain(`${order.prices_include_tax ? 'Including ' : ''}${name} ${rate}%: `)
      expect(mail).not.toMatch(/GST|Taxable/)
      return order
    }

    it('works German VAT out of the price, by the class of each product', async () => {
      const store = await openStore({ ...GERMANY, tax_regime: 'simple' })
      await db.query(`DELETE FROM cart_items WHERE user_id = $1`, [userId])
      await addRate(TAX_NAMES[0], 'DE', 19)
      await addRate(TAX_NAMES[0], 'DE', 7, { taxClass: 'reduced' })
      await db.query(`UPDATE shipping_zones SET base_rate = 11.9, weight_bands = '[]' WHERE id = ANY($1::uuid[]) AND name = 'Germany'`, [zoneIds])
      const book = await addProduct(10.7, 300)
      await db.query(`UPDATE products SET tax_class = 'reduced' WHERE id = $1`, [book])
      const mug = await addProduct(119, 500)
      await putInCart(mug, 1)
      await putInCart(book, 1)
      expect(await buy(store, BERLIN, 11.9, [{ productId: mug, amount: 119 }, { productId: book, amount: 10.7 }])).toEqual({
        id: expect.any(String), prices_include_tax: true, total: 141.6, due: 141.6, tax: 21.5, taxable: 120.1,
        tax_lines: [
          { name: TAX_NAMES[0], rate: 19, taxable: 109.18, amount: 20.74 },
          { name: TAX_NAMES[0], rate: 7, taxable: 10.92, amount: 0.76 },
        ],
        items: [[19, 100, 19], [7, 10, 0.7]],
      })
    }, 30_000)

    it('adds the tax of the buyer’s state to an American price, and to what is due', async () => {
      const store = await openStore({ ...AMERICA, tax_regime: 'simple' })
      await db.query(`DELETE FROM cart_items WHERE user_id = $1`, [userId])
      await addRate(TAX_NAMES[1], 'US', 7.25, { region: ['CA', 'California'], onShipping: false })
      await addZone('America', ['US'], 9)
      const mug = await addProduct(100, 500)
      const [wrap] = await rows(`INSERT INTO product_addons (product_id, kind, name, price, per_unit) VALUES ($1, 'service', 'Gift wrap', 24, false) RETURNING id`, [mug])
      await putInCart(mug, 2)
      await db.query(`UPDATE cart_items SET addon_ids = $2 WHERE user_id = $1`, [userId, [wrap.id]])
      const order = await buy(store, LOS_ANGELES, 9, [{ productId: mug, amount: 200 }, { amount: 24 }])
      expect(order).toEqual({
        id: expect.any(String), prices_include_tax: false, total: 249.24, due: 249.24, tax: 16.24, taxable: 233,
        tax_lines: [{ name: TAX_NAMES[1], rate: 7.25, taxable: 224, amount: 16.24 }],
        items: [[7.25, 200, 14.5]],
      })

      // One mug less: staff see the new total with its tax before the order takes it, and the gift wrap stays.
      const { CANNOT_COLLECT, createAdjustment, applyAdjustment } = await import('@/lib/orders/adjustments')
      const [line] = await rows(`SELECT id FROM order_items WHERE order_id = $1`, [order.id])
      const mugs = (quantity: number) => ({ orderId: order.id, lines: [{ orderItemId: line.id, action: 'quantity' as const, quantity }], settlePayment: true })
      await db.query(`UPDATE orders SET payment_status = 'paid' WHERE id = $1`, [order.id])
      await runWithTenantContext({ ...store }, async () => {
        await expect(createAdjustment(mugs(3))).rejects.toThrow(CANNOT_COLLECT)
        const { id, preview } = await createAdjustment(mugs(1))
        expect(preview).toMatchObject({ oldTotal: 249.24, newTotal: 141.99, netDiff: -107.25, settlementType: 'refund' })
        expect(await applyAdjustment(id)).toMatchObject({ applied: true })
      })
      const [changed] = await rows(
        `SELECT total_amount::float8 AS total, addons_amount::float8 AS addons, tax_amount::float8 AS tax, tax_lines->0->>'amount' AS line FROM orders WHERE id = $1`,
        [order.id]
      )
      expect(changed).toEqual({ total: 141.99, addons: 24, tax: 8.99, line: '8.99' })

      // The other one goes back: its price, the gift wrap, and the tax paid on both.
      await db.query(`UPDATE orders SET status = 'delivered', delivered_at = NOW() WHERE id = $1`, [order.id])
      const { createReturnRequest } = await import('@/lib/orders/returns')
      const back = await runWithTenantContext({ ...store }, () =>
        createReturnRequest(userId, order.id, { type: 'refund', reason: 'defective', description: '', image_urls: [], items: [{ order_item_id: line.id, quantity: 1 }] })
      )
      expect(back).toMatchObject({ ok: true })
      expect(await rows(`SELECT i.refund_amount::float8 AS refund FROM return_request_items i JOIN return_requests r ON r.id = i.return_request_id WHERE r.order_id = $1`, [order.id])).toEqual([
        { refund: 132.99 },
      ])
      await vi.waitFor(async () => expect(await rows(`SELECT id FROM tasks WHERE source_kind = 'review_return' AND source_ref_id = $1`, [order.id])).toHaveLength(1), { timeout: 15_000 })
    }, 60_000)
  })
})
