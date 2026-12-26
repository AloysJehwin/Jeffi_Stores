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

import { defaultsForCountry } from '@/lib/region/store-region'
import { generateBrochurePDF } from '@/lib/documents/brochure-pdf'
import { generatePackingSlipPDF } from '@/lib/documents/packing-slip-pdf'

const store = { name: 'Jeffi Stores', address: '', city: 'Karnataka', phone: '', email: '', gstin: '', web: 'jeffistores.in' }
const order = {
  id: 'order-1',
  order_number: 'ON-001',
  created_at: '2026-12-26T10:00:00Z',
  customer_name: 'Asha Verma',
  shipping_address: null,
  items: [{ product_name: 'Mouse', quantity: 1, unit_price: 899, total_price: 899 }],
  total_amount: 899,
  subtotal: 899,
}

/** Every line of a paper that starts with the address: the papers load pdfkit through eval('require'), read off the same class. */
async function address(of: string, draw: () => Promise<unknown>): Promise<string[]> {
  const PDFDocument = ((await import('pdfkit')) as any).default
  const text = vi.spyOn(PDFDocument.prototype, 'text')
  try {
    await draw()
    return [...new Set(text.mock.calls.map(call => String(call[0])).filter(s => s.startsWith(of)))]
  } finally {
    text.mockRestore()
  }
}

describe("the store's address on packing slip and brochure", () => {
  const both = async (over: Partial<typeof store> & { region?: any }) => {
    const shop = { ...store, ...over }
    return [
      await address(shop.address, () => generatePackingSlipPDF(order, shop)),
      await address(shop.address, () => generateBrochurePDF([], { store: shop, showPrices: true })),
    ]
  }

  it('names the state once where the address holds it, as saved at sign-up', async () => {
    const whole = '1 Test Street, Bengaluru, Karnataka 560001'
    expect(await both({ address: whole })).toEqual([[whole], [whole]])
    const typed = '1 Test Street, Bengaluru KARNATAKA - 560 001'
    expect(await both({ address: typed })).toEqual([[typed], [typed]])
  })

  it('adds it where the address has none, also in a street of its name', async () => {
    for (const street of ['1 Test Street, Bengaluru 560001', '4 Karnataka Bank Road, Bengaluru'])
      expect(await both({ address: street })).toEqual([[`${street}, Karnataka`], [`${street}, Karnataka`]])
  })

  it('abroad an address saved whole keeps its region and country as they are', async () => {
    const austin = '500 Sample Street, Austin, Texas 78701, United States'
    const region = { country: 'US', isIndia: false, ...defaultsForCountry('US') }
    expect(await both({ address: austin, city: 'Texas', region })).toEqual([[austin], [austin]])
  })
})
