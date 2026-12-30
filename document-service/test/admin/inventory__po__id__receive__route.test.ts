import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ── Mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
  queryMany: vi.fn(),
  getClient: vi.fn(),
}))
vi.mock('@/lib/orders/inventory', () => ({
  logStockMovement: vi.fn(),
  updateWeightedAvgCost: vi.fn(),
  recomputeStockStatusForProduct: vi.fn(),
}))
vi.mock('@/lib/catalog/shelf', () => ({
  adjustStock: vi.fn(),
  syncPerishableStock: vi.fn(),
  getOrCreateOpenShelf: vi.fn().mockResolvedValue('shelf-open-1'),
}))
vi.mock('@/lib/email', () => ({
  sendPOReceiveNotificationEmail: vi.fn(),
}))
vi.mock('@/lib/shared/validate', async () => {
  const { z } = await import('zod')
  return {
    parseBody: vi.fn(),
    zUuid: z.string().uuid(),
  }
})

// ── Imports ────────────────────────────────────────────────────────────────────

import { POST } from '@/app/api/(admin)/admin/inventory/po/[id]/receive/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, queryMany, getClient } from '@/lib/shared/db'
import { logStockMovement, updateWeightedAvgCost } from '@/lib/orders/inventory'
import { sendPOReceiveNotificationEmail } from '@/lib/email'
import { adjustStock, syncPerishableStock } from '@/lib/catalog/shelf'
import { parseBody } from '@/lib/shared/validate'

const mockAuth = vi.mocked(authenticateAdmin)
const mockHasScope = vi.mocked(hasScope)
const mockQueryOne = vi.mocked(queryOne)
const mockQueryMany = vi.mocked(queryMany)
const mockGetClient = vi.mocked(getClient)
const mockLogStock = vi.mocked(logStockMovement)
const mockUpdateWAC = vi.mocked(updateWeightedAvgCost)
const mockSendEmail = vi.mocked(sendPOReceiveNotificationEmail)
const mockParseBody = vi.mocked(parseBody)

// ── Helpers ────────────────────────────────────────────────────────────────────

const admin = {
  adminId: 'a1',
  username: 'admin',
  role: 'super_admin',
  scopes: ['inventory'],
}

const poId = 'po-uuid-1'
const params = { params: Promise.resolve({ id: poId }) }

