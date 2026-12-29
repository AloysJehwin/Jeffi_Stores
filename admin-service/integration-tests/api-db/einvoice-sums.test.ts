// @vitest-environment node
//
// DB-backed (jeffi_test): what the e-invoice of an order sends adds up as the portal checks it (portalErrors), however
// the invoice came about: the shop's checkout, a typed invoice, a quotation, a sale abroad. The writers and the route are
// the real ones, the portal is not asked. Each case runs in a transaction that is rolled back.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import { NextRequest } from 'next/server'
import type { PoolClient } from 'pg'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'
import { portalErrors, type SentInvoice } from '../../../infra/shared/store-core/tests/helpers/einvoice-rules'

// Both services on one client: the queries run one after the other.
const tx = vi.hoisted(() => {
  const now = { client: null as PoolClient | null, last: Promise.resolve() as Promise<unknown> }
  const query = (sql: string, params?: unknown[]) => {
    const run = now.last.then(() => now.client!.query(sql, params))
    now.last = run.catch(() => null)
    return run
  }
  return {
    now,
    db: {
      query,
      queryOne: async (sql: string, params?: unknown[]) => (await query(sql, params)).rows[0] ?? null,
      queryMany: async (sql: string, params?: unknown[]) => (await query(sql, params)).rows,
      withTransaction: async (fn: (c: PoolClient) => unknown) => fn(now.client!),
    },
  }
})
vi.mock('@/lib/shared/db', async orig => ({ ...(await orig<object>()), ...tx.db }))
vi.mock('@jeffi/tenancy', async orig => ({ ...(await orig<object>()), ...tx.db }))

// The store sits in Tamil Nadu and charges GST.
const settings = vi.hoisted(() => ({
  getFeatureFlags: async () => ({ gstEnabled: true, inventoryValidationEnabled: false }),
  getBusinessValues: async () => ({ businessStateCode: '33' }),
}))
vi.mock('@/lib/catalog/site-controls', async orig => ({ ...(await orig<object>()), ...settings }))
vi.mock('../../../document-service/src/lib/site-controls', async orig => ({ ...(await orig<object>()), ...settings }))
vi.mock('@/lib/shipping/edd-resolve', async orig => ({ ...(await orig<object>()), resolveCheckoutEdd: async () => null }))
vi.mock('@/lib/auth/jwt', async orig => ({ ...(await orig<object>()), authenticateAdmin: async () => ({ adminId: 'a1', role: 'administrator', scopes: [] }) }))
vi.mock('@/lib/shipping/gst-api-creds', async orig => ({
  ...(await orig<object>()),
  resolveGstApiCreds: async () => ({ username: 'u', password: 'p', clientId: 'c', clientSecret: 's', gstin: '33AAAPS1234S1ZH', baseUrl: 'https://irp.test', cacheKey: 'sums' }),
}))

