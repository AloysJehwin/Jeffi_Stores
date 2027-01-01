import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@/lib/auth/jwt', () => ({
  authenticateAdmin: vi.fn(),
}))

vi.mock('@/lib/auth/scopes', () => ({
  hasScope: vi.fn(),
}))

vi.mock('@/lib/shared/db', () => ({
  withTransaction: vi.fn(),
  queryMany: vi.fn(), // unit factor lookup; undefined → no units
}))

// A store without its own invoice format; the real one is in the numbering database test.
vi.mock('../../src/lib/numbering', async importOriginal => ({
  ...(await importOriginal<typeof import('../../src/lib/numbering')>()),
  storeInvoiceNumber: async (_db: unknown, _prefix: string, _fy: string, _seq: number, legacy: () => string) => legacy(),
}))

vi.mock('@/lib/catalog/digital-guard', () => ({
  findDigitalProductIds: vi.fn(async () => []),
}))

vi.mock('@/lib/catalog/gst', () => ({
  calculateGST: vi.fn(),
  getFinancialYear: vi.fn(),
  generateInvoiceNumber: vi.fn(),
  getNextInvoiceSequence: vi.fn(),
  round2: (n: number) => Math.round(n * 100) / 100,
}))

vi.mock('@/lib/catalog/pricing', () => ({
  lineItemFromMrpIncl: vi.fn(),
  lineItemExGst: vi.fn(),
}))

vi.mock('@/lib/orders/inventory', () => ({
  logStockMovement: vi.fn(),
  recomputeStockStatusForProduct: vi.fn(),
}))

vi.mock('@/lib/catalog/shelf', () => ({
  decrementNonPerishableShelfStock: vi.fn().mockResolvedValue(undefined),
  syncPerishableStock: vi.fn().mockResolvedValue(undefined),
}))

// The route now reads GST state via getFeatureFlags() instead of ENABLE_GST
// directly. Mirror that env-driven state so per-test ENABLE_GST still applies.
vi.mock('@/lib/catalog/site-controls', () => ({
  getFeatureFlags: vi.fn(async () => ({ gstEnabled: process.env.ENABLE_GST === 'true' })),
  // Reset to undefined: the region read falls back to India.
  getSiteControls: vi.fn(),
}))

vi.mock('@/lib/shared/validate', () => {
  return {
    parseBody: vi.fn((schema: any, data: any) => {
      const result = schema.safeParse(data)
      if (result.success) return { ok: true, data: result.data }
      return {
        ok: false,
        response: NextResponse.json({ error: result.error.issues[0]?.message ?? 'Validation error' }, { status: 400 }),
      }
    }),
  }
})

// ---------------------------------------------------------------------------
// Import handler AFTER mocks
// ---------------------------------------------------------------------------

import { POST } from '@/app/api/(admin)/admin/invoices/cash-sale/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryMany, withTransaction } from '@/lib/shared/db'
import { calculateGST, getFinancialYear, generateInvoiceNumber, getNextInvoiceSequence } from '@/lib/catalog/gst'
import { lineItemFromMrpIncl, lineItemExGst } from '@/lib/catalog/pricing'
import { logStockMovement } from '@/lib/orders/inventory'
import { getFeatureFlags, getSiteControls } from '@/lib/catalog/site-controls'
import { INDIA_REGION, defaultsForCountry, type StoreRegion } from '@jeffi/i18n'
import { TAXED_US, taxReads, taxedTotal } from './_taxed'
import { parseBody } from '@/lib/shared/validate'
import { findDigitalProductIds } from '@/lib/catalog/digital-guard'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ADMIN = { adminId: 'admin-1', username: 'testadmin', id: 'admin-1', role: 'super_admin', scopes: ['invoices'] }