function makePost(body: unknown) {
  return new NextRequest(`http://localhost/api/admin/inventory/po/${poId}/receive`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const validBody = {
  received_date: '2024-01-15',
  notes: 'First delivery',
  items: [
    {
      po_item_id: 'poi-1',
      product_id: 'prod-1',
      variant_id: null,
      sub_variant_id: null,
      quantity_received: 10,
      unit_cost: 50,
    },
  ],
}

const mockPO = {
  id: poId,
  po_number: 'PO-001',
  status: 'pending',
  supplier_id: 'sup-1',
  supplier_name: 'Acme Ltd',
  contact_name: 'John',
  supplier_email: 'supplier@example.com',
}

function buildMockClient(overrides: Record<string, any> = {}) {
  let callCount = 0
  const client = {
    query: vi.fn().mockImplementation((sql: string) => {
      callCount++
      // GRN insert
      if (sql.includes('INSERT INTO grns')) {
        return { rows: [{ id: 'grn-1' }] }
      }
      // grn_number count
      if (sql.includes('grn_number LIKE')) {
        return null // handled via queryOne mock
      }
      // inventory lock for product
      if (sql.includes('FROM products WHERE id')) {
        return { rows: [{ inventory_quantity: '100' }] }
      }
      // po items check
      if (sql.includes('FROM purchase_order_items WHERE po_id')) {
        return {
          rows: [{ quantity: '10', quantity_received: '10' }],
        }
      }
      return { rows: [] }
    }),
    release: vi.fn(),
  }
  return { ...client, ...overrides }
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('POST /api/admin/inventory/po/[id]/receive', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockLogStock.mockResolvedValue(undefined as any)
    mockUpdateWAC.mockResolvedValue(undefined as any)
    mockSendEmail.mockResolvedValue(undefined as any)
  })

  it('returns 401 when unauthenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await POST(makePost(validBody), params as any)
    expect(res.status).toBe(401)
    const data = await res.json()
    expect(data.error).toBe('Unauthorized')
  })

  it('returns 403 when scope missing', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(false)
    const res = await POST(makePost(validBody), params as any)
    expect(res.status).toBe(403)
    const data = await res.json()
    expect(data.error).toMatch(/permissions/i)
  })

  it('returns validation error when parseBody fails', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    const errorResponse = new Response(JSON.stringify({ error: 'items required' }), { status: 422 })
    mockParseBody.mockReturnValue({ ok: false, response: errorResponse } as any)
    const res = await POST(makePost({ items: [] }), params as any)
    expect(res.status).toBe(422)
  })

  it('returns 404 when PO not found', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { items: validBody.items } } as any)
    mockQueryOne.mockResolvedValue(null)
    const res = await POST(makePost(validBody), params as any)
    expect(res.status).toBe(404)
    const data = await res.json()
    expect(data.error).toMatch(/not found/i)
  })

  it.each([null, '', '  '])('refuses an emptied unit cost (%j) instead of booking the goods at 0', async unit_cost => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    const { parseBody } = await vi.importActual<typeof import('../../src/lib/validate')>('../../src/lib/validate')
    mockParseBody.mockImplementation(parseBody as any)
    const item = { ...validBody.items[0], po_item_id: crypto.randomUUID(), product_id: crypto.randomUUID(), unit_cost }
    const res = await POST(makePost({ ...validBody, items: [item] }), params as any)
    expect(res.status).toBe(400)
    expect((await res.json()).fields).toEqual({ 'items.0.unit_cost': 'Unit cost is required' })
  })

  it('returns 400 when PO is cancelled', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { items: validBody.items } } as any)
    mockQueryOne.mockResolvedValue({ ...mockPO, status: 'cancelled' } as any)
    const res = await POST(makePost(validBody), params as any)
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toMatch(/cancelled/i)
  })

  it('creates GRN successfully for product (no variant)', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { items: validBody.items } } as any)
    mockQueryOne
      .mockResolvedValueOnce(mockPO as any) // PO lookup
      .mockResolvedValueOnce({ cnt: 0 } as any) // GRN count

    const client = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('INSERT INTO grns')) return { rows: [{ id: 'grn-1' }] }
        if (sql.includes('FROM products WHERE id')) return { rows: [{ inventory_quantity: '100' }] }
        if (sql.includes('FROM purchase_order_items WHERE po_id')) {
          return { rows: [{ quantity: '10', quantity_received: '10' }] }
        }
        return { rows: [] }
      }),
      release: vi.fn(),
    }
    mockGetClient.mockResolvedValue(client as any)
    // second getClient call for expense
    mockQueryMany.mockResolvedValue([])

    const res = await POST(makePost(validBody), params as any)
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.success).toBe(true)
    expect(data.grn_id).toBe('grn-1')
    expect(data.grn_number).toMatch(/^GRN-/)
  })

  it('creates GRN with variant (no sub-variant)', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    const itemsWithVariant = [{ ...validBody.items[0], variant_id: 'var-1', product_id: 'prod-1', location_id: 'loc-1' }]
    mockParseBody.mockReturnValue({ ok: true, data: { items: itemsWithVariant } } as any)
    mockQueryOne.mockResolvedValueOnce(mockPO as any).mockResolvedValueOnce({ cnt: 2 } as any)

    const client = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('INSERT INTO grns')) return { rows: [{ id: 'grn-2' }] }
        if (sql.includes('FROM product_variants WHERE id')) return { rows: [{ inventory_quantity: '20' }] }
        if (sql.includes('FROM purchase_order_items WHERE po_id')) {
          return { rows: [{ quantity: '10', quantity_received: '10' }] }
        }
        return { rows: [] }
      }),
      release: vi.fn(),
    }
    mockGetClient.mockResolvedValue(client as any)
    mockQueryMany.mockResolvedValue([])

    const res = await POST(makePost({ ...validBody, items: itemsWithVariant }), params as any)
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.success).toBe(true)
    // The receipt raises the stock and the product's total; shelving it adds nothing to either.
    const calls: any[] = client.query.mock.calls
    expect(calls.filter(c => c[0].includes('UPDATE product_variants SET inventory_quantity')).map(c => c[1])).toEqual([
      [10, 'var-1'],
    ])
    const total = calls.findIndex(c => c[0].includes('UPDATE products p SET inventory_quantity = v.total'))
    expect(calls[total][1]).toEqual([['prod-1']])
    expect(total).toBeLessThan(calls.findIndex(c => c[0] === 'COMMIT'))
    expect(vi.mocked(adjustStock)).toHaveBeenCalledWith(
      'loc-1', 'prod-1', 'var-1', null, 10, 'GRN receive — PO PO-001', 'a1'
    )
  })

  it.each([
    ['onto a shelf, which puts it back on sale', 'loc-1', true],
    ['without a shelf', null, false],
  ])('creates GRN with sub-variant %s', async (_, location_id, onSale) => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    const itemsWithSub = [
      {
        ...validBody.items[0],
        variant_id: 'var-1',
        sub_variant_id: 'sv-1',
        location_id,
      },
    ]
    mockParseBody.mockReturnValue({ ok: true, data: { items: itemsWithSub } } as any)
    mockQueryOne.mockResolvedValueOnce(mockPO as any).mockResolvedValueOnce({ cnt: 0 } as any)

    const client = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('INSERT INTO grns')) return { rows: [{ id: 'grn-3' }] }
        if (sql.includes('FROM product_sub_variants WHERE id')) return { rows: [{ inventory_quantity: '5' }] }
        if (sql.includes('FROM purchase_order_items WHERE po_id')) {
          return { rows: [{ quantity: '5', quantity_received: '5' }] }
        }
        return { rows: [] }
      }),
      release: vi.fn(),
    }
    mockGetClient.mockResolvedValue(client as any)
    mockQueryMany.mockResolvedValue([])

    const res = await POST(makePost({ ...validBody, items: itemsWithSub }), params as any)
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.success).toBe(true)
    const paramsOf = (sql: string) => (client.query.mock.calls as any[]).find(c => c[0].includes(sql))[1]
    expect(paramsOf('UPDATE product_sub_variants')).toEqual([10, 'sv-1', onSale])
    expect(paramsOf('UPDATE product_variants pv SET inventory_quantity = s.total')).toEqual([['var-1']])
    expect(paramsOf('UPDATE products p SET inventory_quantity = v.total')).toEqual([['prod-1']])
  })

  it('sets status to partial when not all items received', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { items: validBody.items } } as any)
    mockQueryOne.mockResolvedValueOnce(mockPO as any).mockResolvedValueOnce({ cnt: 0 } as any)

    const client = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('INSERT INTO grns')) return { rows: [{ id: 'grn-4' }] }
        if (sql.includes('FROM products WHERE id')) return { rows: [{ inventory_quantity: '0' }] }
        if (sql.includes('FROM purchase_order_items WHERE po_id')) {
          // Only some received
          return { rows: [{ quantity: '20', quantity_received: '10' }] }
        }
        return { rows: [] }
      }),
      release: vi.fn(),
    }
    mockGetClient.mockResolvedValue(client as any)
    mockQueryMany.mockResolvedValue([])

    const res = await POST(makePost(validBody), params as any)
    expect(res.status).toBe(200)
    // Verify UPDATE orders was called with 'partial'
    const updateCall = client.query.mock.calls.find(
      (c: any) => c[0].includes('UPDATE purchase_orders') && c[1].includes('partial')
    )
    expect(updateCall).toBeDefined()
  })

  it('sends notification email when supplier has email', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { items: validBody.items } } as any)
    mockQueryOne.mockResolvedValueOnce(mockPO as any).mockResolvedValueOnce({ cnt: 0 } as any)

    const client = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('INSERT INTO grns')) return { rows: [{ id: 'grn-5' }] }
        if (sql.includes('FROM products WHERE id')) return { rows: [{ inventory_quantity: '100' }] }
        if (sql.includes('FROM purchase_order_items WHERE po_id')) {
          return { rows: [{ quantity: '10', quantity_received: '10' }] }
        }
        return { rows: [] }
      }),
      release: vi.fn(),
    }
    mockGetClient.mockResolvedValue(client as any)
    mockQueryMany.mockResolvedValue([
      {
        product_name: 'Bolt',
        variant_name: null,
        quantity_received: '10',
        unit_cost: '50',
      },
    ])

    const res = await POST(makePost(validBody), params as any)
    expect(res.status).toBe(200)
    expect(mockSendEmail).toHaveBeenCalledWith(
      'supplier@example.com',
      'John',
      'Acme Ltd',
      'PO-001',
      expect.stringMatching(/^GRN-/),
      'received',
      expect.any(Array)
    )
  })

  it("names the received lines as the order does, and bills them by the order's own totals", async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { items: validBody.items } } as any)
    mockQueryOne.mockResolvedValueOnce({ ...mockPO, currency: 'INR' } as any).mockResolvedValueOnce({ cnt: 0 } as any)
    const client = buildMockClient()
    const answer = client.query.getMockImplementation() as (sql: string) => any
    // 20 pieces for 1,600.00 with 18%: one piece is saved as 67.80. Then 5 of 10 at another price than ordered.
    const rows = [
      { tax_rate: '18.00', quantity: '20.000', ordered_cost: '67.80', total_cost: '1600.00', quantity_received: '20.000', unit_cost: '67.80' },
      { tax_rate: '12.00', quantity: '10.000', ordered_cost: '100.00', total_cost: '1120.00', quantity_received: '5.000', unit_cost: '90.00' },
    ]
    client.query.mockImplementation((sql: string) => (sql.includes('AS ordered_cost') ? { rows } : answer(sql)))
    mockGetClient.mockResolvedValue(client as any)
    mockQueryMany.mockImplementation(async (sql: string) =>
      sql.includes('FROM purchase_order_items poi')
        ? [{ id: 'poi-1', product_name: 'Mug — Blue', variant_name: 'Blue', base_unit: 'box', base_unit_factor: '10', base_unit_dimension: 'count' }]
        : [{ po_item_id: 'poi-1', quantity_received: '10.000', unit_cost: '50.00' }]
    )

    expect((await POST(makePost(validBody), params as any)).status).toBe(200)
    const bill = client.query.mock.calls.find((c: any[]) => c[0].includes('INSERT INTO expenses'))![1]
    expect(bill.slice(3, 6)).toEqual([1805.93, 298.07, 2104])
    expect(mockSendEmail.mock.calls[0]![6]).toEqual([
      expect.objectContaining({ product_name: 'Mug — Blue', variant_name: 'Blue', base_unit: 'box', base_unit_factor: '10', quantity_received: 10, unit_cost: 50 }),
    ])
  })

  it('does not fail if email sending throws', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { items: validBody.items } } as any)
    mockQueryOne.mockResolvedValueOnce(mockPO as any).mockResolvedValueOnce({ cnt: 0 } as any)

    const client = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('INSERT INTO grns')) return { rows: [{ id: 'grn-6' }] }
        if (sql.includes('FROM products WHERE id')) return { rows: [{ inventory_quantity: '100' }] }
        if (sql.includes('FROM purchase_order_items WHERE po_id')) {
          return { rows: [{ quantity: '10', quantity_received: '10' }] }
        }
        return { rows: [] }
      }),
      release: vi.fn(),
    }
    mockGetClient.mockResolvedValue(client as any)
    mockQueryMany.mockResolvedValue([])
    mockSendEmail.mockRejectedValue(new Error('SMTP error'))

    const res = await POST(makePost(validBody), params as any)
    expect(res.status).toBe(200)
  })

  it('returns 500 on unexpected error', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { items: validBody.items } } as any)
    mockQueryOne.mockRejectedValue(new Error('DB failure'))

    const res = await POST(makePost(validBody), params as any)
    expect(res.status).toBe(500)
    const data = await res.json()
    expect(data.error).toMatch(/DB failure/i)
  })

  // ── Serialized: serial count = base units ÷ qty_step ─────────────────────────
  describe('serialized serial-count guard (base units ÷ qty_step)', () => {
    // 4 base units (qty_received 4, factor 1) at qty_step 0.5 → 8 serials required.
    const serializedItem = {
      po_item_id: 'poi-1',
      product_id: 'prod-1',
      variant_id: null,
      sub_variant_id: null,
      quantity_received: 4,
      unit_cost: 50,
      purchase_unit_factor: 1,
    }
    function serializedClient() {
      return {
        query: vi.fn().mockImplementation((sql: string) => {
          if (sql.includes('INSERT INTO grns')) return { rows: [{ id: 'grn-s' }] }
          if (sql.includes('perishable, serialized')) return { rows: [{ perishable: false, serialized: true }] }
          if (sql.includes('FROM product_units'))
            return {
              rows: [{ unit: 'm', factor: '1', dimension: 'length', qty_step: '0.5', min_qty: '0.5', max_qty: null }],
            }
          if (sql.includes('FROM product_serials')) return { rows: [] } // no dupes
          if (sql.includes('SUM(quantity_remaining)')) return { rows: [{ total: '0' }] }
          if (sql.includes('INSERT INTO product_batches')) return { rows: [{ id: 'batch-s' }] }
          if (sql.includes('FROM products WHERE id')) return { rows: [{ inventory_quantity: '100' }] }
          if (sql.includes('FROM purchase_order_items WHERE po_id'))
            return { rows: [{ quantity: '4', quantity_received: '4' }] }
          return { rows: [] }
        }),
        release: vi.fn(),
      }
    }

    it('rejects when serial count does not match base units ÷ qty_step', async () => {
      mockAuth.mockResolvedValue(admin as any)
      mockHasScope.mockReturnValue(true)
      // 4 base units / 0.5 = 8 expected, but only 3 provided → throw → 500
      mockParseBody.mockReturnValue({
        ok: true,
        data: { items: [{ ...serializedItem, serial_numbers: ['S1', 'S2', 'S3'] }] },
      } as any)
      mockQueryOne.mockResolvedValueOnce(mockPO as any).mockResolvedValueOnce({ cnt: 0 } as any)
      mockGetClient.mockResolvedValue(serializedClient() as any)
      mockQueryMany.mockResolvedValue([])

      const res = await POST(makePost(validBody), params as any)
      expect(res.status).toBe(500)
      const data = await res.json()
      expect(data.error).toMatch(/expected 8 serial number/i)
    })

    it('accepts when serial count equals base units ÷ qty_step', async () => {
      mockAuth.mockResolvedValue(admin as any)
      mockHasScope.mockReturnValue(true)
      const serials = Array.from({ length: 8 }, (_, i) => `S-${i + 1}`)
      mockParseBody.mockReturnValue({
        ok: true,
        data: { items: [{ ...serializedItem, serial_numbers: serials }] },
      } as any)
      mockQueryOne.mockResolvedValueOnce(mockPO as any).mockResolvedValueOnce({ cnt: 0 } as any)
      const client = serializedClient()
      mockGetClient.mockResolvedValue(client as any)
      mockQueryMany.mockResolvedValue([])

      const res = await POST(makePost(validBody), params as any)
      expect(res.status).toBe(200)
      // exactly 8 product_serials inserts
      const inserts = client.query.mock.calls.filter((c: any[]) => /INSERT INTO product_serials/.test(c[0]))
      expect(inserts).toHaveLength(8)
    })

    it('refuses a serial number typed twice, on one line or on two', async () => {
      mockAuth.mockResolvedValue(admin as any)
      mockHasScope.mockReturnValue(true)
      mockQueryMany.mockResolvedValue([])
      const eight = (from: number) => Array.from({ length: 8 }, (_, i) => `S-${from + i}`)
      const refused = async (...lists: string[][]) => {
        const items = lists.map(serial_numbers => ({ ...serializedItem, serial_numbers }))
        mockParseBody.mockReturnValue({ ok: true, data: { items } } as any)
        mockQueryOne.mockResolvedValueOnce(mockPO as any).mockResolvedValueOnce({ cnt: 0 } as any)
        mockGetClient.mockResolvedValue(serializedClient() as any)
        const res = await POST(makePost(validBody), params as any)
        return [res.status, (await res.json()).error]
      }
      expect(await refused([...eight(1).slice(0, 7), 'S-1'])).toEqual([500, 'Serial number S-1 is entered twice'])
      expect(await refused(eight(1), eight(8))).toEqual([500, 'Serial number S-8 is entered twice'])
    })
  })

  // ── New branch coverage ────────────────────────────────────────────────────────

  it('rejects duplicate serial numbers already in stock', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    const serialItem = {
      po_item_id: 'poi-1',
      product_id: 'prod-1',
      variant_id: null,
      sub_variant_id: null,
      quantity_received: 1,
      unit_cost: 50,
      serial_numbers: ['SN-DUPE'],
    }
    mockParseBody.mockReturnValue({ ok: true, data: { items: [serialItem] } } as any)
    mockQueryOne.mockResolvedValueOnce(mockPO as any).mockResolvedValueOnce({ cnt: 0 } as any)
    const client = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('INSERT INTO grns')) return { rows: [{ id: 'grn-d' }] }
        if (sql.includes('perishable, serialized')) return { rows: [{ perishable: false, serialized: true }] }
        if (sql.includes('FROM product_units'))
          return { rows: [{ unit: 'pc', factor: '1', dimension: 'count', qty_step: '1', min_qty: '1', max_qty: null }] }
        if (sql.includes('FROM product_serials')) return { rows: [{ serial_number: 'SN-DUPE' }] }
        if (sql.includes('FROM products WHERE id')) return { rows: [{ inventory_quantity: '10' }] }
        return { rows: [] }
      }),
      release: vi.fn(),
    }
    mockGetClient.mockResolvedValue(client as any)
    mockQueryMany.mockResolvedValue([])
    const res = await POST(makePost(validBody), params as any)
    expect(res.status).toBe(500)
    const data = await res.json()
    expect(data.error).toMatch(/duplicate serial/i)
  })

  it('throws when perishable product has no expiry_date', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    const perishItem = {
      po_item_id: 'poi-1',
      product_id: 'prod-1',
      variant_id: null,
      sub_variant_id: null,
      quantity_received: 5,
      unit_cost: 20,
      expiry_date: null,
    }
    mockParseBody.mockReturnValue({ ok: true, data: { items: [perishItem] } } as any)
    mockQueryOne.mockResolvedValueOnce(mockPO as any).mockResolvedValueOnce({ cnt: 0 } as any)
    const client = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('INSERT INTO grns')) return { rows: [{ id: 'grn-p' }] }
        if (sql.includes('perishable, serialized')) return { rows: [{ perishable: true, serialized: false }] }
        return { rows: [] }
      }),
      release: vi.fn(),
    }
    mockGetClient.mockResolvedValue(client as any)
    mockQueryMany.mockResolvedValue([])
    const res = await POST(makePost(validBody), params as any)
    expect(res.status).toBe(500)
    const data = await res.json()
    expect(data.error).toMatch(/perishable.*expiry_date/i)
  })

  it('creates batch for perishable product with expiry_date', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    const perishItem = {
      po_item_id: 'poi-1',
      product_id: 'prod-1',
      variant_id: null,
      sub_variant_id: null,
      quantity_received: 5,
      unit_cost: 20,
      expiry_date: '2025-12-31',
      manufacture_date: '2024-06-01',
      lot_number: 'LOT-A',
    }
    mockParseBody.mockReturnValue({ ok: true, data: { items: [perishItem] } } as any)
    mockQueryOne.mockResolvedValueOnce(mockPO as any).mockResolvedValueOnce({ cnt: 0 } as any)
    const client = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('INSERT INTO grns')) return { rows: [{ id: 'grn-p2' }] }
        if (sql.includes('perishable, serialized')) return { rows: [{ perishable: true, serialized: false }] }
        if (sql.includes('SUM(quantity_remaining)')) return { rows: [{ total: '0' }] }
        if (sql.includes('INSERT INTO product_batches')) return { rows: [{ id: 'batch-p1' }] }
        if (sql.includes('FROM purchase_order_items WHERE po_id')) {
          return { rows: [{ quantity: '5', quantity_received: '5' }] }
        }
        return { rows: [] }
      }),
      release: vi.fn(),
    }
    mockGetClient.mockResolvedValue(client as any)
    mockQueryMany.mockResolvedValue([])
    const res = await POST(makePost(validBody), params as any)
    expect(res.status).toBe(200)
    const batchInsert = client.query.mock.calls.find((c: any[]) => c[0].includes('INSERT INTO product_batches'))
    expect(batchInsert).toBeDefined()
  })

  it('creates a batch for a serialized-only receipt and syncs it through batches', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    const item = {
      po_item_id: 'poi-1',
      product_id: 'prod-1',
      variant_id: null,
      sub_variant_id: null,
      quantity_received: 2,
      unit_cost: 50,
      purchase_unit_factor: 1,
      serial_numbers: ['S-1', 'S-2'],
      location_id: '55555555-5555-4555-8555-555555555555',
    }
    mockParseBody.mockReturnValue({ ok: true, data: { items: [item] } } as any)
    mockQueryOne.mockResolvedValueOnce(mockPO as any).mockResolvedValueOnce({ cnt: 0 } as any)
    const client = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('INSERT INTO grns')) return { rows: [{ id: 'grn-s1' }] }
        if (sql.includes('perishable, serialized')) return { rows: [{ perishable: false, serialized: true }] }
        if (sql.includes('FROM product_units'))
          return { rows: [{ unit: 'pc', factor: '1', dimension: 'count', qty_step: '1', min_qty: '1', max_qty: null }] }
        if (sql.includes('FROM product_serials')) return { rows: [] }
        if (sql.includes('SUM(quantity_remaining)')) return { rows: [{ total: '0' }] }
        if (sql.includes('INSERT INTO product_batches')) return { rows: [{ id: 'batch-s1' }] }
        if (sql.includes('FROM purchase_order_items WHERE po_id'))
          return { rows: [{ quantity: '2', quantity_received: '2' }] }
        return { rows: [] }
      }),
      release: vi.fn(),
    }
    mockGetClient.mockResolvedValue(client as any)
    mockQueryMany.mockResolvedValue([])
    const res = await POST(makePost(validBody), params as any)
    expect(res.status).toBe(200)
    const batchInsert = client.query.mock.calls.find((c: any[]) => c[0].includes('INSERT INTO product_batches'))
    expect(batchInsert).toBeDefined()
    expect(batchInsert![1][6]).toBeNull()
    const serialInserts = client.query.mock.calls.filter((c: any[]) => /INSERT INTO product_serials/.test(c[0]))
    expect(serialInserts).toHaveLength(2)
    expect(serialInserts.every((c: any[]) => c[1][3] === 'batch-s1')).toBe(true)
    expect(vi.mocked(syncPerishableStock)).toHaveBeenCalledWith(null, 'prod-1', null, null)
    expect(vi.mocked(adjustStock)).not.toHaveBeenCalled()
  })

  it('skips items where qtyReceived <= 0', async () => {
    const zeroItem = {
      po_item_id: 'poi-z',
      product_id: 'prod-1',
      variant_id: null,
      sub_variant_id: null,
      quantity_received: 0,
      unit_cost: 50,
    }
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { items: [zeroItem] } } as any)
    mockQueryOne.mockResolvedValueOnce(mockPO as any).mockResolvedValueOnce({ cnt: 0 } as any)
    const client = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('INSERT INTO grns')) return { rows: [{ id: 'grn-z' }] }
        if (sql.includes('FROM purchase_order_items WHERE po_id')) {
          return { rows: [{ quantity: '0', quantity_received: '0' }] }
        }
        return { rows: [] }
      }),
      release: vi.fn(),
    }
    mockGetClient.mockResolvedValue(client as any)
    mockQueryMany.mockResolvedValue([])
    const res = await POST(makePost(validBody), params as any)
    expect(res.status).toBe(200)
    const grnItemInserts = client.query.mock.calls.filter((c: any[]) => c[0].includes('INSERT INTO grn_items'))
    expect(grnItemInserts).toHaveLength(0)
  })

  it('sets PO status to received when all items fully received', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { items: validBody.items } } as any)
    mockQueryOne.mockResolvedValueOnce(mockPO as any).mockResolvedValueOnce({ cnt: 1 } as any)
    const client = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('INSERT INTO grns')) return { rows: [{ id: 'grn-full' }] }
        if (sql.includes('FROM products WHERE id')) return { rows: [{ inventory_quantity: '0' }] }
        if (sql.includes('FROM purchase_order_items WHERE po_id')) {
          return { rows: [{ quantity: '10', quantity_received: '10' }] }
        }
        return { rows: [] }
      }),
      release: vi.fn(),
    }
    mockGetClient.mockResolvedValue(client as any)
    mockQueryMany.mockResolvedValue([])
    const res = await POST(makePost(validBody), params as any)
    expect(res.status).toBe(200)
    const statusUpdate = client.query.mock.calls.find(
      (c: any[]) => c[0].includes('UPDATE purchase_orders') && c[1]?.[0] === 'received'
    )
    expect(statusUpdate).toBeDefined()
  })

  it('does not send email when supplier_email is absent', async () => {
    const poNoEmail = { ...mockPO, supplier_email: null }
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { items: validBody.items } } as any)
    mockQueryOne.mockResolvedValueOnce(poNoEmail as any).mockResolvedValueOnce({ cnt: 0 } as any)
    const client = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('INSERT INTO grns')) return { rows: [{ id: 'grn-noemail' }] }
        if (sql.includes('FROM products WHERE id')) return { rows: [{ inventory_quantity: '100' }] }
        if (sql.includes('FROM purchase_order_items WHERE po_id')) {
          return { rows: [{ quantity: '10', quantity_received: '10' }] }
        }
        return { rows: [] }
      }),
      release: vi.fn(),
    }
    mockGetClient.mockResolvedValue(client as any)
    mockQueryMany.mockResolvedValue([])
    const res = await POST(makePost(validBody), params as any)
    expect(res.status).toBe(200)
    expect(mockSendEmail).not.toHaveBeenCalled()
  })

  it('uses purchase_unit_factor to convert received qty to base units', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    const itemWithFactor = [
      {
        po_item_id: 'poi-1',
        product_id: 'prod-1',
        variant_id: null,
        sub_variant_id: null,
        quantity_received: 2,
        unit_cost: 100,
        purchase_unit_factor: 6,
      },
    ]
    mockParseBody.mockReturnValue({ ok: true, data: { items: itemWithFactor } } as any)
    mockQueryOne.mockResolvedValueOnce(mockPO as any).mockResolvedValueOnce({ cnt: 0 } as any)
    let capturedGrnItemQty: number | null = null
    const client = {
      query: vi.fn().mockImplementation((sql: string, p?: any[]) => {
        if (sql.includes('INSERT INTO grns')) return { rows: [{ id: 'grn-factor' }] }
        if (sql.includes('INSERT INTO grn_items')) {
          capturedGrnItemQty = p?.[5] ?? null
          return { rows: [] }
        }
        if (sql.includes('FROM products WHERE id')) return { rows: [{ inventory_quantity: '20' }] }
        if (sql.includes('FROM purchase_order_items WHERE po_id')) {
          return { rows: [{ quantity: '12', quantity_received: '12' }] }
        }
        return { rows: [] }
      }),
      release: vi.fn(),
    }
    mockGetClient.mockResolvedValue(client as any)
    mockQueryMany.mockResolvedValue([])
    const res = await POST(makePost(validBody), params as any)
    expect(res.status).toBe(200)
    expect(capturedGrnItemQty).toBe(12)
  })

  describe('stock it could not place on a shelf', () => {
    const receive = async (names: () => Promise<unknown>, items: any[] = validBody.items, client = buildMockClient() as any) => {
      mockAuth.mockResolvedValue(admin as any)
      mockHasScope.mockReturnValue(true)
      mockParseBody.mockReturnValue({ ok: true, data: { items } } as any)
      mockQueryOne.mockResolvedValueOnce(mockPO as any).mockResolvedValueOnce({ cnt: 0 } as any)
      mockGetClient.mockResolvedValue(client)
      mockQueryMany.mockImplementation(((sql: string) => (sql.includes('FROM purchase_order_items WHERE id = ANY') ? names() : Promise.resolve([]))) as any)
      const res = await POST(makePost(validBody), params as any)
      expect(res.status).toBe(200)
      return (await res.json()).warnings
    }

    it('names the product by its line on the PO', async () => {
      expect(await receive(async () => [{ id: 'poi-1', name: 'Cordless Drill' }])).toEqual([
        'No shelf location for Cordless Drill — stock added but not placed on a shelf.',
      ])
      const lookup = mockQueryMany.mock.calls.find(c => String(c[0]).includes('WHERE id = ANY'))
      expect(lookup?.[1]).toEqual([['poi-1']])
    })

    it('says so for goods with a batch too', async () => {
      const client = buildMockClient() as any
      const plain = client.query
      client.query = vi.fn(async (sql: string, p?: unknown[]) =>
        sql.includes('perishable, serialized')
          ? { rows: [{ id: 'prod-1', perishable: true, serialized: false }] }
          : sql.includes('INSERT INTO product_batches')
            ? { rows: [{ id: 'batch-1' }] }
            : plain(sql, p)
      )
      const jars = validBody.items.map((i: any) => ({ ...i, expiry_date: '2027-06-30' }))
      expect(await receive(async () => [{ id: 'poi-1', name: 'Honey' }], jars, client)).toEqual([
        'No shelf location for Honey — stock added but not placed on a shelf.',
      ])
    })

    it('falls back to the product id when the line cannot be read', async () => {
      expect(await receive(() => Promise.reject(new Error('db down')))).toEqual([
        'No shelf location for product prod-1 — stock added but not placed on a shelf.',
      ])
    })
  })
})

