import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks — module boundaries only; pricing / GST / line-item rules run for real.
// ---------------------------------------------------------------------------

vi.mock('../../src/lib/reply-context', () => ({ invoiceReply: async () => null, recordEmailSend: async () => {} }))
vi.mock('@/lib/shared/customer-links', () => ({
  documentUrl: vi.fn(async (app: string, token: string) => `https://${app}-acme.jeffistores.in/${token}`),
  orderUrlById: vi.fn(async (id: string) => `https://acme.jeffistores.in/account/orders/${id}`),
  invoiceUrlForOrder: vi.fn(async () => 'https://invoice-acme.jeffistores.in/TOKEN'),
}))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/orders/inventory', () => ({
  logStockMovement: vi.fn(),
  recomputeStockStatusForProduct: vi.fn(),
}))
vi.mock('@/lib/catalog/shelf', () => ({
  syncPerishableStock: vi.fn(),
  decrementNonPerishableShelfStock: vi.fn(),
}))
vi.mock('@/lib/email', () => ({ sendInvoiceFinalizedEmail: vi.fn() }))
vi.mock('@/lib/orders/inventory-deduct', async orig => ({
  ...(await orig<typeof import('@/lib/orders/inventory-deduct')>()),
  deleteBatchIfEmpty: vi.fn(),
}))
vi.mock('@/lib/catalog/site-controls', () => ({
  getFeatureFlags: vi.fn(),
  getBusinessValues: vi.fn(),
}))
// How an issued invoice's difference is booked runs on a database: store-core's stock-correction test, both copies.
vi.mock('../../src/lib/invoice-stock', async orig => ({
  ...(await orig<typeof import('../../src/lib/invoice-stock')>()),
  piecesOnLines: vi.fn(),
  bookStockCorrection: vi.fn(),
}))
vi.mock('../../src/lib/store-region', async importOriginal => {
  const { INDIA_REGION } = await import('@jeffi/i18n')
  return { ...(await importOriginal<typeof import('../../src/lib/store-region')>()), getStoreRegion: vi.fn(async () => INDIA_REGION) }
})

import { PATCH } from '@/app/api/(admin)/admin/invoices/[id]/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, withTransaction } from '@/lib/shared/db'
import { sendInvoiceFinalizedEmail } from '@/lib/email'
import { logStockMovement } from '@/lib/orders/inventory'
import { syncPerishableStock, decrementNonPerishableShelfStock } from '@/lib/catalog/shelf'
import { deleteBatchIfEmpty, InsufficientStockError } from '@/lib/orders/inventory-deduct'
import { bookStockCorrection, piecesOnLines } from '../../src/lib/invoice-stock'
import { getFeatureFlags, getBusinessValues } from '@/lib/catalog/site-controls'
import { getStoreRegion } from '../../src/lib/store-region'
import { INDIA_REGION, defaultsForCountry } from '@jeffi/i18n'
import { TAXED_US, taxReads, taxedTotal } from './_taxed'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ADMIN = { adminId: 'admin-1', id: 'admin-1', role: 'super_admin', scopes: ['invoices'] }
const ORDER_ID = '550e8400-e29b-41d4-a716-446655440000'
const PRODUCT_ID = '111e4567-e89b-12d3-a456-426614174001'
const VARIANT_ID = '222e4567-e89b-12d3-a456-426614174002'
const SUB_VARIANT_ID = '333e4567-e89b-12d3-a456-426614174003'
const params = { params: Promise.resolve({ id: ORDER_ID }) }

