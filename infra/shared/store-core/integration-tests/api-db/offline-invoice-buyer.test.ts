// @vitest-environment node
//
// DB-backed (jeffi_test): an offline invoice keeps the "Buyer (Bill to)" staff typed apart from the consignee. The buyer
// is the order's customer and has a billing row of its own; the consignee keeps the delivery row. A registered buyer's
// state sets the tax. The order belongs to the account staff picked, here and after an edit or a correction in the document
// service. Each case runs in a transaction that is rolled back.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { defaultsForCountry, type StoreRegion } from '@jeffi/i18n'
import { API_DB_ENABLED, FIXTURES, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

const tx = vi.hoisted(() => ({ client: null as PoolClient | null, mails: [] as unknown[][], region: null as StoreRegion | null }))
vi.mock('@/lib/shared/db', async importOriginal => {
  const real = await importOriginal<typeof import('@/lib/shared/db')>()
  return {
    ...real,
    queryMany: async (sql: string, params?: unknown[]) => (tx.client ? (await tx.client.query(sql, params)).rows : real.queryMany(sql, params)),
    queryOne: async (sql: string, params?: unknown[]) => (tx.client ? ((await tx.client.query(sql, params)).rows[0] ?? null) : real.queryOne(sql, params)),
    withTransaction: async (fn: (c: PoolClient) => Promise<unknown>) => (tx.client ? fn(tx.client) : real.withTransaction(fn as any)),
  }
})
vi.mock('@jeffi/tenancy', async importOriginal => {
  const db = () => import('@/lib/shared/db')
  return {
    ...(await importOriginal<typeof import('@jeffi/tenancy')>()),
    query: async (sql: string, params?: any[]) => tx.client!.query(sql, params),
    queryMany: async (sql: string, params?: any[]) => (await db()).queryMany(sql, params),
    queryOne: async (sql: string, params?: any[]) => (await db()).queryOne(sql, params),
    withTransaction: async (fn: (c: any) => Promise<unknown>) => (await db()).withTransaction(fn),
  }
})
vi.mock('../../../../../document-service/src/lib/mail', () => ({ sendInvoiceFinalizedEmail: async () => ({ success: true }) }))
vi.mock('../../../../../document-service/src/lib/customer-links', () => ({ invoiceUrlForOrder: async () => 'https://shop.test/invoice' }))
vi.mock('@/lib/catalog/site-controls', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/catalog/site-controls')>()),
  getFeatureFlags: async () => ({ gstEnabled: true, inventoryValidationEnabled: false }),
  getBusinessValues: async () => ({ businessStateCode: '29' }),
}))
vi.mock('@/lib/region/store-region-server', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/region/store-region-server')>()),
  getStoreRegion: async () => tx.region ?? (await import('@/lib/region/store-region')).INDIA_REGION,
}))
vi.mock('../../../../../document-service/src/lib/store-region', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../../document-service/src/lib/store-region')>()),
  getStoreRegion: async () => tx.region ?? (await import('@/lib/region/store-region')).INDIA_REGION,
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

  // A route of the document service, asked by staff.
  type Route = (req: any, ctx: any) => Promise<Response>
  const doc = async (route: Route, id: string, body: unknown = {}) => {
    const { NextRequest } = await import('../../../../../document-service/src/next')
    const req = new NextRequest('http://doc/x', { method: 'PATCH', body: JSON.stringify(body) })
    req.claims = { internal: true, tenantId: 't', adminId: FIXTURES.adminId, role: 'admin', scopes: ['invoices:read', 'invoices:write', 'quotations:write'] } as any
    const res = await route(req, { params: Promise.resolve({ id }) })
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200)
  }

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
    tx.region = null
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

  describe("the customer's country", () => {
    // A German store with 19% VAT in its prices, which taxes an order to Switzerland not at all.
    const GERMANY: StoreRegion = { country: 'DE', isIndia: false, ...defaultsForCountry('DE'), taxRegime: 'simple', pricesIncludeTax: true }
    const PARIS = { customerName: 'Marie Martin', customerPhone: '+33612345678', addressLine1: '12 Rue Exemple', city: 'Paris', state: '', postalCode: '75001' }
    const VIENNA = { ...BUYER, phone: '+4366412345678', addressLine1: 'Ring 4', city: 'Wien', state: '', postalCode: '1010', country: 'AT' }
    const abroad = async () => {
      tx.region = GERMANY
      await c.query(`INSERT INTO site_settings (key, value) VALUES ('store_currency', 'EUR') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`)
      await c.query(`DELETE FROM tax_rates`)
      await c.query(`INSERT INTO tax_rates (name, country, rate) VALUES ('MwSt.', 'DE', 19)`)
    }
    const countries = async (id: string) => {
      const o = await saved(id)
      return { ship: [o.ship.country, o.ship.country_code], bill: [o.bill.country, o.bill.country_code] }
    }
    const inGermany = ['Germany', 'DE']
    const inFrance = ['France', 'FR']

    it('is the one chosen on the invoice, for the buyer too, and the store’s own without a choice', async () => {
      await abroad()
      expect(await countries((await make(PARIS)).orderId)).toEqual({ ship: inGermany, bill: inGermany })
      expect(await countries((await make({ ...PARIS, country: 'fr' })).orderId)).toEqual({ ship: inFrance, bill: inFrance })
      expect(await countries((await make({ ...PARIS, country: 'FR', billTo: VIENNA })).orderId)).toEqual({ ship: inFrance, bill: ['Austria', 'AT'] })
      await expect(make({ ...PARIS, country: 'Atlantis' })).rejects.toThrow(/Choose the country/)
    })

    it('leaves the tax as it is at home', async () => {
      await abroad()
      const home = await saved((await make(PARIS)).orderId)
      expect(home).toMatchObject({ total_amount: 2000, tax_amount: 319.33 })
      const swiss = await saved((await make({ ...PARIS, city: 'Zürich', postalCode: '8001', country: 'CH' })).orderId)
      expect([swiss.ship.country_code, swiss.tax_amount, swiss.total_amount]).toEqual(['CH', 319.33, 2000])
    })

    it('is saved with a draft, changed on it and on an issued invoice, and kept by a request that names none', async () => {
      await abroad()
      const { POST } = await import('../../../../../document-service/src/admin/invoices/drafts')
      await doc(POST, '', { ...PARIS, items, paymentMode: 'cash', country: 'FR', notes: `draft-${tag}` })
      const draft = (await one(`SELECT id FROM orders WHERE notes = $1`, [`draft-${tag}`])).id
      expect(await countries(draft)).toEqual({ ship: inFrance, bill: inFrance })
      const { PATCH } = await import('../../../../../document-service/src/admin/invoices/draft')
      await doc(PATCH, draft, { ...PARIS, items, paymentMode: 'cash', country: 'BE', billTo: VIENNA })
      expect(await countries(draft)).toEqual({ ship: ['Belgium', 'BE'], bill: ['Austria', 'AT'] })
      await doc(PATCH, draft, { ...PARIS, items, paymentMode: 'cash', billTo: { ...VIENNA, country: undefined } })
      expect(await countries(draft)).toEqual({ ship: ['Belgium', 'BE'], bill: ['Austria', 'AT'] })

      const { PATCH: editIssued } = await import('../../../../../document-service/src/admin/invoices/edit')
      const issued = (await make(PARIS)).orderId
      // A counter customer without a street has a country all the same.
      await doc(editIssued, issued, { ...PARIS, addressLine1: '', items, paymentMode: 'cash', country: 'FR', billTo: { ...VIENNA, country: 'CH' } })
      expect(await countries(issued)).toEqual({ ship: inFrance, bill: ['Switzerland', 'CH'] })
    })

    it('follows a correction onto the invoice when it is published', async () => {
      await abroad()
      const id = (await make(PARIS)).orderId
      await doc((await import('../../../../../document-service/src/admin/invoices/amendment-draft')).POST, id)
      const draft = (await one(`SELECT id FROM orders WHERE draft_of_id = $1`, [id])).id
      await doc((await import('../../../../../document-service/src/admin/invoices/draft')).PATCH, draft, { ...PARIS, items, paymentMode: 'cash', country: 'FR', billTo: VIENNA })
      expect(await countries(id)).toEqual({ ship: inGermany, bill: inGermany })
      await doc((await import('../../../../../document-service/src/admin/invoices/publish')).POST, draft)
      const { orderAddressSql } = await import('@jeffi/gst')
      const printed = await one(`SELECT ${orderAddressSql('o')}->>'country' AS ship, ${orderAddressSql('o', 'billing')}->>'country' AS bill FROM orders o WHERE o.id = $1`, [id])
      expect(printed).toEqual({ ship: 'France', bill: 'Austria' })
    })

    it('is India in an Indian store, whatever a request says', async () => {
      const id = (await make({ country: 'FR', billTo: { ...BUYER, country: 'AT' } })).orderId
      expect(await countries(id)).toEqual({ ship: ['India', 'IN'], bill: ['India', 'IN'] })
      const { PATCH } = await import('../../../../../document-service/src/admin/invoices/edit')
      await doc(PATCH, id, { ...CONSIGNEE, items, paymentMode: 'cash', country: 'FR', billTo: { ...BUYER, country: 'AT' } })
      expect(await countries(id)).toEqual({ ship: ['India', 'IN'], bill: ['India', 'IN'] })
    })
  })

  it("made from a quotation, its lines carry the article number of what was sold: the size's, the option's, the product's", async () => {
    const add = async (table: string, cols: Record<string, unknown>) => {
      const names = Object.keys(cols)
      return (await one<{ id: string }>(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, Object.values(cols))).id
    }
    const product_id = await add('products', { sku: `coffee-${tag}`, name: 'Coffee', slug: `coffee-${tag}`, base_price: 100 })
    const variant_id = await add('product_variants', { product_id, variant_name: '250 g', sku: `coffee-250-${tag}` })
    const sub_variant_id = await add('product_sub_variants', { product_id, variant_id, sub_variant_name: 'Ground', sku: `coffee-250-ground-${tag}` })
    const quote = await add('quotations', { quote_number: `QT-${tag}`, status: 'final', consignee_name: 'Ravi Kumar', consignee_state: 'Karnataka' })
    for (const [i, cols] of [{ product_id }, { product_id, variant_id }, { product_id, variant_id, sub_variant_id }, {}].entries())
      await add('quotation_items', { quotation_id: quote, position: i, description: `Line ${i}`, quantity: 1, rate: 100, amount: 100, ...cols })
    await doc((await import('../../../../../document-service/src/admin/quotations/convert-to-invoice')).POST, quote, { paymentMode: 'cash' })
    const lines = await c.query(`SELECT product_sku FROM order_items WHERE order_id = (SELECT converted_order_id FROM quotations WHERE id = $1) ORDER BY product_name`, [quote])
    expect(lines.rows.map(r => r.product_sku)).toEqual([`coffee-${tag}`, `coffee-250-${tag}`, `coffee-250-ground-${tag}`, ''])
  })

  it('its correction starts with the way it was paid', async () => {
    const { POST } = await import('../../../../../document-service/src/admin/invoices/amendment-draft')
    const { orderId } = await make({})
    for (const way of ['bank_transfer', 'cheque', null]) {
      await c.query(`UPDATE orders SET payment_status = $2, paid_via = $3 WHERE id = $1`, [orderId, way ? 'paid' : 'unpaid', way])
      await doc(POST, orderId)
      expect(await one(`DELETE FROM orders WHERE draft_of_id = $1 RETURNING payment_status, paid_via`, [orderId])).toEqual({ payment_status: way ? 'paid' : 'unpaid', paid_via: way })
    }
  })

  describe('its account', () => {
    const account = async (email: string, phone: string | null, more: Record<string, unknown> = {}) => {
      const cols = { email, phone, first_name: 'Ravi', user_type: 'customer', is_guest: false, ...more }
      const names = Object.keys(cols)
      return (await one<{ id: string }>(`INSERT INTO users (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, Object.values(cols))).id
    }
    const accountOf = async (id: string) => (await one(`SELECT user_id FROM orders WHERE id = $1`, [id])).user_id
    const typed = async (extra: Record<string, unknown> = {}) => (await make(extra)).orderId
    const editInvoice = async (id: string, extra: Record<string, unknown>) =>
      doc((await import('../../../../../document-service/src/admin/invoices/edit')).PATCH, id, { ...CONSIGNEE, items, paymentMode: 'cash', ...extra })

    it('is the one staff picked while the order carries its mail address or phone, never one staff typed over', async () => {
      // The form drops India's +91 from the account's phone.
      const picked = await account(`picked-${tag}@shop.test`, `+91${CONSIGNEE.customerPhone}`)
      expect(await accountOf(await typed({ customerId: picked }))).toBe(picked)
      expect(await accountOf(await typed({ customerId: picked, customerEmail: `picked-${tag}@shop.test`, customerPhone: '9000000009' }))).toBe(picked)
      expect(await accountOf(await typed({ customerId: picked, customerPhone: '9000000009' }))).toBeNull()
      expect(await accountOf(await typed({ customerId: picked, customerPhone: '', customerEmail: '' }))).toBeNull()
      // The buyer's, where one is named apart from the consignee.
      const buyer = await account(BUYER.email, null, { user_type: 'business' })
      expect(await accountOf(await typed({ billTo: BUYER, customerId: buyer }))).toBe(buyer)
    })

    it('without a pick is the one the order names with mail address and phone together, as "My Orders" lists it', async () => {
      await account(CONSIGNEE.customerEmail, CONSIGNEE.customerPhone, { is_guest: true, user_type: 'business' })
      expect(await accountOf(await typed())).toBeNull()
      const theirs = await account(CONSIGNEE.customerEmail, CONSIGNEE.customerPhone)
      expect(await accountOf(await typed())).toBe(theirs)
      expect(await accountOf(await typed({ customerPhone: '9000000009' }))).toBeNull()
      expect(await accountOf(await typed({ customerEmail: `else-${tag}@shop.test` }))).toBeNull()
    })

    it('stays through an edit, also after the account changed, until staff make the invoice out to somebody else', async () => {
      const picked = await account(CONSIGNEE.customerEmail, null)
      const id = await typed({ customerId: picked })
      await c.query(`UPDATE users SET email = $2, phone = '9000000077' WHERE id = $1`, [picked, `moved-${tag}@shop.test`])
      await editInvoice(id, { notes: 'Two days later' })
      expect(await accountOf(id)).toBe(picked)

      const other = await account(`other-${tag}@shop.test`, '9000000055')
      await editInvoice(id, { customerName: 'Other', customerEmail: `other-${tag}@shop.test`, customerPhone: '9000000055' })
      expect(await accountOf(id)).toBe(other)
      await editInvoice(id, { customerName: 'Nobody known', customerEmail: `nobody-${tag}@shop.test`, customerPhone: '9000000066' })
      expect(await accountOf(id)).toBeNull()
      await editInvoice(id, { customerId: picked, customerEmail: `moved-${tag}@shop.test`, customerPhone: '9000000077' })
      expect(await accountOf(id)).toBe(picked)
    })

    it('follows a correction that names another customer, when it is published', async () => {
      const first = await account(CONSIGNEE.customerEmail, null)
      const second = await account(`second-${tag}@shop.test`, null)
      const id = await typed({ customerId: first })
      await doc((await import('../../../../../document-service/src/admin/invoices/amendment-draft')).POST, id)
      const draft = (await one(`SELECT id FROM orders WHERE draft_of_id = $1`, [id])).id
      expect(await accountOf(draft)).toBe(first)
      const { PATCH } = await import('../../../../../document-service/src/admin/invoices/draft')
      await doc(PATCH, draft, { ...CONSIGNEE, items, paymentMode: 'cash', customerId: second, customerEmail: `second-${tag}@shop.test` })
      expect([await accountOf(draft), await accountOf(id)]).toEqual([second, first])
      await doc((await import('../../../../../document-service/src/admin/invoices/publish')).POST, draft)
      expect(await accountOf(id)).toBe(second)
    })

    it('counts what is owed on it against the customer’s credit, not a draft or goods that came back', async () => {
      const customer = await account(CONSIGNEE.customerEmail, null)
      await c.query(`INSERT INTO customer_profiles (user_id, credit_limit) VALUES ($1, 5000)`, [customer])
      const { getCustomerCreditStatus } = await import('@/lib/payments/financial')
      const orders = [await typed({ customerId: customer, paymentMode: 'credit' }), await typed({ customerId: customer, paymentMode: 'credit' }), await typed({ customerId: customer, paymentMode: 'credit' })]
      await c.query(`UPDATE orders SET status = 'draft' WHERE id = $1`, [orders[1]])
      await c.query(`UPDATE orders SET status = 'returned' WHERE id = $1`, [orders[2]])
      expect(await getCustomerCreditStatus(customer)).toEqual({ credit_limit: 5000, outstanding: 2000, available: 3000, is_over_limit: false })
      // The customer asked to cancel it and staff refused: the order goes on, and so does what is owed on it.
      await c.query(`UPDATE orders SET status = 'cancel_rejected' WHERE id = $1`, [orders[0]])
      expect((await getCustomerCreditStatus(customer)).outstanding).toBe(2000)
    })

    it('is no abandoned checkout when staff cancel the invoice within minutes', async () => {
      const customer = await account(CONSIGNEE.customerEmail, null)
      const id = await typed({ customerId: customer, paymentMode: 'credit' })
      await c.query(`UPDATE orders SET status = 'cancelled', payment_status = 'cancelled', created_at = NOW() - interval '2 minutes' WHERE id = $1`, [id])
      const { abandonedCheckout } = await import('@/lib/campaigns/scenarios/abandoned-checkout')
      const reminded = async () => {
        // Saving stamps updated_at with the transaction's now: ask as if the wait after it had passed.
        const params = { ...abandonedCheckout.defaultParams, minMinutesAfterCancel: -1 }
        const found = await abandonedCheckout.findEligible({ campaign: { kind: `test-${tag}`, delay_hours: 1 }, params } as any)
        return found.some((r: any) => r.user_id === customer)
      }
      expect(await reminded()).toBe(false)
      // The same in the shop is one.
      await c.query(`UPDATE orders SET source = 'online' WHERE id = $1`, [id])
      expect(await reminded()).toBe(true)
    })

    it('leaves an order of the shop with whom it was placed by', async () => {
      const shopper = await account(`shopper-${tag}@shop.test`, null)
      const id = await typed()
      await c.query(`UPDATE orders SET source = 'online', user_id = $2 WHERE id = $1`, [id, shopper])
      const { TYPED_ORDER_ACCOUNT } = await import('@jeffi/api-contracts')
      await c.query(TYPED_ORDER_ACCOUNT, [id, null, CONSIGNEE.customerEmail, CONSIGNEE.customerPhone])
      expect(await accountOf(id)).toBe(shopper)
    })
  })
})