describe('receiving against a supplier shipment', () => {
  const SHIP = '55555555-5555-4555-8555-555555555555'
  beforeEach(() => {
    vi.resetAllMocks()
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { items: validBody.items, shipment_id: SHIP } } as any)
    mockQueryMany.mockResolvedValue([])
  })

  it('ties the receipt to the shipment in the same transaction', async () => {
    mockQueryOne.mockResolvedValueOnce(mockPO as any).mockResolvedValueOnce({ id: SHIP } as any).mockResolvedValueOnce({ cnt: 0 } as any)
    const client = buildMockClient()
    client.query.mockImplementation((sql: string) => {
      if (sql.includes('INSERT INTO grns')) return { rows: [{ id: 'grn-9' }] }
      if (sql.includes('FROM purchase_order_items WHERE po_id')) return { rows: [{ quantity: '10', quantity_received: '10' }] }
      if (sql.includes('UPDATE po_shipments SET received_at')) return { rows: [], rowCount: 1 }
      if (sql.includes('FOR UPDATE')) return { rows: [{}], rowCount: 1 }
      return { rows: [] }
    })
    mockGetClient.mockResolvedValue(client as any)
    const res = await POST(makePost({ ...validBody, shipment_id: SHIP }), params as any)
    expect(res.status).toBe(200)
    const calls: any[] = client.query.mock.calls
    expect(calls.find(c => c[0].includes('UPDATE po_shipments SET received_at'))?.[1]).toEqual([SHIP, poId, 'grn-9'])
    expect(calls.find(c => c[0].includes('UPDATE grns SET shipment_id'))?.[1]).toEqual([SHIP, 'grn-9'])
    expect(calls.some(c => c[0].includes('INSERT INTO po_shipment_events'))).toBe(true)
  })

  it('a shipment closed by someone else meanwhile: the receipt is rolled back with a 409', async () => {
    mockQueryOne.mockResolvedValueOnce(mockPO as any).mockResolvedValueOnce({ id: SHIP } as any).mockResolvedValueOnce({ cnt: 0 } as any)
    const client = buildMockClient()
    client.query.mockImplementation((sql: string) => (sql.includes('FOR UPDATE') ? { rows: [], rowCount: 0 } : { rows: [] }))
    mockGetClient.mockResolvedValue(client as any)
    const res = await POST(makePost({ ...validBody, shipment_id: SHIP }), params as any)
    expect(res.status).toBe(409)
    const sqls: string[] = client.query.mock.calls.map((c: any[]) => c[0])
    expect(sqls).toContain('ROLLBACK')
    expect(sqls.some(q => q.includes('INSERT INTO grns'))).toBe(false)
  })

  it('refuses a shipment that is not open on this order, before any stock moves', async () => {
    mockQueryOne.mockResolvedValueOnce(mockPO as any).mockResolvedValueOnce(null)
    const res = await POST(makePost({ ...validBody, shipment_id: SHIP }), params as any)
    expect(res.status).toBe(409)
    expect(mockGetClient).not.toHaveBeenCalled()
  })
})