function patchReq(body: unknown) {
  return new NextRequest(
    new Request(`http://localhost/api/admin/invoices/${ORDER_ID}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  )
}

const VALID_BODY = {
  customerName: 'Test Customer',
  customerEmail: 'test@example.com',
  customerPhone: '9876543210',
  addressLine1: '123 Main St',
  addressLine2: null,
  city: 'Chennai',
  state: 'Tamil Nadu',
  postalCode: '600001',
  buyerGstin: null,
  paymentMode: 'cash',
  invoiceDate: '2024-04-01',
  notes: null,
  items: [
    {
      product_id: PRODUCT_ID,
      product_name: 'Widget A',
      product_sku: 'WGT-A',
      variant_id: null,
      sub_variant_id: null,
      unit_price: '100',
      quantity: '2',
      gst_rate: '18',
      discount_pct: '0',
    },
  ],
}

const withItem = (patch: Record<string, unknown>) => ({ ...VALID_BODY, items: [{ ...VALID_BODY.items[0], ...patch }] })

const OFFLINE_ORDER = {
  id: ORDER_ID,
  source: 'offline',
  invoice_number: 'JS/24-25/APR/1',
  status: 'invoiced',
}
const DRAFT = { ...OFFLINE_ORDER, status: 'draft', invoice_number: null }

interface ClientOpts {
  existing?: any[] // order_items already on the invoice
  inUse?: any[] // of those taken out, what the customer has on them
  unit?: any // resolveLineUnit row (product_units)
  stock?: string // inventory_quantity at the targeted grain
  held?: string // pieces the invoice a correction draft amends still holds
  flags?: { perishable: boolean; serialized: boolean }
  batches?: any[]
  serials?: any[]
}

/** Fake pg client that answers by SQL shape, so tests don't depend on call order. */
function makeClient(o: ClientOpts = {}) {
  const calls: { sql: string; params: any[] }[] = []
  const client: any = {
    calls,
    release: vi.fn(),
    query: vi.fn(async (sql: string, p: any[] = []) => {
      calls.push({ sql, params: p })
      if (/^\s*SELECT[\s\S]*FROM order_items WHERE order_id/.test(sql)) return { rows: o.existing ?? [] }
      if (/FROM order_items i WHERE i\.id = ANY/.test(sql)) return { rows: o.inUse ?? [] }
      if (/FROM product_units/.test(sql)) return { rows: o.unit ? [o.unit] : [] }
      if (/SELECT inventory_quantity FROM/.test(sql)) return { rows: [{ inventory_quantity: o.stock ?? '100' }] }
      if (/FROM orders o\s+JOIN inventory_transactions/.test(sql)) return { rows: [{ held: o.held ?? '0' }] }
      if (/INSERT INTO order_items/.test(sql)) return { rows: [{ id: 'item-1' }] }
      if (/SELECT perishable, serialized/.test(sql))
        return { rows: [o.flags ?? { perishable: false, serialized: false }] }
      if (/FROM product_batches/.test(sql) && /SELECT id, quantity_remaining/.test(sql))
        return { rows: o.batches ?? [] }
      if (/FROM product_serials/.test(sql)) return { rows: o.serials ?? [] }
      if (/UPDATE product_batches/.test(sql) && /RETURNING/.test(sql))
        return { rows: [{ lot_number: 'L1', expiry_date: '2025-01-01' }] }
      return { rows: [] }
    }),
  }
  return client
}

function useClient(o: ClientOpts = {}) {
  const client = makeClient(o)
  vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))
  return client
}

const sqlCalls = (client: any, re: RegExp) => client.calls.filter((c: any) => re.test(c.sql))

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('PATCH /api/admin/invoices/[id]', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(queryOne).mockResolvedValue(OFFLINE_ORDER as any)
    vi.mocked(getFeatureFlags).mockResolvedValue({ gstEnabled: true, inventoryValidationEnabled: true } as any)
    vi.mocked(getBusinessValues).mockResolvedValue({ businessStateCode: '33' } as any)
    vi.mocked(logStockMovement).mockResolvedValue(undefined as any)
    vi.mocked(sendInvoiceFinalizedEmail).mockResolvedValue(undefined as any)
    vi.mocked(syncPerishableStock).mockResolvedValue(undefined as any)
    vi.mocked(decrementNonPerishableShelfStock).mockResolvedValue(undefined as any)
    vi.mocked(deleteBatchIfEmpty).mockResolvedValue(false as any)
  })

  // --- Auth / permission guards ---

  it('returns 401 when not authenticated', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null as any)
    const res = await PATCH(patchReq(VALID_BODY), params)
    expect(res.status).toBe(401)
    expect((await res.json()).error).toBe('Unauthorized')
  })

  it('returns 403 when scope is missing', async () => {
    vi.mocked(hasScope).mockReturnValue(false)
    const res = await PATCH(patchReq(VALID_BODY), params)
    expect(res.status).toBe(403)
    expect((await res.json()).error).toBe('Insufficient permissions')
  })

  // --- Not found / wrong type ---

  it('returns 404 when order does not exist', async () => {
    vi.mocked(queryOne).mockResolvedValue(null as any)
    const res = await PATCH(patchReq(VALID_BODY), params)
    expect(res.status).toBe(404)
    expect((await res.json()).error).toBe('Invoice not found')
  })

  it('returns 400 when order source is not offline', async () => {
    vi.mocked(queryOne).mockResolvedValue({ ...OFFLINE_ORDER, source: 'online' } as any)
    const res = await PATCH(patchReq(VALID_BODY), params)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/offline/)
  })

  // --- Validation (zod, field-level) ---

  it('refuses an invoice registered for e-invoicing', async () => {
    vi.mocked(queryOne).mockResolvedValue({ ...OFFLINE_ORDER, irn: 'IRN1', irn_status: 'generated' } as any)
    const res = await PATCH(patchReq(VALID_BODY), params)
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/registered for e-invoicing/)
    expect(withTransaction).not.toHaveBeenCalled()
  })

  it('keeps what the total holds beside the lines, and says a numbered invoice was corrected', async () => {
    vi.mocked(queryOne).mockResolvedValue({ ...OFFLINE_ORDER, discount_amount: '20.00', shipping_amount: '50.00' } as any)
    const client = useClient()
    expect((await PATCH(patchReq(VALID_BODY), params)).status).toBe(200)
    const [upd] = sqlCalls(client, /UPDATE orders[\s\S]*invoice_corrected_at/)
    expect(upd.params).toContain(230)
    expect(upd.params[18]).toBe(true)
  })

  it('keeps how a paid invoice was paid; credit says no way', async () => {
    const kept = async (paymentMode: string) => {
      const client = useClient()
      expect((await PATCH(patchReq({ ...VALID_BODY, paymentMode }), params)).status).toBe(200)
      const [upd] = sqlCalls(client, /UPDATE orders[\s\S]*paid_via = /)
      return upd.params[Number(/ELSE \$(\d+) END,\s*updated_at/.exec(upd.sql)![1]) - 1]
    }
    expect([await kept('card'), await kept('credit')]).toEqual(['card', null])
  })

  it('returns 400 with a field message when customerName is missing', async () => {
    const res = await PATCH(patchReq({ ...VALID_BODY, customerName: '' }), params)
    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.fields.customerName).toMatch(/Customer name is required/)
  })

  it('returns 400 when items array is empty', async () => {
    const res = await PATCH(patchReq({ ...VALID_BODY, items: [] }), params)
    expect(res.status).toBe(400)
    expect((await res.json()).fields.items).toMatch(/at least one/)
  })

  it('returns 400 with item field messages for zero quantity and out-of-range GST', async () => {
    const res = await PATCH(patchReq(withItem({ quantity: '0', gst_rate: '55' })), params)
    expect(res.status).toBe(400)
    const { fields } = await res.json()
    expect(fields['items.0.quantity']).toMatch(/greater than 0/)
    expect(fields['items.0.gst_rate']).toMatch(/cannot exceed/)
  })

  // --- Happy path ---

  it('hands an issued invoice to the stock correction: what its lines held before, booked once the new ones stand', async () => {
    const held = new Map()
    vi.mocked(piecesOnLines).mockResolvedValue(held)
    const client = useClient({ stock: '0', existing: [{ id: 'gone', product_id: null, variant_id: null, sub_variant_id: null, product_name: 'Freight', unit: 'PCS' }] })
    const res = await PATCH(patchReq(VALID_BODY), params)
    const json = await res.json()
    expect(res.status).toBe(200)
    expect(json.success).toBe(true)
    expect(json.movedToDraft).toBeUndefined()
    expect(json.savedItemIds).toEqual([{ product_id: PRODUCT_ID, variant_id: null, order_item_id: 'item-1' }])
    expect(piecesOnLines).toHaveBeenCalledWith(client, ORDER_ID)
    expect(bookStockCorrection).toHaveBeenCalledWith(client, ORDER_ID, held)
    const at = (re: RegExp) => client.query.mock.invocationCallOrder[client.query.mock.calls.findIndex((c: any[]) => re.test(c[0]))]
    expect(vi.mocked(piecesOnLines).mock.invocationCallOrder[0]).toBeLessThan(at(/DELETE FROM order_items/))
    expect(vi.mocked(bookStockCorrection).mock.invocationCallOrder[0]).toBeGreaterThan(at(/INSERT INTO order_items/))
    // Nothing of its own: the stock is the correction's to book, or to refuse.
    expect(sqlCalls(client, /inventory_quantity/)).toHaveLength(0)
    expect(logStockMovement).not.toHaveBeenCalled()
  })

  it("refuses an issued invoice the stock can't cover, in the sale's words, and never sends it back to draft", async () => {
    vi.mocked(bookStockCorrection).mockRejectedValue(
      new InsufficientStockError('Insufficient stock for "Widget A" — available: 1, required: 2', 'Sorry')
    )
    const client = useClient()
    const res = await PATCH(patchReq(VALID_BODY), params)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'Insufficient stock for "Widget A" — available: 1, required: 2', code: 'OUT_OF_STOCK' })
    expect(sqlCalls(client, /DELETE FROM invoices/)).toHaveLength(0)
    vi.mocked(bookStockCorrection).mockRejectedValue(new Error('Serial numbers for "Widget A" — expected 1 serial number(s), got 0'))
    const serial = await PATCH(patchReq(VALID_BODY), params)
    expect(serial.status).toBe(409)
    expect((await serial.json()).error).toBe('Serial numbers for "Widget A" — expected 1 serial number(s), got 0')
  })

  // --- A line keeps its row: what the customer has on it hangs there ---

  const EXISTING = { variant_id: null, sub_variant_id: null, product_name: 'Widget A', unit: null }

  it('writes a changed line onto its own row and deletes only the one taken out', async () => {
    const client = useClient({ existing: [{ ...EXISTING, id: 'a', product_id: PRODUCT_ID }, { ...EXISTING, id: 'b', product_id: PRODUCT_ID }] })
    const res = await PATCH(patchReq(withItem({ temp_id: 'b', quantity: '5' })), params)
    expect(res.status).toBe(200)
    expect((await res.json()).savedItemIds).toEqual([{ product_id: PRODUCT_ID, variant_id: null, order_item_id: 'b' }])
    expect(sqlCalls(client, /INSERT INTO order_items/)).toHaveLength(0)
    const [upd] = sqlCalls(client, /UPDATE order_items SET/)
    expect([upd.params[0], upd.params[10], upd.params[25]]).toEqual(['b', 5, false]) // id, quantity, stamped anew
    expect(sqlCalls(client, /DELETE FROM order_items/).map((c: any) => c.params)).toEqual([[['a']]])
  })

  it('refuses to take out a line with a paid service, before any line is written', async () => {
    const client = useClient({
      existing: [{ ...EXISTING, id: 'a', product_id: PRODUCT_ID }, { ...EXISTING, id: 'b', product_id: null, product_name: 'Drill' }],
      inUse: [{ product_name: 'Drill', title: false, service: true, returned: false, changed: false }],
    })
    const res = await PATCH(patchReq(VALID_BODY), params)
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/^“Drill” can’t be taken off the invoice: the customer bought a service or warranty/)
    expect(sqlCalls(client, /(DELETE FROM|INSERT INTO|UPDATE) order_items/)).toHaveLength(0)
    expect(sendInvoiceFinalizedEmail).not.toHaveBeenCalled()
  })

  // --- A draft short of stock stays a draft ---

  it('returns movedToDraft with shortfall details when a draft is short of stock', async () => {
    vi.mocked(queryOne).mockResolvedValue(DRAFT as any)
    useClient({ stock: '1' })
    const res = await PATCH(patchReq(VALID_BODY), params)
    const json = await res.json()
    expect(res.status).toBe(200)
    expect(json.movedToDraft).toBe(true)
    expect(json.insufficientItems).toEqual(['Widget A — need 2 pcs, available 1 pcs, short 1 pcs'])
    expect(json.insufficientDetails[0]).toMatchObject({ required_base: 2, available_base: 1, short_base: 1 })
    expect(logStockMovement).not.toHaveBeenCalled()
  })

  it('a correction draft may use the pieces its invoice already holds', async () => {
    vi.mocked(queryOne).mockResolvedValue(DRAFT as any)
    useClient({ stock: '1', held: '1' })
    expect((await (await PATCH(patchReq(VALID_BODY), params)).json()).movedToDraft).toBeUndefined()
  })

  // --- Email notification ---

  it('sends invoice email when order has invoice_number and customerEmail', async () => {
    useClient()
    await PATCH(patchReq(VALID_BODY), params)
    expect(sendInvoiceFinalizedEmail).toHaveBeenCalledWith(
      'test@example.com',
      'Test Customer',
      'JS/24-25/APR/1',
      expect.any(Number),
      undefined,
      'https://invoice-acme.jeffistores.in/TOKEN',
      null,
      { paid: true }
    )
  })

  it('works the sales tax of an American store out again, in the email too', async () => {
    vi.mocked(getStoreRegion).mockResolvedValueOnce(TAXED_US)
    const query = taxReads(makeClient().query)
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn({ query }))
    await PATCH(patchReq(VALID_BODY), params)
    expect(taxedTotal(query, 'orders')).toEqual({ id: ORDER_ID, total: 107.25 })
    expect(vi.mocked(sendInvoiceFinalizedEmail).mock.calls.at(-1)![3]).toBe(107.25)
    // The transfer still awaited follows, after the tax is on the total.
    const at = (part: string) => query.mock.calls.findIndex((c: any[]) => String(c[0]).includes(part))
    expect(query.mock.calls[at('UPDATE payments p SET amount = o.total_amount')]?.[1]).toEqual([ORDER_ID])
    expect(at('UPDATE payments p SET amount')).toBeGreaterThan(at('SET tax_amount = $2, taxable_amount = $3, total_amount = $4'))
  })

  it('does not send email when customerEmail is absent', async () => {
    useClient()
    await PATCH(patchReq({ ...VALID_BODY, customerEmail: null }), params)
    expect(sendInvoiceFinalizedEmail).not.toHaveBeenCalled()
  })

  // --- Variant / sub-variant stock paths ---

  it('a draft checks variant stock when item has variant_id', async () => {
    vi.mocked(queryOne).mockResolvedValue(DRAFT as any)
    const client = useClient()
    const res = await PATCH(patchReq(withItem({ variant_id: VARIANT_ID })), params)
    expect(res.status).toBe(200)
    expect(sqlCalls(client, /SELECT inventory_quantity FROM product_variants/).length).toBeGreaterThan(0)
  })

  it('a draft checks sub_variant stock when item has sub_variant_id', async () => {
    vi.mocked(queryOne).mockResolvedValue(DRAFT as any)
    const client = useClient()
    const res = await PATCH(patchReq(withItem({ variant_id: VARIANT_ID, sub_variant_id: SUB_VARIANT_ID })), params)
    expect(res.status).toBe(200)
    expect(sqlCalls(client, /SELECT inventory_quantity FROM product_sub_variants/).length).toBeGreaterThan(0)
  })

  // --- IGST path ---

  it('uses IGST when buyer has GSTIN and is inter-state', async () => {
    const client = useClient()
    const res = await PATCH(patchReq({ ...VALID_BODY, buyerGstin: '27AABCU9603R1ZM', state: 'Maharashtra' }), params)
    expect(res.status).toBe(200)
    const upd = sqlCalls(client, /UPDATE orders SET/)[0]
    expect(upd.params[4]).toBe(true) // is_igst
    expect(upd.params[10]).toBeGreaterThan(0) // igst_amount
    expect(upd.params[8]).toBe(0) // cgst_amount
  })

  it('uses IGST for a buyer in another state without a GSTIN', async () => {
    const client = useClient()
    const res = await PATCH(patchReq({ ...VALID_BODY, state: 'Maharashtra' }), params)
    expect(res.status).toBe(200)
    const upd = sqlCalls(client, /UPDATE orders SET/)[0]
    expect(upd.params[4]).toBe(true) // is_igst
    expect(upd.params[10]).toBeGreaterThan(0) // igst_amount
    expect(upd.params[8]).toBe(0) // cgst_amount
  })

  // --- A buyer apart from the consignee ---

  const BILL_TO = {
    name: 'Bengaluru Traders', phone: '9000000002', email: 'accounts@traders.test', addressLine1: '1 MG Road', city: 'Bengaluru',
    state: 'Karnataka', postalCode: '560001',
  }
  const BILLING_WRITES = /UPDATE orders o SET billing_address|WITH made AS/

  it("keeps a separate buyer as the customer with its own address, taxes in a registered buyer's state and mails the buyer", async () => {
    const client = useClient()
    const res = await PATCH(patchReq({ ...VALID_BODY, buyerGstin: '29AAAPS1234S1ZH', billTo: BILL_TO }), params)
    expect(res.status).toBe(200)
    const upd = sqlCalls(client, /UPDATE orders SET/)[0]
    expect(upd.params.slice(0, 5)).toEqual(['Bengaluru Traders', '9000000002', 'accounts@traders.test', '29AAAPS1234S1ZH', true])
    expect(sqlCalls(client, /SET billing_address_snapshot = n\.j/)[0].params).toEqual([
      'Bengaluru Traders', '9000000002', '1 MG Road', null, 'Bengaluru', 'Karnataka', '560001', ORDER_ID, null, null,
    ])
    const ship = sqlCalls(client, /SET shipping_address_snapshot = n\.j/)[0].params
    expect([ship[0], ship[3], ship[7]]).toEqual(['Test Customer', 'Chennai', '9876543210'])
    expect(vi.mocked(sendInvoiceFinalizedEmail).mock.calls.at(-1)!.slice(0, 2)).toEqual(['accounts@traders.test', 'Bengaluru Traders'])
  })

  it('taxes a separate buyer without a GSTIN where the goods go, drops a buyer no longer typed, and leaves one not sent', async () => {
    const client = useClient()
    await PATCH(patchReq({ ...VALID_BODY, billTo: { ...BILL_TO, email: '' } }), params)
    expect(sqlCalls(client, /UPDATE orders SET/)[0].params.slice(0, 5)).toEqual(['Bengaluru Traders', '9000000002', 'test@example.com', null, false])
    const none = useClient()
    await PATCH(patchReq({ ...VALID_BODY, billTo: null }), params)
    expect(sqlCalls(none, /SET billing_address_id = o\.shipping_address_id/)).toHaveLength(1)
    const old = useClient()
    await PATCH(patchReq(VALID_BODY), params)
    expect(sqlCalls(old, BILLING_WRITES)).toHaveLength(0)
  })

  // --- Error handling ---

  it('returns 500 on unexpected error', async () => {
    vi.mocked(withTransaction).mockRejectedValue(new Error('DB connection lost'))
    const res = await PATCH(patchReq(VALID_BODY), params)
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('DB connection lost')
  })

  // --- Custom line ---

  it('skips stock check and deduction for a custom line without product_id', async () => {
    const client = useClient()
    const res = await PATCH(patchReq(withItem({ product_id: null, product_sku: null, unit: 'job' })), params)
    expect(res.status).toBe(200)
    expect(sqlCalls(client, /FROM product_units/)).toHaveLength(0)
    expect(sqlCalls(client, /SELECT inventory_quantity/)).toHaveLength(0)
    expect(logStockMovement).not.toHaveBeenCalled()
    const ins = sqlCalls(client, /INSERT INTO order_items/)[0]
    expect(ins.params[1]).toBeNull() // product_id
    expect(ins.params[11]).toBe('JOB') // buy_unit carries the custom unit
  })

  // --- Insufficient stock on variant / sub-variant ---

  it('reports insufficient variant stock (moveToDraft) with variant_name label', async () => {
    vi.mocked(queryOne).mockResolvedValue(DRAFT as any)
    useClient({ stock: '1' })
    const res = await PATCH(patchReq(withItem({ variant_id: VARIANT_ID, variant_name: 'Blue' })), params)
    const json = await res.json()
    expect(json.movedToDraft).toBe(true)
    expect(json.insufficientItems[0]).toMatch(/Blue/)
  })

  it('names an option the saved name holds once in the shortfall', async () => {
    vi.mocked(queryOne).mockResolvedValue(DRAFT as any)
    useClient({ stock: '1' })
    const res = await PATCH(patchReq(withItem({ product_name: 'Kaffeebohnen Hausmischung — 250 g', variant_id: VARIANT_ID, variant_name: '250 g' })), params)
    expect((await res.json()).insufficientItems[0]).toMatch(/^Kaffeebohnen Hausmischung — 250 g — need /)
  })

  it('reports insufficient sub_variant stock (moveToDraft)', async () => {
    vi.mocked(queryOne).mockResolvedValue(DRAFT as any)
    useClient({ stock: '0' })
    const res = await PATCH(
      patchReq(withItem({ variant_id: VARIANT_ID, sub_variant_id: SUB_VARIANT_ID, variant_name: 'Small' })),
      params
    )
    const json = await res.json()
    expect(json.movedToDraft).toBe(true)
    expect(json.insufficientItems[0]).toMatch(/Small/)
  })

  // --- Unit conversion via resolveLineUnit ---

  it('a draft counts a pack in pieces (2 × BOX of 5 → 10 pcs)', async () => {
    vi.mocked(queryOne).mockResolvedValue(DRAFT as any)
    const box = { unit: 'BOX', factor: '5', dimension: 'count', qty_step: '1', min_qty: '1', max_qty: null }
    useClient({ unit: box, stock: '10' })
    expect((await (await PATCH(patchReq(withItem({ buy_unit: 'BOX' })), params)).json()).movedToDraft).toBeUndefined()
    useClient({ unit: box, stock: '9' })
    expect((await (await PATCH(patchReq(withItem({ buy_unit: 'BOX' })), params)).json()).movedToDraft).toBe(true)
  })

  it('reports a shortfall in both the selling unit and pieces', async () => {
    vi.mocked(queryOne).mockResolvedValue(DRAFT as any)
    useClient({
      stock: '15',
      unit: { unit: 'SET', factor: '10', dimension: 'count', qty_step: '1', min_qty: '1', max_qty: null },
    })
    const res = await PATCH(patchReq(withItem({ buy_unit: 'SET' })), params)
    const json = await res.json()
    expect(json.movedToDraft).toBe(true)
    expect(json.insufficientItems[0]).toBe('Widget A — need 2 SET (20 pcs), available 15 pcs, short 5 pcs (0.5 SET)')
  })

  // --- Draft invoices never deduct here (finalize does it in full) ---

  it('never deducts stock when the invoice is still a draft', async () => {
    vi.mocked(queryOne).mockResolvedValue({ ...OFFLINE_ORDER, status: 'draft', invoice_number: null } as any)
    const client = useClient()
    const res = await PATCH(patchReq(VALID_BODY), params)
    expect(res.status).toBe(200)
    expect(sqlCalls(client, /SELECT product_id, variant_id, sub_variant_id, quantity/)).toHaveLength(0)
    expect(sqlCalls(client, /SET inventory_quantity = inventory_quantity -/)).toHaveLength(0)
    expect(logStockMovement).not.toHaveBeenCalled()
  })

  it('does not touch inventory when the inventory flag is off', async () => {
    vi.mocked(getFeatureFlags).mockResolvedValue({ gstEnabled: true, inventoryValidationEnabled: false } as any)
    const client = useClient({ stock: '0' })
    const res = await PATCH(patchReq(VALID_BODY), params)
    const json = await res.json()
    expect(json.success).toBe(true)
    expect(json.movedToDraft).toBeUndefined()
    expect(sqlCalls(client, /inventory_quantity/)).toHaveLength(0)
    expect(logStockMovement).not.toHaveBeenCalled()
  })

  // --- no addressLine1 => skip address update; no email when invoice_number absent ---

  it('skips address update and email when addressLine1 and invoice_number absent', async () => {
    vi.mocked(queryOne).mockResolvedValue({ ...OFFLINE_ORDER, invoice_number: null } as any)
    const client = useClient()
    const res = await PATCH(patchReq({ ...VALID_BODY, addressLine1: null }), params)
    expect(res.status).toBe(200)
    expect(sqlCalls(client, /UPDATE addresses/)).toHaveLength(0)
    expect(sendInvoiceFinalizedEmail).not.toHaveBeenCalled()
  })

  // --- credit payment mode => payment_status unpaid; invoiceDate default ---

  it('handles credit payment mode and defaults invoiceDate when absent', async () => {
    const client = useClient()
    const res = await PATCH(patchReq({ ...VALID_BODY, paymentMode: 'credit', invoiceDate: null }), params)
    expect(res.status).toBe(200)
    const upd = sqlCalls(client, /UPDATE orders SET/)[0]
    expect(upd.params[12]).toBe('unpaid')
    expect(upd.params[13]).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  // --- discount + sell_unit_factor ---

  it('applies discount and sell_unit_factor when computing line items', async () => {
    const client = useClient()
    const res = await PATCH(patchReq(withItem({ discount_pct: '10', sell_unit_factor: 3 })), params)
    expect(res.status).toBe(200)
    const ins = sqlCalls(client, /INSERT INTO order_items/)[0]
    expect(ins.params[13]).toBe(3) // sold_unit_factor
    expect(ins.params[14]).toBe(6) // base_quantity
    expect(ins.params[17]).toBe(10) // discount_pct
    expect(ins.params[18]).toBeGreaterThan(0) // discount_amount
    // 6 pcs × ₹100 incl. GST less 10% = ₹540
    expect(ins.params[19]).toBe(540)
  })

  // --- the invoice day, kept on that day in the store's zone (invoice_date is a timestamp) ---

  describe('the invoice day in the store zone', () => {
    const abroad = (country: string, timeZone: string) => ({ country, isIndia: false, ...defaultsForCountry(country), timeZone })
    const savedDay = async (body: Record<string, unknown>) => {
      const client = useClient()
      expect((await PATCH(patchReq(body), params)).status).toBe(200)
      return sqlCalls(client, /UPDATE orders SET/)[0].params[13]
    }

    it('saves the typed day at noon in New York and in Berlin, and as the bare day in India', async () => {
      vi.mocked(getStoreRegion).mockResolvedValue(abroad('US', 'America/New_York'))
      expect((await savedDay({ ...VALID_BODY, invoiceDate: '2026-12-24' })).toISOString()).toBe('2026-12-24T17:00:00.000Z')
      vi.mocked(getStoreRegion).mockResolvedValue(abroad('DE', 'Europe/Berlin'))
      expect((await savedDay({ ...VALID_BODY, invoiceDate: '2026-12-24' })).toISOString()).toBe('2026-12-24T11:00:00.000Z')
      vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
      expect(await savedDay({ ...VALID_BODY, invoiceDate: '2026-12-24' })).toBe('2026-12-24')
    })

    it("defaults to today in the store's zone: at 03:00 UTC still the 23rd in New York, the 24th in India", async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-12-24T03:00:00Z'))
      try {
        vi.mocked(getStoreRegion).mockResolvedValue(abroad('US', 'America/New_York'))
        expect((await savedDay({ ...VALID_BODY, invoiceDate: null })).toISOString()).toBe('2026-12-23T17:00:00.000Z')
        vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
        expect(await savedDay({ ...VALID_BODY, invoiceDate: null })).toBe('2026-12-24')
      } finally {
        vi.useRealTimers()
      }
    })
  })
})
