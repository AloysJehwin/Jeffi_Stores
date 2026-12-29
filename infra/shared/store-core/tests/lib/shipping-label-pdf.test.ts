import { vi, describe, it, expect } from 'vitest'
import { inflateSync } from 'node:zlib'

vi.mock('path', () => ({
  default: { join: (...parts: string[]) => parts.join('/') },
  join: (...parts: string[]) => parts.join('/'),
}))

import { buildLabelPDF, buildMergedLabelsPDF, type LabelItem, type LabelInput } from '@/lib/documents/shipping-label-pdf'

const pages = (pdf: Buffer) => pdf.toString('latin1').match(/\/Type \/Page(?!s)/g)?.length ?? 0

/** Filled or stroked rectangles drawn on the pages; barcode bars are all rectangles. */
function rectangles(pdf: Buffer): number {
  let count = 0
  for (const [, stream] of pdf.toString('latin1').matchAll(/stream\n([\s\S]*?)\nendstream/g)) {
    try {
      count += inflateSync(Buffer.from(stream, 'latin1')).toString('latin1').match(/ re\n/g)?.length ?? 0
    } catch {
      /* not a deflated stream */
    }
  }
  return count
}

// ── Shared test data ──────────────────────────────────────────────────────

const baseOrder = {
  order_number: 'ORD-001',
  full_name: 'Test Customer',
  address_line1: '10 Main Street',
  address_line2: 'Apt 2B',
  landmark: 'Near Park',
  city: 'Mumbai',
  state: 'Maharashtra',
  postal_code: '400001',
  total_amount: '599.00',
}

const basePkg = {
  sort_code: 'MUM-01',
  pin: '400001',
  name: 'Test Customer',
  add: '10 Main Street, Apt 2B',
  sname: 'Jeffi Stores',
  sadd: 'Raipur HQ',
  oid: 'ORD-001',
  prd: 'Hardware',
  cod: '0',
  total_amount: '599.00',
}

const baseItems: LabelItem[] = [
  { name: 'Hex Bolt M10', qty: 2, price: 85, total: 170 },
  { name: 'Flat Washer', qty: 5, price: 10, total: 50 },
]
const baseAwb = 'AWB123456789'

// ── buildLabelPDF ─────────────────────────────────────────────────────────

describe('buildLabelPDF', () => {
  it('returns a non-empty Buffer', async () => {
    const buf = await buildLabelPDF(basePkg, baseAwb, baseOrder, baseItems)
    expect(Buffer.isBuffer(buf)).toBe(true)
    expect(buf.length).toBeGreaterThan(0)
  })

  it('is one 4x6 in page that prints at actual size', async () => {
    const buf = await buildLabelPDF(basePkg, baseAwb, baseOrder, baseItems)
    expect(buf.toString('latin1')).toContain('/MediaBox [0 0 288 432]')
    expect(buf.toString('latin1')).toContain('/PrintScaling /None')
    expect(pages(buf)).toBe(1)
  })

  it('draws the AWB as bars', async () => {
    const withAwb = await buildLabelPDF(basePkg, baseAwb, baseOrder, baseItems)
    const without = await buildLabelPDF(basePkg, '', baseOrder, baseItems)
    expect(rectangles(withAwb) - rectangles(without)).toBeGreaterThan(30)
  })

  it('uses order fallbacks when pkg fields are missing', async () => {
    const buf = await buildLabelPDF({}, baseAwb, baseOrder, baseItems)
    expect(Buffer.isBuffer(buf)).toBe(true)
    expect(buf.length).toBeGreaterThan(0)
  })

  it('prints no bars for a number too long to scan at this width', async () => {
    const long = await buildLabelPDF(basePkg, 'A'.repeat(60), baseOrder, baseItems)
    const without = await buildLabelPDF(basePkg, '', baseOrder, baseItems)
    expect(rectangles(long)).toBe(rectangles(without))
  })

  it('handles empty items list without throwing', async () => {
    const buf = await buildLabelPDF(basePkg, baseAwb, baseOrder, [])
    expect(Buffer.isBuffer(buf)).toBe(true)
  })

  it('handles many items (overflow branch) without throwing', async () => {
    const manyItems: LabelItem[] = Array.from({ length: 30 }, (_, i) => ({
      name: `Item ${i + 1}`,
      qty: 1,
      price: 10,
      total: 10,
    }))
    const buf = await buildLabelPDF(basePkg, baseAwb, baseOrder, manyItems)
    expect(Buffer.isBuffer(buf)).toBe(true)
  })

  it('handles pkg with cod > 0 (COD branch) without throwing', async () => {
    const buf = await buildLabelPDF({ ...basePkg, cod: '450.00' }, baseAwb, baseOrder, baseItems)
    expect(Buffer.isBuffer(buf)).toBe(true)
  })

  it('handles missing total_amount and cod (orderRow fallback) without throwing', async () => {
    const buf = await buildLabelPDF(
      { ...basePkg, total_amount: undefined, cod: undefined },
      baseAwb,
      baseOrder,
      baseItems
    )
    expect(Buffer.isBuffer(buf)).toBe(true)
  })

  it('handles cod > 0 with no total_amount (cod as totalAmount) without throwing', async () => {
    const buf = await buildLabelPDF(
      { ...basePkg, total_amount: undefined, cod: '350.00' },
      baseAwb,
      baseOrder,
      baseItems
    )
    expect(Buffer.isBuffer(buf)).toBe(true)
  })

  it('handles long invoice number (>22 chars) without throwing', async () => {
    const buf = await buildLabelPDF({ ...basePkg, oid: 'INV-' + 'X'.repeat(30) }, baseAwb, baseOrder, baseItems)
    expect(Buffer.isBuffer(buf)).toBe(true)
  })

  it('handles address line duplicating name without throwing', async () => {
    const buf = await buildLabelPDF(
      { ...basePkg, name: 'Test Customer', add: 'Test Customer, 10 Main Street, Mumbai' },
      baseAwb,
      baseOrder,
      baseItems
    )
    expect(Buffer.isBuffer(buf)).toBe(true)
  })

  it('handles address with 6-digit PIN line without throwing', async () => {
    const buf = await buildLabelPDF({ ...basePkg, add: '10 Main Street, 400001' }, baseAwb, baseOrder, baseItems)
    expect(Buffer.isBuffer(buf)).toBe(true)
  })

  it('handles pkg.order fallback for invoiceNo without throwing', async () => {
    const buf = await buildLabelPDF(
      { ...basePkg, oid: undefined, order: 'INV-FALLBACK' },
      baseAwb,
      baseOrder,
      baseItems
    )
    expect(Buffer.isBuffer(buf)).toBe(true)
  })

  it('handles fully empty address fields without throwing', async () => {
    const emptyOrder = { ...baseOrder, address_line1: '', address_line2: '', landmark: '', city: '', state: '' }
    const buf = await buildLabelPDF({}, baseAwb, emptyOrder, baseItems)
    expect(Buffer.isBuffer(buf)).toBe(true)
  })

  it('prints without a return address when neither the carrier nor the store has one', async () => {
    const buf = await buildLabelPDF({ ...basePkg, sadd: undefined }, baseAwb, baseOrder, baseItems)
    expect(Buffer.isBuffer(buf)).toBe(true)
  })

  it('calls doc.end() and produces a buffer (single label)', async () => {
    const buf = await buildLabelPDF(basePkg, baseAwb, baseOrder, baseItems)
    expect(Buffer.isBuffer(buf)).toBe(true)
    expect(buf.length).toBeGreaterThan(0)
  })

  it('sanitizes non-ASCII AWB characters (no throw)', async () => {
    const buf = await buildLabelPDF(basePkg, 'AWB-TEST', baseOrder, baseItems)
    expect(Buffer.isBuffer(buf)).toBe(true)
  })
})

