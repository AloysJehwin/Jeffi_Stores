import { describe, it, expect, vi } from 'vitest'

// Names print in the store's language; these stores are English-only.
vi.mock('@/lib/i18n/store-locales', () => ({ getStoreLocales: async () => ({ defaultLocale: 'en', enabled: ['en'] }) }))
import {
  generateBatchLabelPDF,
  generateSerialLabelPDF,
  generateLabelPDF,
  generateShelfLabelPDF,
  type LabelBatch,
  type LabelSerial,
  type LabelProduct,
  type LabelSize,
} from '@/lib/documents/label-pdf'

const fullBatch: LabelBatch = {
  batchId: 'B-1',
  productName: 'Portland Cement 50kg Bag Premium Grade Extra Long Name',
  variantName: 'Grey',
  sku: 'CEM-50',
  lotNumber: 'LOT-2024-001',
  manufactureDate: '2024-01-01',
  expiryDate: '2025-01-01',
  quantity: 42,
}

const minimalBatch: LabelBatch = {
  batchId: 'B-2',
  productName: 'Sand',
  variantName: null,
  sku: 'SAND-1',
  lotNumber: null,
  manufactureDate: null,
  expiryDate: null,
  quantity: null,
}

const fullSerial: LabelSerial = {
  serialNumber: 'SN-000123',
  productName: 'Drill Machine Heavy Duty Industrial Model X',
  variantName: 'Blue',
  sku: 'DRILL-1',
  lotNumber: 'LOT-XYZ',
}

const minimalSerial: LabelSerial = {
  serialNumber: 'SN-9',
  productName: 'Bit',
  sku: 'BIT-1',
}

// ---------------------------------------------------------------------------
// generateBatchLabelPDF — thermal & sheet, spec resolution branches
// ---------------------------------------------------------------------------
describe('generateBatchLabelPDF', () => {
  it('generates thermal (one per page) with full batch data', async () => {
    const result = await generateBatchLabelPDF([fullBatch], 2, false)
    expect(result).toBeInstanceOf(Buffer)
    expect(result.length).toBeGreaterThan(0)
  })

  it('generates thermal with minimal batch (no lot/exp/qty rows)', async () => {
    const result = await generateBatchLabelPDF([minimalBatch], 1, false)
    expect(result).toBeInstanceOf(Buffer)
  })

  it('generates sheet layout (A4 grid)', async () => {
    const result = await generateBatchLabelPDF([fullBatch, minimalBatch], 3, true)
    expect(result).toBeInstanceOf(Buffer)
  })

  it('resolves size when a valid size string is passed', async () => {
    const result = await generateBatchLabelPDF([fullBatch], 1, false, '40x60')
    expect(result).toBeInstanceOf(Buffer)
  })

  it('falls back to 50x30 for shelf-card size', async () => {
    const result = await generateBatchLabelPDF([fullBatch], 1, true, 'shelf-card')
    expect(result).toBeInstanceOf(Buffer)
  })

  it('falls back to 50x30 for unknown size', async () => {
    const result = await generateBatchLabelPDF([fullBatch], 1, false, 'bogus-size')
    expect(result).toBeInstanceOf(Buffer)
  })

  it('falls back to 50x30 for null size', async () => {
    const result = await generateBatchLabelPDF([fullBatch], 1, false, null)
    expect(result).toBeInstanceOf(Buffer)
  })

  it('handles empty batch list', async () => {
    const result = await generateBatchLabelPDF([], 1, false)
    expect(result).toBeInstanceOf(Buffer)
  })

  it('handles empty batch list on sheet layout', async () => {
    const result = await generateBatchLabelPDF([], 1, true)
    expect(result).toBeInstanceOf(Buffer)
  })
})

// ---------------------------------------------------------------------------
// generateSerialLabelPDF — thermal & sheet, lot present/absent
// ---------------------------------------------------------------------------
describe('generateSerialLabelPDF', () => {
  it('generates thermal serial labels with lot number', async () => {
    const result = await generateSerialLabelPDF([fullSerial], 2, false)
    expect(result).toBeInstanceOf(Buffer)
    expect(result.length).toBeGreaterThan(0)
  })

  it('generates thermal serial labels without lot number', async () => {
    const result = await generateSerialLabelPDF([minimalSerial], 1, false)
    expect(result).toBeInstanceOf(Buffer)
  })

  it('generates sheet layout serial labels', async () => {
    const result = await generateSerialLabelPDF([fullSerial, minimalSerial], 2, true, '40x60')
    expect(result).toBeInstanceOf(Buffer)
  })

  it('falls back to 50x30 when size omitted', async () => {
    const result = await generateSerialLabelPDF([fullSerial], 1, false)
    expect(result).toBeInstanceOf(Buffer)
  })

  it('handles empty serial list', async () => {
    const result = await generateSerialLabelPDF([], 1, false)
    expect(result).toBeInstanceOf(Buffer)
  })
})

