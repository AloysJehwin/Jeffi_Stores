// @vitest-environment node
//
// DB-backed (jeffi_test): an offline invoice keeps the "Buyer (Bill to)" staff typed apart from the consignee. The buyer
// is the order's customer and has a billing row of its own; the consignee keeps the delivery row. A registered buyer's
// state sets the tax. Each case runs in a transaction that is rolled back.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

const tx = vi.hoisted(() => ({ client: null as PoolClient | null, mails: [] as unknown[][] }))
vi.mock('@/lib/shared/db', async importOriginal => {
  const real = await importOriginal<typeof import('@/lib/shared/db')>()
  return {
    ...real,
    queryMany: async (sql: string, params?: unknown[]) => (tx.client ? (await tx.client.query(sql, params)).rows : real.queryMany(sql, params)),
    queryOne: async (sql: string, params?: unknown[]) => (tx.client ? ((await tx.client.query(sql, params)).rows[0] ?? null) : real.queryOne(sql, params)),
    withTransaction: async (fn: (c: PoolClient) => Promise<unknown>) => (tx.client ? fn(tx.client) : real.withTransaction(fn as any)),
  }
})
vi.mock('@/lib/catalog/site-controls', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/catalog/site-controls')>()),
  getFeatureFlags: async () => ({ gstEnabled: true, inventoryValidationEnabled: false }),
  getBusinessValues: async () => ({ businessStateCode: '29' }),
}))
vi.mock('@/lib/region/store-region-server', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/region/store-region-server')>()),
  getStoreRegion: async () => (await import('@/lib/region/store-region')).INDIA_REGION,
}))
vi.mock('@/lib/email', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/email')>()),
  sendInvoiceFinalizedEmail: async (...args: unknown[]) => void tx.mails.push(args),
}))
vi.mock('@/lib/shared/customer-links', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/shared/customer-links')>()),
  invoiceUrlForOrder: async () => 'https://shop.test/invoice',
}))

describe.skipIf(!API_DB_ENABLED)('the buyer of an offline invoice (real DB)', () => {
  let c: PoolClient
  const tag = uniqueSuffix()
  const one = async <T extends Record<string, any>>(text: string, params?: unknown[]) => (await c.query<T>(text, params)).rows[0]

  // A store in Karnataka sends goods to Mysuru.
  const CONSIGNEE = {
    customerName: 'Ravi Kumar', customerPhone: '9000000001', customerEmail: `ravi-${tag}@shop.test`,
    addressLine1: '12 Palace Road', addressLine2: '', city: 'Mysuru', state: 'Karnataka', postalCode: '570001',
  }
  const items = [{ product_name: `Steel rack ${tag}`, unit_price: 1000, quantity: 2, gst_rate: 18, discount_pct: 0, buy_unit: 'pcs' }]
  const BUYER = {
    name: 'Chennai Traders', phone: '9000000002', email: `accounts-${tag}@shop.test`,
    addressLine1: '4 Mount Road', addressLine2: 'Floor 2', city: 'Chennai', state: 'Tamil Nadu', postalCode: '600002',
  }
  const make = async (extra: Record<string, unknown>) => {
    const { createOfflineInvoice, createOrderSchema } = await import('@/lib/orders/offline-invoice')
    const data = createOrderSchema.parse({ ...CONSIGNEE, items, paymentMode: 'cash', ...extra })
    return createOfflineInvoice(data, { batchAssignments: [], serialAssignments: [] })
  }
  const saved = (id: string) =>
    one(
      `SELECT o.customer_name, o.customer_phone, o.customer_email, o.buyer_gstin, o.is_igst, o.subtotal::float, o.tax_amount::float,
              o.total_amount::float, o.taxable_amount::float, o.cgst_amount::float, o.sgst_amount::float, o.igst_amount::float,
              o.shipping_address_id = o.billing_address_id AS one_row,
              to_jsonb(s) - 'id' - 'created_at' - 'updated_at' AS ship, to_jsonb(b) - 'id' - 'created_at' - 'updated_at' AS bill
         FROM orders o JOIN addresses s ON s.id = o.shipping_address_id JOIN addresses b ON b.id = o.billing_address_id
        WHERE o.id = $1`,
      [id]
    )
  const row = (a: typeof BUYER, type: string) => ({
    full_name: a.name, phone: a.phone, address_line1: a.addressLine1, address_line2: a.addressLine2 || null, city: a.city,
    state: a.state, postal_code: a.postalCode, user_id: null, address_type: type,
  })
  const consigneeRow = row({ ...CONSIGNEE, name: CONSIGNEE.customerName, phone: CONSIGNEE.customerPhone } as any, 'shipping')

  beforeAll(() => requireTestDb())
  beforeEach(async () => {
    const db = await import('@/lib/shared/db')
    c = await db.getClient()
    await c.query('BEGIN')
    tx.client = c
    tx.mails.length = 0
  })
  afterEach(async () => {
    tx.client = null
    await c.query('ROLLBACK')
    c.release()
  })
  afterAll(endPool)

  it('without a separate buyer is what it always was, to the paisa', async () => {
    const r = await make({ buyerGstin: '29AAAPS1234S1ZH' })
    const o = await saved(r.orderId)
    expect(o).toMatchObject({
      customer_name: 'Ravi Kumar', customer_phone: '9000000001', customer_email: CONSIGNEE.customerEmail, buyer_gstin: '29AAAPS1234S1ZH',
      is_igst: false, one_row: true, subtotal: 2000, tax_amount: 305.08, total_amount: 2000, taxable_amount: 1694.92, cgst_amount: 152.54,
      sgst_amount: 152.54, igst_amount: 0,
    })
    expect(o.ship).toMatchObject(consigneeRow)
    expect(tx.mails.map(m => m[0])).toEqual([CONSIGNEE.customerEmail])
  })

  it("keeps a registered buyer of another state as the customer, with a billing row of its own, and taxes in the buyer's state", async () => {
    const r = await make({ buyerGstin: '33AAAPS1234S1ZH', billTo: BUYER })
    const o = await saved(r.orderId)
    expect(o).toMatchObject({
      customer_name: 'Chennai Traders', customer_phone: '9000000002', customer_email: BUYER.email, buyer_gstin: '33AAAPS1234S1ZH',
      is_igst: true, one_row: false, subtotal: 2000, tax_amount: 305.08, total_amount: 2000, taxable_amount: 1694.92, cgst_amount: 0,
      sgst_amount: 0, igst_amount: 305.08,
    })
    expect(o.ship).toMatchObject(consigneeRow)
    expect(o.bill).toMatchObject(row(BUYER, 'billing'))
    expect(o.bill.country_code).toBe(o.ship.country_code)
    expect(tx.mails.map(m => [m[0], m[1]])).toEqual([[BUYER.email, 'Chennai Traders']])
  })

  it('taxes a buyer without a GSTIN where the goods go', async () => {
    const r = await make({ buyerGstin: '', billTo: { ...BUYER, phone: '', email: '' } })
    const o = await saved(r.orderId)
    expect(o).toMatchObject({ is_igst: false, igst_amount: 0, customer_name: 'Chennai Traders', customer_phone: '9000000001', customer_email: CONSIGNEE.customerEmail })
    expect(o.bill).toMatchObject({ ...row(BUYER, 'billing'), phone: '' })
  })
})