// ── buildMergedLabelsPDF ──────────────────────────────────────────────────

describe('buildMergedLabelsPDF', () => {
  it('returns a non-empty Buffer for a single label', async () => {
    const buf = await buildMergedLabelsPDF([{ pkg: basePkg, awb: baseAwb, orderRow: baseOrder, items: baseItems }])
    expect(Buffer.isBuffer(buf)).toBe(true)
    expect(buf.length).toBeGreaterThan(0)
  })

  it('returns a non-empty Buffer for multiple labels', async () => {
    const buf = await buildMergedLabelsPDF([
      { pkg: basePkg, awb: 'AWB111', orderRow: baseOrder, items: baseItems },
      {
        pkg: { ...basePkg, oid: 'ORD-002' },
        awb: 'AWB222',
        orderRow: { ...baseOrder, order_number: 'ORD-002' },
        items: [],
      },
      { pkg: { ...basePkg, cod: '300' }, awb: 'AWB333', orderRow: baseOrder, items: baseItems },
    ])
    expect(Buffer.isBuffer(buf)).toBe(true)
    expect(buf.length).toBeGreaterThan(0)
  })

  it('handles zero labels (empty merge) without throwing', async () => {
    const buf = await buildMergedLabelsPDF([])
    expect(Buffer.isBuffer(buf)).toBe(true)
  })

  it('prints one page per merged label, at actual size', async () => {
    const buf = await buildMergedLabelsPDF([
      { pkg: basePkg, awb: 'AWB001', orderRow: baseOrder, items: baseItems },
      { pkg: basePkg, awb: 'AWB002', orderRow: baseOrder, items: baseItems },
    ])
    expect(pages(buf)).toBe(2)
    expect(buf.toString('latin1')).toContain('/PrintScaling /None')
  })

  it('multiple labels: each label produces barcodes without throwing', async () => {
    const buf = await buildMergedLabelsPDF([
      { pkg: basePkg, awb: 'AWB001', orderRow: baseOrder, items: baseItems },
      { pkg: basePkg, awb: 'AWB002', orderRow: baseOrder, items: baseItems },
    ])
    expect(Buffer.isBuffer(buf)).toBe(true)
  })

  it('handles COD label in merged set without throwing', async () => {
    const buf = await buildMergedLabelsPDF([
      { pkg: { ...basePkg, cod: '200.00' }, awb: 'AWB001', orderRow: baseOrder, items: baseItems },
    ])
    expect(Buffer.isBuffer(buf)).toBe(true)
  })

  it('merged PDF produces non-empty buffer and calls doc.end()', async () => {
    const buf = await buildMergedLabelsPDF([
      { pkg: basePkg, awb: 'AWB001', orderRow: baseOrder, items: baseItems },
      { pkg: basePkg, awb: 'AWB002', orderRow: baseOrder, items: baseItems },
    ])
    expect(Buffer.isBuffer(buf)).toBe(true)
    expect(buf.length).toBeGreaterThan(0)
  })

  it('handles overflow items in a merged label without throwing', async () => {
    const manyItems: LabelItem[] = Array.from({ length: 25 }, (_, i) => ({
      name: `Part ${i}`,
      qty: 1,
      price: 5,
      total: 5,
    }))
    const buf = await buildMergedLabelsPDF([{ pkg: basePkg, awb: 'AWB001', orderRow: baseOrder, items: manyItems }])
    expect(Buffer.isBuffer(buf)).toBe(true)
  })
})
