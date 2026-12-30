import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(async () => ({ rows: [], rowCount: 0 })),
  queryOne: vi.fn(),
  queryMany: vi.fn(async () => []),
  withTransaction: vi.fn(),
}))
vi.mock('@/lib/catalog/site-controls', () => ({
  getStoreIdentity: vi.fn().mockResolvedValue({ name: 'Jeffi Stores', email: '', phone: '', web: 'jeffistores.in', logoUrl: '' }),
}))

import { generatePackingSlipPDF, type PackingSlipOrder, type StoreSettings } from '@/lib/documents/packing-slip-pdf'

// The slip loads pdfkit through eval('require'): what it prints is read off the same class.
async function printed(draw: () => Promise<unknown>): Promise<string[]> {
  const PDFDocument = ((await import('pdfkit')) as any).default
  const text = vi.spyOn(PDFDocument.prototype, 'text')
  try {
    await draw()
    return text.mock.calls.map(call => String(call[0]))
  } finally {
    text.mockRestore()
  }
}

const store: StoreSettings = { name: 'Jeffi Stores', address: 'Station Road', city: 'Raipur', phone: '', email: '', gstin: '', web: 'jeffistores.in' }
const order: PackingSlipOrder = {
  id: 'order-1',
  order_number: 'ON-001',
  created_at: '2026-12-26T10:00:00Z',
  customer_name: 'eBay customer',
  shipping_address: { full_name: 'Pat Buyer', address_line1: 'Hauptstr. 5', city: 'Berlin', postal_code: '10115', country_code: 'DE' },
  items: [{ product_name: 'Linen shirt', quantity: 1, unit_price: 2500, total_price: 2500, hsn_code: '6205', gst_rate: 0 }],
  total_amount: 2500,
  subtotal: 2500,
}

describe('packing slip of a sale abroad', () => {
  it('prints the customs numbers and eBay warehouse reference under the address', async () => {
    const lines = await printed(() =>
      generatePackingSlipPDF({ ...order, ship_to_reference: 'EBAY-GSP-5309', customs_refs: [{ name: 'IOSS', value: 'IM2760000742' }, { name: '', value: 'x' }] }, store)
    )
    const at = lines.indexOf('Reference: EBAY-GSP-5309')
    expect(at).toBeGreaterThan(lines.indexOf('Pat Buyer'))
    expect(lines[at + 1]).toBe('IOSS: IM2760000742')
    expect(lines).not.toContain(': x')
  })

  it('prints nothing of the kind for other orders', async () => {
    const lines = await printed(() => generatePackingSlipPDF({ ...order, customs_refs: null }, store))
    expect(lines.filter(l => /^Reference:|IOSS/.test(l))).toEqual([])
  })
})