function postReq(body: unknown) {
  return new NextRequest(
    new Request('http://localhost/api/admin/invoices/cash-sale', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  )
}

const VALID_BODY = {
  paymentMode: 'cash',
  notes: 'Walk-in',
  items: [
    {
      product_name: 'Widget',
      product_sku: 'WGT',
      unit_price: 100,
      quantity: 2,
      gst_rate: 18,
    },
  ],
}

function makeDefaultClient() {
  return {
    query: vi
      .fn()
      // site_settings for invoice_prefix
      .mockResolvedValueOnce({ rows: [{ value: 'JS' }] })
      // INSERT cash_sales RETURNING id, sale_number
      // (getNextInvoiceSequence is mocked at lib level — no client.query call)
      .mockResolvedValueOnce({ rows: [{ id: 'sale-uuid-1', sale_number: 'CS-123-ABC' }] })
      // INSERT invoices
      .mockResolvedValueOnce({ rows: [] })
      // INSERT cash_sale_items (one item)
      .mockResolvedValueOnce({ rows: [] }),
    release: vi.fn(),
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('POST /api/admin/invoices/cash-sale', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(hasScope).mockReturnValue(true)
    process.env.ENABLE_GST = 'true'
    // Re-setup lib mocks cleared by resetAllMocks
    vi.mocked(calculateGST).mockReturnValue({ taxableAmount: 84.75, cgst: 7.63, sgst: 7.63, igst: 0 } as any)
    vi.mocked(getFinancialYear).mockReturnValue('24-25')
    vi.mocked(generateInvoiceNumber).mockReturnValue('JS/24-25/APR/1')
    vi.mocked(getNextInvoiceSequence).mockResolvedValue(1 as any)
    vi.mocked(lineItemFromMrpIncl).mockReturnValue(100)
    vi.mocked(lineItemExGst).mockReturnValue(84.75)
    vi.mocked(getFeatureFlags).mockImplementation(
      async () => ({ gstEnabled: process.env.ENABLE_GST === 'true' }) as any
    )
    vi.mocked(logStockMovement).mockResolvedValue(undefined)
    vi.mocked(findDigitalProductIds).mockResolvedValue([])
    // Re-setup parseBody — resetAllMocks wipes the factory implementation
    vi.mocked(parseBody).mockImplementation((schema: any, data: any) => {
      const result = schema.safeParse(data)
      if (result.success) return { ok: true, data: result.data }
      return {
        ok: false,
        response: NextResponse.json({ error: result.error.issues[0]?.message ?? 'Validation error' }, { status: 400 }),
      }
    })
  })

  // --- Auth ---

  it('returns 401 when not authenticated', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null as any)
    const res = await POST(postReq(VALID_BODY))
    expect(res.status).toBe(401)
  })

  it('returns 403 when invoices scope is missing', async () => {
    vi.mocked(hasScope).mockReturnValue(false)
    const res = await POST(postReq(VALID_BODY))
    expect(res.status).toBe(403)
  })

  // --- Validation ---

  it('returns 400 when items array is missing', async () => {
    const res = await POST(postReq({ paymentMode: 'cash' }))
    expect(res.status).toBe(400)
  })

  it('returns 400 when an item is a digital product', async () => {
    vi.mocked(findDigitalProductIds).mockResolvedValue(['111e4567-e89b-12d3-a456-426614174001'])
    const res = await POST(
      postReq({
        paymentMode: 'cash',
        items: [
          {
            product_id: '111e4567-e89b-12d3-a456-426614174001',
            product_name: 'Ebook',
            unit_price: 100,
            quantity: 1,
            gst_rate: 18,
          },
        ],
      })
    )
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('Digital products cannot be sold through this channel')
    expect(vi.mocked(withTransaction)).not.toHaveBeenCalled()
  })

  it('returns 400 when items array is empty', async () => {
    const res = await POST(postReq({ ...VALID_BODY, items: [] }))
    expect(res.status).toBe(400)
  })

  it('returns 400 when item unit_price is negative', async () => {
    const res = await POST(
      postReq({
        ...VALID_BODY,
        items: [{ ...VALID_BODY.items[0], unit_price: -1 }],
      })
    )
    expect(res.status).toBe(400)
  })

  it('returns 400 when item quantity is zero', async () => {
    const res = await POST(
      postReq({
        ...VALID_BODY,
        items: [{ ...VALID_BODY.items[0], quantity: 0 }],
      })
    )
    expect(res.status).toBe(400)
  })

  it('returns 400 for invalid payment mode', async () => {
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(makeDefaultClient()))
    const res = await POST(postReq({ ...VALID_BODY, paymentMode: 'credit' }))
    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.error).toMatch(/payment mode/i)
  })

  // --- Happy path with GST enabled ---

  it('creates cash sale and returns saleId and invoiceNumber', async () => {
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => {
      const client = makeDefaultClient()
      return fn(client)
    })

    const res = await POST(postReq(VALID_BODY))
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.success).toBe(true)
    expect(json.saleId).toBeDefined()
    expect(json.invoiceUrl).toContain('/api/admin/cash-sale/')
  })

  // --- GST disabled ---

  it('still numbers the cash sale when GST is disabled', async () => {
    process.env.ENABLE_GST = 'false'

    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(makeDefaultClient()))

    const res = await POST(postReq(VALID_BODY))
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.invoiceNumber).not.toBeNull()
  })

  // --- Store abroad ---

  it("a German store's sale carries no tax and keeps the typed price; India with GST off still takes GST out", async () => {
    const { maskIndiaOnlyFlags } = await vi.importActual<typeof import('@/lib/catalog/site-controls')>('@/lib/catalog/site-controls')
    const DE: StoreRegion = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    vi.mocked(lineItemExGst).mockImplementation((qty: number, unit: number) => qty * unit)
    const sell = async (region: StoreRegion, gstSwitch: boolean) => {
      // The India-only mask is what turns GST off abroad, whatever the switch says.
      vi.mocked(getFeatureFlags).mockResolvedValue(maskIndiaOnlyFlags({ gstEnabled: gstSwitch } as any, region))
      vi.mocked(getSiteControls).mockResolvedValue({ region } as any)
      const client = makeDefaultClient()
      vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))
      const res = await POST(
        postReq({ ...VALID_BODY, items: [{ product_id: null, product_name: 'Installation', unit: 'JOB', unit_price: 118, quantity: 1, gst_rate: 18 }] })
      )
      expect(res.status).toBe(200)
      const sale = client.query.mock.calls.find((c: any[]) => String(c[0]).includes('INSERT INTO cash_sales'))!
      expect(sale[0]).toContain('public.store_currency()')
      // subtotal, tax, total, taxable, CGST, SGST, IGST
      return sale[1].slice(5, 12)
    }

    expect(await sell(DE, true)).toEqual([118, 0, 118, 0, 0, 0, 0])
    expect(calculateGST).not.toHaveBeenCalled()
    expect(await sell(INDIA_REGION, false)).toEqual([100, 0, 100, 0, 0, 0, 0])
  })

  it('adds the sales tax of an American store to the sale and the answer', async () => {
    vi.mocked(lineItemExGst).mockImplementation((qty: number, unit: number) => qty * unit)
    vi.mocked(getFeatureFlags).mockResolvedValue({ gstEnabled: false } as any)
    vi.mocked(getSiteControls).mockResolvedValue({ region: TAXED_US } as any)
    const query = taxReads(makeDefaultClient().query as any)
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn({ query }))
    const res = await POST(postReq({ ...VALID_BODY, items: [{ product_id: null, product_name: 'Bench', unit: 'PCS', unit_price: 100, quantity: 1 }] }))
    expect((await res.json()).totalAmount).toBe(107.25)
    expect(taxedTotal(query, 'cash_sales')).toEqual({ id: 'sale-uuid-1', total: 107.25 })
  })

  it('answers each line after its discount and the tax it saved, for the receipt screen', async () => {
    vi.mocked(lineItemFromMrpIncl).mockImplementation((qty: number, unit: number, disc: number) => qty * unit * (1 - disc / 100))
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(makeDefaultClient()))
    const india = await (await POST(postReq({ ...VALID_BODY, items: [{ ...VALID_BODY.items[0], discount_pct: 10 }] }))).json()
    expect(india).toMatchObject({ totalAmount: 180, lineTotals: [180], taxAmount: 15.26, taxLines: null, pricesIncludeTax: null })

    vi.mocked(lineItemExGst).mockImplementation((qty: number, unit: number) => qty * unit)
    vi.mocked(getFeatureFlags).mockResolvedValue({ gstEnabled: false } as any)
    vi.mocked(getSiteControls).mockResolvedValue({ region: TAXED_US } as any)
    const query = taxReads(makeDefaultClient().query as any)
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn({ query }))
    const us = await (await POST(postReq({ ...VALID_BODY, items: [{ product_id: null, product_name: 'Bench', unit: 'PCS', unit_price: 100, quantity: 1 }] }))).json()
    expect(us).toMatchObject({ totalAmount: 107.25, lineTotals: [100], taxAmount: 7.25, pricesIncludeTax: false })
    expect(us.taxLines).toEqual([expect.objectContaining({ name: 'Sales tax', rate: 7.25, amount: 7.25 })])
  })

  // --- Stock deduction paths ---

  it('deducts stock at product level when no variant', async () => {
    const bodyWithProduct = {
      ...VALID_BODY,
      items: [{ ...VALID_BODY.items[0], product_id: '111e4567-e89b-12d3-a456-426614174001' }],
    }

    vi.mocked(withTransaction).mockImplementation(async (fn: any) => {
      const client = {
        query: vi
          .fn()
          .mockResolvedValueOnce({ rows: [{ value: 'JS' }] }) // site_settings (GST enabled)
          .mockResolvedValueOnce({ rows: [{ id: 'sale-1', sale_number: 'CS-1' }] }) // INSERT cash_sales
          .mockResolvedValueOnce({ rows: [] }) // INSERT invoices
          .mockResolvedValueOnce({ rows: [] }) // INSERT cash_sale_items
          // unit factor lookup (buy_unit is null → returns empty)
          .mockResolvedValueOnce({ rows: [] })
          // perishable/serialized check
          .mockResolvedValueOnce({ rows: [{ perishable: false, serialized: false }] })
          // stock path
          .mockResolvedValueOnce({ rows: [{ inventory_quantity: 50 }] }) // SELECT FOR UPDATE
          .mockResolvedValueOnce({ rows: [] }) // UPDATE products
          // second perishable check (shelf sync loop)
          .mockResolvedValueOnce({ rows: [{ perishable: false, serialized: false }] }),
        release: vi.fn(),
      }
      return fn(client)
    })

    const res = await POST(postReq(bodyWithProduct))
    expect(res.status).toBe(200)
  })

  it('deducts stock at variant level when variant_id provided', async () => {
    const bodyWithVariant = {
      ...VALID_BODY,
      items: [
        {
          ...VALID_BODY.items[0],
          product_id: '111e4567-e89b-12d3-a456-426614174001',
          variant_id: '222e4567-e89b-12d3-a456-426614174002',
        },
      ],
    }

    vi.mocked(withTransaction).mockImplementation(async (fn: any) => {
      const client = {
        query: vi
          .fn()
          .mockResolvedValueOnce({ rows: [{ value: 'JS' }] }) // site_settings (GST enabled)
          .mockResolvedValueOnce({ rows: [{ id: 'sale-1', sale_number: 'CS-1' }] }) // INSERT cash_sales
          .mockResolvedValueOnce({ rows: [] }) // INSERT invoices
          .mockResolvedValueOnce({ rows: [] }) // INSERT cash_sale_items
          // unit factor lookup
          .mockResolvedValueOnce({ rows: [] })
          // perishable/serialized check
          .mockResolvedValueOnce({ rows: [{ perishable: false, serialized: false }] })
          // stock path
          .mockResolvedValueOnce({ rows: [{ inventory_quantity: 50 }] }) // SELECT FOR UPDATE
          .mockResolvedValueOnce({ rows: [] }) // UPDATE product_variants
          // second perishable check (shelf sync loop)
          .mockResolvedValueOnce({ rows: [{ perishable: false, serialized: false }] }),
        release: vi.fn(),
      }
      return fn(client)
    })

    const res = await POST(postReq(bodyWithVariant))
    expect(res.status).toBe(200)
  })

  it('deducts stock at sub_variant level when sub_variant_id provided', async () => {
    const bodyWithSV = {
      ...VALID_BODY,
      items: [
        {
          ...VALID_BODY.items[0],
          product_id: '111e4567-e89b-12d3-a456-426614174001',
          variant_id: '222e4567-e89b-12d3-a456-426614174002',
          sub_variant_id: '333e4567-e89b-12d3-a456-426614174003',
        },
      ],
    }

    vi.mocked(withTransaction).mockImplementation(async (fn: any) => {
      const client = {
        query: vi
          .fn()
          .mockResolvedValueOnce({ rows: [{ value: 'JS' }] }) // site_settings (GST enabled)
          .mockResolvedValueOnce({ rows: [{ id: 'sale-1', sale_number: 'CS-1' }] }) // INSERT cash_sales
          .mockResolvedValueOnce({ rows: [] }) // INSERT invoices
          .mockResolvedValueOnce({ rows: [] }) // INSERT cash_sale_items
          // unit factor lookup
          .mockResolvedValueOnce({ rows: [] })
          // perishable/serialized check
          .mockResolvedValueOnce({ rows: [{ perishable: false, serialized: false }] })
          // stock path
          .mockResolvedValueOnce({ rows: [{ inventory_quantity: 50 }] }) // SELECT FOR UPDATE
          .mockResolvedValueOnce({ rows: [] }) // UPDATE product_sub_variants
          // second perishable check (shelf sync loop)
          .mockResolvedValueOnce({ rows: [{ perishable: false, serialized: false }] }),
        release: vi.fn(),
      }
      return fn(client)
    })

    const res = await POST(postReq(bodyWithSV))
    expect(res.status).toBe(200)
  })

  it('returns 409 with the shortfall when stock is insufficient (inventory flag on)', async () => {
    vi.mocked(getFeatureFlags).mockResolvedValue({ gstEnabled: true, inventoryValidationEnabled: true } as any)
    const bodyWithProduct = {
      ...VALID_BODY,
      items: [{ ...VALID_BODY.items[0], product_id: '111e4567-e89b-12d3-a456-426614174001', quantity: 99 }],
    }

    vi.mocked(withTransaction).mockImplementation(async (fn: any) => {
      const client = {
        query: vi
          .fn()
          .mockResolvedValueOnce({ rows: [{ value: 'JS' }] }) // site_settings (GST enabled)
          .mockResolvedValueOnce({ rows: [{ id: 'sale-1', sale_number: 'CS-1' }] }) // INSERT cash_sales
          .mockResolvedValueOnce({ rows: [] }) // INSERT invoices
          .mockResolvedValueOnce({ rows: [] }) // INSERT cash_sale_items
          // unit factor lookup
          .mockResolvedValueOnce({ rows: [] })
          // perishable/serialized check
          .mockResolvedValueOnce({ rows: [{ perishable: false, serialized: false }] })
          // stock check returns only 1
          .mockResolvedValueOnce({ rows: [{ inventory_quantity: 1 }] }),
        release: vi.fn(),
      }
      return fn(client)
    })

    const res = await POST(postReq(bodyWithProduct))
    expect(res.status).toBe(409)
    const json = await res.json()
    expect(json.error).toMatch(/Insufficient stock/)
  })

  it('records the sale without touching stock when the inventory flag is off', async () => {
    vi.mocked(getFeatureFlags).mockResolvedValue({ gstEnabled: true, inventoryValidationEnabled: false } as any)
    const client = {
      query: vi
        .fn()
        .mockResolvedValueOnce({ rows: [{ value: 'JS' }] })
        .mockResolvedValueOnce({ rows: [{ id: 'sale-1', sale_number: 'CS-1' }] })
        .mockResolvedValue({ rows: [] }),
      release: vi.fn(),
    }
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))
    const res = await POST(
      postReq({
        ...VALID_BODY,
        items: [{ ...VALID_BODY.items[0], product_id: '111e4567-e89b-12d3-a456-426614174001', quantity: 99 }],
      })
    )
    expect(res.status).toBe(200)
    const sqls: string[] = client.query.mock.calls.map((c: any[]) => String(c[0]))
    expect(sqls.some(q => /inventory_quantity|product_units/.test(q))).toBe(false)
    expect(logStockMovement).not.toHaveBeenCalled()
  })

  it('accepts a custom line (no product_id) and stores its unit', async () => {
    vi.mocked(getFeatureFlags).mockResolvedValue({ gstEnabled: true, inventoryValidationEnabled: true } as any)
    const client = {
      query: vi
        .fn()
        .mockResolvedValueOnce({ rows: [{ value: 'JS' }] })
        .mockResolvedValueOnce({ rows: [{ id: 'sale-1', sale_number: 'CS-1' }] })
        .mockResolvedValue({ rows: [] }),
      release: vi.fn(),
    }
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))
    const res = await POST(
      postReq({
        ...VALID_BODY,
        items: [{ product_id: null, product_name: 'Fitting labour', unit: 'hr', unit_price: 300, quantity: 2 }],
      })
    )
    expect(res.status).toBe(200)
    const itemInsert = client.query.mock.calls.find((c: any[]) => String(c[0]).includes('INSERT INTO cash_sale_items'))
    expect(itemInsert?.[1][1]).toBeNull() // product_id
    expect(itemInsert?.[1][11]).toBe('HR') // buy_unit
    expect(logStockMovement).not.toHaveBeenCalled()
  })

  it('keeps with each line what its goods cost: their pieces at the cost price of the day', async () => {
    // The first line's unit is a box of 12.
    vi.mocked(queryMany).mockResolvedValue([{ idx: 0, factor: '12', dimension: 'count' }] as any)
    const client = makeDefaultClient()
    client.query.mockResolvedValue({ rows: [] })
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))
    const product = '111e4567-e89b-12d3-a456-426614174001'
    const items = [
      { ...VALID_BODY.items[0], product_id: product, buy_unit: 'box', quantity: 2 },
      { ...VALID_BODY.items[0], product_id: product, quantity: 3 },
    ]
    for (const gst of ['true', 'false']) {
      process.env.ENABLE_GST = gst
      client.query.mockClear()
      client.query.mockResolvedValueOnce({ rows: [{ value: 'JS' }] }).mockResolvedValueOnce({ rows: [{ id: 'sale-1', sale_number: 'CS-1' }] })
      expect((await POST(postReq({ ...VALID_BODY, items }))).status).toBe(200)
      const inserts = client.query.mock.calls.filter((c: any[]) => String(c[0]).includes('INSERT INTO cash_sale_items'))
      expect(inserts.map((c: any[]) => c[1][21])).toEqual([24, 3])
      expect(inserts[0][0]).toMatch(/igst_amount, cost_amount, id\s+\) VALUES .*THEN 0 ELSE NULLIF\(COALESCE\(pv\.cost_price, p\.cost_price, 0\), 0\) END\) \* \$22::numeric/s)
    }
  })

  it('sells the serial number picked for a line, and ties it to the saved row instead of the screen’s line id', async () => {
    vi.mocked(getFeatureFlags).mockResolvedValue({ gstEnabled: true, inventoryValidationEnabled: true } as any)
    const product = '111e4567-e89b-12d3-a456-426614174001'
    const query = vi.fn(async (sql: string, _params?: any[]) => {
      if (/invoice_prefix/.test(sql)) return { rows: [{ value: 'JS' }] }
      if (/INSERT INTO cash_sales/.test(sql)) return { rows: [{ id: 'sale-1', sale_number: 'CS-1' }] }
      if (/serialized/.test(sql)) return { rows: [{ perishable: false, serialized: true }] }
      if (/FROM product_serials/.test(sql)) return { rows: [{ id: 'serial-1', batch_id: null }] }
      return { rows: [] }
    })
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn({ query, release: vi.fn() }))
    const res = await POST(
      postReq({
        ...VALID_BODY,
        items: [{ ...VALID_BODY.items[0], quantity: 1, product_id: product, temp_id: 'k3x9q1abc' }],
        serial_assignments: [{ order_item_id: 'k3x9q1abc', serial_number: 'SN-7' }],
      })
    )
    expect(res.status).toBe(200)
    const params = (sql: RegExp) => query.mock.calls.find(c => sql.test(c[0]))?.[1]
    expect(params(/FROM product_serials/)).toEqual([product, 'SN-7'])
    const row = params(/INSERT INTO cash_sale_items/)?.at(-1)
    expect(row).toMatch(/^[0-9a-f-]{36}$/)
    expect(params(/UPDATE product_serials/)).toEqual(['sale-1', row, 'serial-1'])
  })

  // --- UPI payment mode ---

  it('accepts upi payment mode', async () => {
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(makeDefaultClient()))

    const res = await POST(postReq({ ...VALID_BODY, paymentMode: 'upi' }))
    expect(res.status).toBe(200)
  })

  it('a German store takes cash or card at the counter but not UPI; India refuses card', async () => {
    const DE: StoreRegion = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(makeDefaultClient()))
    vi.mocked(getFeatureFlags).mockResolvedValue({ gstEnabled: false } as any)
    vi.mocked(getSiteControls).mockResolvedValue({ region: DE } as any)
    expect((await POST(postReq({ ...VALID_BODY, paymentMode: 'card' }))).status).toBe(200)
    for (const paymentMode of ['upi', 'upi_qr']) {
      const res = await POST(postReq({ ...VALID_BODY, paymentMode }))
      expect(res.status).toBe(400)
      expect((await res.json()).error).toMatch(/payment mode/i)
    }
    vi.mocked(getSiteControls).mockResolvedValue({ region: INDIA_REGION } as any)
    const res = await POST(postReq({ ...VALID_BODY, paymentMode: 'card' }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/payment mode/i)
  })

  it('refuses a direct upi_qr sale: the QR comes first', async () => {
    const res = await POST(postReq({ ...VALID_BODY, paymentMode: 'upi_qr' }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/qr-intents/)
    expect(withTransaction).not.toHaveBeenCalled()
  })

  it('dry-runs a upi_qr sale for its QR: the total out, nothing kept', async () => {
    const client = makeDefaultClient()
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))
    const res = await POST(postReq({ ...VALID_BODY, paymentMode: 'upi_qr', dryRun: true }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ dryRun: true, totalAmount: 100 })
    expect(client.query.mock.calls.some((c: any[]) => String(c[0]).includes('INSERT INTO cash_sales'))).toBe(true)
  })

  const QR = { razorpayPaymentId: 'pay_1', razorpayQrId: 'qr_1', amountPaise: 10000, intentId: 'i1' }
  const finaliser = (body: Record<string, unknown>) => {
    const req = postReq({ ...VALID_BODY, paymentMode: 'upi_qr', ...body })
    req.claims = { service: 'platform', tenantId: 't', internal: true, adminId: 'admin-1', qrIntent: 'i1', exp: 0 } as any
    return req
  }

  it('records the Razorpay payment on a sale the QR finaliser makes', async () => {
    const client = makeDefaultClient()
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))
    const res = await POST(finaliser({ qrPayment: QR }))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ saleId: 'sale-uuid-1', saleNumber: expect.stringMatching(/^CS-/), totalAmount: 100 })
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining('SET razorpay_payment_id = $2'), ['sale-uuid-1', 'pay_1'])
  })

  it('refuses a QR payment from anyone but its finaliser, and one for another total', async () => {
    expect((await POST(postReq({ ...VALID_BODY, paymentMode: 'upi_qr', qrPayment: QR }))).status).toBe(403)
    expect((await POST(finaliser({ qrPayment: { ...QR, amountPaise: 1 } }))).status).toBe(409)
    expect(withTransaction).not.toHaveBeenCalled()
  })

  // --- null paymentMode defaults to cash ---

  it('defaults paymentMode to cash when null', async () => {
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(makeDefaultClient()))

    const res = await POST(postReq({ ...VALID_BODY, paymentMode: null }))
    expect(res.status).toBe(200)
  })

  // --- DB error ---

  it('returns 500 on transaction error', async () => {
    vi.mocked(withTransaction).mockRejectedValue(new Error('Connection refused'))
    const res = await POST(postReq(VALID_BODY))
    expect(res.status).toBe(500)
    const json = await res.json()
    expect(json.error).toBe('Connection refused')
  })
})