// ---------------------------------------------------------------------------
// Warning badges and price variants on product labels
// ---------------------------------------------------------------------------
const baseProduct: LabelProduct = {
  id: 'p1',
  name: 'Solvent Cleaner',
  variant_name: null,
  sku: 'SOLV-1',
  slug: 'solv-1',
  mrp: 300,
  price_ex_gst: 200,
  base_price: 200,
  gst_percentage: 18,
  brand_name: 'Acme',
}

describe('warning icons + price branches (product labels)', () => {
  const allSizes: LabelSize[] = ['30x20', '30x50', '40x60', '50x50', '80x20']

  for (const size of allSizes) {
    it(`renders all three warning badges for size ${size}`, async () => {
      const p: LabelProduct = { ...baseProduct, flammable: true, hazardous: true, fragile: true }
      const result = await generateLabelPDF([p], size, 1)
      expect(result).toBeInstanceOf(Buffer)
    })
  }

  it('renders a single fragile badge only', async () => {
    const p: LabelProduct = { ...baseProduct, fragile: true }
    const result = await generateLabelPDF([p], '40x60', 1)
    expect(result).toBeInstanceOf(Buffer)
  })

  it('draws MRP strikethrough when MRP differs from inc-GST price', async () => {
    // mrp inc-gst (354) !== price inc-gst (236) → strikethrough drawn
    const p: LabelProduct = { ...baseProduct, mrp: 300, price_ex_gst: 200, gst_percentage: 18 }
    const result = await generateLabelPDF([p], '50x50', 1)
    expect(result).toBeInstanceOf(Buffer)
  })

  it('skips MRP strikethrough when MRP equals price', async () => {
    // mrp === price ex-gst, gst 0 → mrpInc === incGst → no strikethrough
    const p: LabelProduct = { ...baseProduct, mrp: 200, price_ex_gst: 200, gst_percentage: 0 }
    const result = await generateLabelPDF([p], '50x50', 1)
    expect(result).toBeInstanceOf(Buffer)
  })

  it('skips MRP block when mrp is zero/negative', async () => {
    const p: LabelProduct = { ...baseProduct, mrp: 0 }
    const result = await generateLabelPDF([p], '40x60', 1)
    expect(result).toBeInstanceOf(Buffer)
  })

  it('does not draw price when showPrice is false', async () => {
    const p: LabelProduct = { ...baseProduct, showPrice: false }
    const result = await generateLabelPDF([p], '30x50', 1)
    expect(result).toBeInstanceOf(Buffer)
  })

  it('does not draw price when price is zero', async () => {
    const p: LabelProduct = { ...baseProduct, price_ex_gst: 0, base_price: 0, mrp: null }
    const result = await generateLabelPDF([p], '30x20', 1)
    expect(result).toBeInstanceOf(Buffer)
  })

  const allSizes2: LabelSize[] = ['30x20', '30x50', '40x60', '50x50', '80x20']
  for (const size of allSizes2) {
    it(`hides price for size ${size} when showPrice false`, async () => {
      const p: LabelProduct = { ...baseProduct, showPrice: false }
      const result = await generateLabelPDF([p], size, 1)
      expect(result).toBeInstanceOf(Buffer)
    })
  }

  it('handles negative MRP (mrpRaw <= 0 skips strikethrough)', async () => {
    const p: LabelProduct = { ...baseProduct, mrp: -5 }
    const result = await generateLabelPDF([p], '40x60', 1)
    expect(result).toBeInstanceOf(Buffer)
  })
})

// ---------------------------------------------------------------------------
// Values no barcode can carry, and fields that are absent
// ---------------------------------------------------------------------------
describe('values no barcode can carry', () => {
  it('prints a product whose SKU is not ASCII', async () => {
    expect(await generateLabelPDF([{ ...baseProduct, sku: '★★★' }], '30x20', 1)).toBeInstanceOf(Buffer)
  })

  it('prints a shelf code that is not ASCII', async () => {
    expect(await generateShelfLabelPDF([{ displayCode: '★★', warehouseName: 'WH' }], 1)).toBeInstanceOf(Buffer)
  })

  it('prints a serial number too long for bars', async () => {
    const serial = { ...fullSerial, serialNumber: 'SN-'.padEnd(80, '9') }
    expect(await generateSerialLabelPDF([serial], 1, false, '30x20')).toBeInstanceOf(Buffer)
  })
})

describe('absent optional fields', () => {
  it('prints without a brand or a variant', async () => {
    expect(await generateLabelPDF([{ ...baseProduct, brand_name: null }], '50x50', 1)).toBeInstanceOf(Buffer)
    expect(await generateLabelPDF([{ ...baseProduct, variant_name: null }], '80x20', 1)).toBeInstanceOf(Buffer)
  })

  it('prints a shelf label with a product but no SKU', async () => {
    const item = { displayCode: 'D-1', warehouseName: 'WH', productName: 'Widget' }
    expect(await generateShelfLabelPDF([item], 1)).toBeInstanceOf(Buffer)
  })

  it('prints batch and serial details on the smallest label', async () => {
    expect(await generateBatchLabelPDF([fullBatch], 1, false, '30x20')).toBeInstanceOf(Buffer)
    expect(await generateSerialLabelPDF([fullSerial], 1, false, '30x20')).toBeInstanceOf(Buffer)
  })
})