describe.skipIf(!API_DB_ENABLED)('the sums of an e-invoice (real DB)', () => {
  let c: PoolClient
  let body: SentInvoice
  const realFetch = global.fetch
  const tag = uniqueSuffix()
  const sql = async <T extends Record<string, any>>(text: string, params?: unknown[]) => (await c.query<T>(text, params)).rows
  const add = async (text: string, params?: unknown[]) => (await sql<{ id: string }>(`${text} RETURNING id`, params))[0].id

  const product = (name: string, price: number, rate: number, hsn: string, categoryId: string | null = null) =>
    add(`INSERT INTO products (name, slug, sku, base_price, gst_percentage, hsn_code, category_id) VALUES ($1, $2, $2, $3, $4, $5, $6)`, [name, `${name}-${tag}`, price, rate, hsn, categoryId])
  /** Bolts at 9.40, in boxes of 12. */
  const bolts = async (categoryId: string | null = null) => {
    const id = await product('Bolt', 9.4, 18, '7318', categoryId)
    await sql(`INSERT INTO product_units (product_id, unit, factor, is_base) VALUES ($1, 'pcs', 1, true), ($1, 'box', 12, false)`, [id])
    return id
  }

  /** What the shop's checkout writes for the cart, the invoice then made of it. */
  const bought = async (state: string, cart: { product: string; quantity: number; price: number; unit?: string; addon?: string }[], beside: { coupon?: number; business?: number; delivery?: number; codFee?: number } = {}) => {
    const { loadActiveCart, cartSubtotal, cartTaxAmount, commitOrder } = await import('@/lib/orders/order-commit')
    const user = { email: `buyer-${tag}@shop.test`, phone: null, first_name: 'Asha', last_name: null }
    const userId = await add(`INSERT INTO users (email) VALUES ($1)`, [user.email])
    const addressId = await add(
      `INSERT INTO addresses (user_id, full_name, phone, address_line1, city, state, postal_code) VALUES ($1, 'Asha Traders', '9000000001', '4 Mount Road', 'Town', $2, '600002')`,
      [userId, state]
    )
    for (const i of cart)
      await sql(`INSERT INTO cart_items (user_id, product_id, quantity, price_at_addition, buy_mode, buy_unit, addon_ids) VALUES ($1, $2, $3, $4, COALESCE($5, 'unit'), $5, $6)`, [
        userId, i.product, i.quantity, i.price, i.unit ?? null, i.addon ? [i.addon] : [],
      ])
    const cartItems = await loadActiveCart(userId)
    const { id } = await commitOrder({
      mode: 'cart', userId, user, addressId, cartItems, subtotal: cartSubtotal(cartItems, true), taxAmount: cartTaxAmount(cartItems, true),
      appliedDiscount: beside.coupon ?? 0, businessDiscountAmount: beside.business ?? 0, shippingAmount: beside.delivery ?? 0, codFeeAmount: beside.codFee ?? 0,
      notes: null, couponId: null, paymentRecord: null,
    })
    await numbered(id)
    return id
  }
  const numbered = async (id: string) => (await import('@/lib/orders/issue-invoice')).issueOrderInvoice(c, id)

  /** The body the portal would get, and that it is the order's total. */
  const sent = async (id: string) => {
    await sql(`UPDATE orders SET buyer_gstin = '33AAAPS1234S1ZH' WHERE id = $1 AND export_type IS NULL`, [id])
    const { POST } = await import('@admin/app/api/(admin)/admin/orders/[id]/einvoice/route')
    const res = await POST(new NextRequest('http://localhost/x', { method: 'POST' }), { params: Promise.resolve({ id }) })
    expect(await res.json()).toMatchObject({ success: true })
    const [{ total }] = await sql(`SELECT total_amount::float8 AS total FROM orders WHERE id = $1`, [id])
    expect(body.ValDtls.TotInvVal).toBe(total)
    return body
  }
  const lines = (b: SentInvoice) => b.ItemList.map(i => [i.IsServc, i.Qty, i.Unit, i.UnitPrice, i.TotAmt, i.Discount, i.AssAmt, i.GstRt, i.CgstAmt, i.IgstAmt, i.TotItemVal])

  beforeAll(() => {
    requireTestDb()
    global.fetch = (async (url: unknown, init?: RequestInit) => {
      const auth = String(url).endsWith('/auth')
      if (!auth) body = JSON.parse(init!.body as string)
      return new Response(JSON.stringify({ Data: auth ? { AuthToken: 't' } : { Irn: 'irn', AckNo: '1', AckDt: 'd', SignedQRCode: '' } }))
    }) as typeof fetch
  })
  beforeEach(async () => {
    c = await (await import('@/lib/shared/db')).getClient()
    await c.query('BEGIN')
    tx.now.client = c
    await sql(`INSERT INTO site_settings (key, value) VALUES ('business_state_code', '33') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`)
  })
  afterEach(async () => {
    await c.query('ROLLBACK')
    c.release()
  })
  afterAll(async () => {
    global.fetch = realFetch
    await endPool()
  })

  it('a shop order: each line without its tax, a picked service as a line; coupon, business discount, delivery and cash fee beside them', async () => {
    const drill = await product('Drill', 1180, 18, '8467')
    const service = await add(`INSERT INTO product_addons (product_id, kind, name, price, gst_rate, hsn_code) VALUES ($1, 'service', 'Installation', 354, 18, '998719')`, [drill])
    const cart = [{ product: drill, quantity: 1, price: 1180, addon: service }, { product: await product('Book', 999, 5, '4901'), quantity: 1, price: 999 }]
    const b = await sent(await bought('Tamil Nadu', cart, { coupon: 150, business: 100, delivery: 60, codFee: 40 }))
    expect(portalErrors(b)).toEqual([])
    expect(lines(b).sort((x, y) => Number(y[4]) - Number(x[4]))).toEqual([
      ['N', 1, 'NOS', 1000, 1000, 0, 1000, 18, 90, 0, 1180],
      ['N', 1, 'NOS', 951.43, 951.43, 0, 951.43, 5, 23.79, 0, 999.01],
      ['Y', 1, 'OTH', 300, 300, 0, 300, 18, 27, 0, 354],
    ])
    expect(b.ValDtls).toMatchObject({ AssVal: 2251.43, CgstVal: 140.79, SgstVal: 140.79, IgstVal: 0, OthChrg: 100, Discount: 250, RndOffAmt: -0.01, TotInvVal: 2383 })
  })

  it('packs: in pieces, at the price of a piece', async () => {
    // Three boxes at 113 the box, as the shop keeps them: the price is that of a box.
    const pieces = await sent(await bought('Tamil Nadu', [{ product: await bolts(), quantity: 3, price: 113, unit: 'box' }]))
    expect(portalErrors(pieces)).toEqual([])
    expect(lines(pieces)).toEqual([['N', 36, 'NOS', 7.98, 287.29, 0, 287.29, 18, 25.86, 0, 339.01]])
  })

  it('packs of a category that counts by the box: in boxes', async () => {
    const category = await add(`INSERT INTO categories (name, slug, default_uqc) VALUES ('Boxed', $1, 'BOX')`, [`boxed-${tag}`])
    const boxes = await sent(await bought('Tamil Nadu', [{ product: await bolts(category), quantity: 3, price: 113, unit: 'box' }]))
    expect(portalErrors(boxes)).toEqual([])
    expect(lines(boxes)).toEqual([['N', 3, 'BOX', 95.763, 287.29, 0, 287.29, 18, 25.86, 0, 339.01]])
  })

  it('an order to another state: IGST', async () => {
    const b = await sent(await bought('Karnataka', [{ product: await product('Drill', 1180, 18, '8467'), quantity: 2, price: 1180 }], { delivery: 75.5 }))
    expect(portalErrors(b)).toEqual([])
    expect(b).toMatchObject({ BuyerDtls: { Pos: '29' }, ValDtls: { AssVal: 2000, CgstVal: 0, IgstVal: 360, OthChrg: 75.5, Discount: 0, RndOffAmt: 0, TotInvVal: 2435.5 } })
  })

  it('a typed invoice: the price of a piece beside a quantity in packs, a discount in the price of its line', async () => {
    const { createOfflineInvoice, createOrderSchema } = await import('@/lib/orders/offline-invoice')
    const items = [
      { product_id: await bolts(), product_name: 'Bolt', unit_price: 9.4, quantity: 7, gst_rate: 18, buy_unit: 'box', sell_unit_factor: 12, sell_unit_dimension: 'count', discount_pct: 7.5, hsn_code: '7318' },
      { product_name: 'Steel rack', unit_price: 333.33, quantity: 3, gst_rate: 12, buy_unit: 'pcs', discount_pct: 12.5, hsn_code: '9403' },
    ]
    const data = createOrderSchema.parse({ customerName: 'Asha Traders', customerPhone: '9000000001', addressLine1: '4 Mount Road', city: 'Chennai', state: 'Tamil Nadu', postalCode: '600002', items, paymentMode: 'cash' })
    const b = await sent((await createOfflineInvoice(data, { batchAssignments: [], serialAssignments: [] })).orderId)
    expect(portalErrors(b)).toEqual([])
    expect(b.ItemList.map(i => [i.Qty, i.Unit])).toEqual([[84, 'NOS'], [3, 'NOS']])
    expect([b.ValDtls.OthChrg, b.ValDtls.Discount]).toEqual([0, 0])
  })

  it("an invoice made of a quotation: a business buyer's discount in its lines, the paise between them and the total as rounding", async () => {
    const quote = await add(
      `INSERT INTO quotations (quote_number, status, consignee_name, consignee_addr1, consignee_city, consignee_state, consignee_pincode) VALUES ($1, 'final', 'Asha Traders', '4 Mount Road', 'Chennai', 'Tamil Nadu', '600002')`,
      [`Q-${tag}`]
    )
    const bolt = await bolts()
    // Rates without GST, for a piece; what a line comes to is kept to four places.
    const rows: [string | null, string, number, string, number, number, number][] = [
      [bolt, 'Bolt', 5, 'box', 7.9661, 10, 12],
      ...Array.from({ length: 8 }, (_, k): [null, string, number, string, number, number, number] => [null, `Bracket ${k}`, 7, 'PCS', 33.3377 + k, 12.5, 1]),
    ]
    for (const [k, [productId, name, qty, unit, rate, discount, factor]] of rows.entries())
      await sql(
        `INSERT INTO quotation_items (quotation_id, position, description, hsn_code, gst_rate, quantity, unit, buy_unit, sold_unit_factor, rate, discount_pct, amount, product_id)
         VALUES ($1, $2, $3, '7318', 18, $4, $5, $5, $6, $7, $8, $9, $10)`,
        [quote, k, name, qty, unit, factor > 1 ? factor : null, rate, discount, (qty * factor * rate * (1 - discount / 100)).toFixed(4), productId]
      )
    const { POST } = await import('../../../document-service/src/admin/quotations/convert-to-invoice')
    const req = new Request('http://localhost/x', { method: 'POST', body: '{}' })
    const claims = { internal: true, adminId: '00000000-0000-4000-a000-0000000000a1', role: 'administrator', scopes: [] }
    const made = await (await POST(Object.assign(req, { claims }) as never, { params: Promise.resolve({ id: quote }) })).json()
    expect(made).toMatchObject({ success: true, savedAsDraft: false })
    const b = await sent(made.orderId)
    expect(portalErrors(b)).toEqual([])
    expect(b.ItemList[0]).toMatchObject({ Qty: 60, Unit: 'NOS', UnitPrice: 7.17, AssAmt: 430.17 })
    expect(b.ValDtls).toMatchObject({ OthChrg: 0, Discount: 0 })
    expect(Math.abs(b.ValDtls.RndOffAmt)).toBeGreaterThan(0)
  })

  it.each([
    ['with IGST', false, 'EXPWP', { AssVal: 3390.76, IgstVal: 468.24 }],
    ['under a letter of undertaking', true, 'EXPWOP', { AssVal: 3859, IgstVal: 0 }],
  ])('a sale abroad %s: its lines bear the delivery charge', async (_how, letter, type, sums) => {
    if (letter) {
      const { lutYearOf } = await import('@jeffi/gst')
      const { INDIA_REGION, zonedToday } = await import('@jeffi/i18n')
      await sql(`INSERT INTO site_settings (key, value) VALUES ('business_lut_number', 'AD290326012345X'), ('business_lut_year', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [
        lutYearOf(zonedToday(INDIA_REGION.timeZone)),
      ])
    }
    await product('Lathe', 1180, 18, '8458')
    await product('Atlas', 999, 5, '4901')
    const { upsertMarketplaceOrder } = await import('@/lib/marketplace/upsert')
    const { orderId } = await upsertMarketplaceOrder({
      channel: 'amazon', externalOrderId: `EX-${tag}-${type}`, status: 'created', eventAt: null, total: 3859,
      shipping: { city: 'New York', state: 'New York', postalCode: '10001', country: 'US' },
      lines: [
        { lineId: 'L1', sku: `Lathe-${tag}`, quantity: 2, unitPrice: 1180, unitTax: 0 },
        { lineId: 'L2', sku: `Atlas-${tag}`, quantity: 1, unitPrice: 999, unitTax: 0 },
      ],
    })
    await numbered(orderId)
    const b = await sent(orderId)
    expect(portalErrors(b)).toEqual([])
    expect(b.TranDtls.SupTyp).toBe(type)
    expect(b.ValDtls).toMatchObject({ ...sums, CgstVal: 0, SgstVal: 0, OthChrg: 0, Discount: 0, RndOffAmt: 0, TotInvVal: 3859 })
  })
})
