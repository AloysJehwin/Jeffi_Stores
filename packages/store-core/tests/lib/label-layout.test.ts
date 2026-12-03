import { describe, it, expect } from 'vitest'
import { code128Symbols, code128Widths } from '@/lib/documents/label-codes'
import { DOT_PT, barModuleDots, barcodeFits, labelPrice, layoutLabel, type LabelLayout } from '@/lib/documents/label-layout'
import { productContent, shelfContent } from '@/lib/documents/label-content'
import { LABEL_SIZES, SHEET_STOCK } from '@/lib/documents/label-sizes'

describe('Code 128', () => {
  it('uses subset C for digits and B otherwise, with the mod 103 check symbol', () => {
    expect(code128Symbols('1234')).toEqual([105, 12, 34, 82, 106])
    expect(code128Symbols('A')).toEqual([104, 33, 34, 106])
    expect(code128Widths('A')!.reduce((a, b) => a + b, 0)).toBe(46)
  })

  it('encodes nothing for empty, missing or non-ASCII values', () => {
    expect(code128Symbols('')).toBeNull()
    expect(code128Symbols(undefined as any)).toBeNull()
    expect(code128Symbols('₹5')).toBeNull()
  })
})

describe('barcode fit', () => {
  it('keeps whole dot modules of 2 to 5 with 10 modules of quiet zone each side', () => {
    expect(barModuleDots(90, 240, 12)).toBe(2)
    expect(barModuleDots(101, 240, 12)).toBe(0)
    expect(barModuleDots(46, 800, 12)).toBe(5)
  })

  it('knows which values a label width can carry', () => {
    expect(barcodeFits('HB-M6', 30, 20)).toBe(true)
    expect(barcodeFits('SH-001', 30, 20)).toBe(false)
    expect(barcodeFits('SH-001', 50, 30)).toBe(true)
    expect(barcodeFits('', 50, 30)).toBe(false)
  })
})

describe('labelPrice', () => {
  it('treats the base price and MRP as GST inclusive', () => {
    expect(labelPrice({ mrp: 200, base_price: 118, price_ex_gst: 100, gst_percentage: 18 })).toEqual({ price: 118, mrp: 200, exGst: 100 })
    expect(labelPrice({ base_price: 20, price_ex_gst: null, gst_percentage: 18 })).toEqual({ price: 20, mrp: null, exGst: 16.95 })
    expect(labelPrice({ price_ex_gst: 100, gst_percentage: 18 })).toEqual({ price: 118, mrp: null, exGst: 100 })
  })

  it('drops an MRP below the price and returns nothing without a price', () => {
    expect(labelPrice({ mrp: 15, base_price: 20, gst_percentage: 0 })).toEqual({ price: 20, mrp: null, exGst: null })
    expect(labelPrice({})).toBeNull()
  })
})

const longName = 'Heavy Duty Industrial Grade Stainless Steel Countersunk Socket Head Cap Screw with Nylon Insert Lock Nut'
const longSku = 'SKU-HDIG-SSCSHCS-M12X150-A480-250PK'
const product = {
  name: 'Stainless Steel Hex Head Bolt M8',
  variant_name: 'M8 x 40 mm',
  sku: 'SSHB-M8-40-A2',
  brand_name: 'Unbrako',
  mrp: 25,
  base_price: 20,
  price_ex_gst: 16.95,
  gst_percentage: 18,
}
const actionUrl =
  'https://yourstore.example.in/admin/dashboard?scan_pid=6f1c9a52-6a0e-4c6b-9a1e-2d7a1f0b9c11&scan_vid=0b2d4c8e-1f3a-4b5c-8d9e-7a6b5c4d3e2f'
const contents = [
  productContent(product),
  productContent({ ...product, name: longName, sku: longSku, flammable: true, hazardous: true, fragile: true }),
  productContent({ ...product, showPrice: false }),
  productContent({ ...product, codes: 'qr' }),
  productContent({ ...product, sku: 'HB-M6', codes: 'barcode' }),
  productContent({ ...product, qrUrl: actionUrl }),
  shelfContent({ displayCode: 'A-01-03', warehouseName: 'Main Warehouse', productName: longName, sku: 'S1' }),
]

type Box = { x0: number; x1: number; y0: number; y1: number }
const overlap = (a: Box, b: Box) => a.x0 < b.x1 - 0.5 && b.x0 < a.x1 - 0.5 && a.y0 < b.y1 - 0.5 && b.y0 < a.y1 - 0.5

/** Everything that would stop a label printing cleanly or scanning. */
function faults(l: LabelLayout): string[] {
  const out: string[] = []
  const texts = l.ops.flatMap(op => {
    if (op.type !== 'text') return []
    const em = op.sizePt / DOT_PT
    return [{ text: op.text, x0: op.x, x1: op.x + op.w, y0: op.y - 0.72 * em, y1: op.y + 0.18 * em }]
  })
  if (!l.ops.length) out.push('blank')
  for (const op of l.ops) {
    const bottom = op.type === 'rect' ? op.y + op.h : op.y
    if (op.x < 0 || op.y < 0 || op.x + op.w > l.width + 0.5 || bottom > l.height + 0.5) out.push('outside the label')
  }
  texts.forEach((a, i) => {
    for (const b of texts.slice(i + 1)) if (overlap(a, b)) out.push(`"${a.text}" over "${b.text}"`)
  })
  const { barcode: bar, qr } = l
  if (bar) {
    const quiet = 10 * bar.moduleDots
    if (bar.moduleDots < 2) out.push('bars too thin')
    if (bar.x < quiet || l.width - bar.x - bar.widthDots < quiet) out.push('barcode quiet zone')
    const box = { x0: bar.x - quiet, x1: bar.x + bar.widthDots + quiet, y0: bar.y, y1: bar.y + bar.heightDots }
    for (const t of texts) if (overlap(t, box)) out.push(`"${t.text}" in the barcode`)
  }
  if (qr) {
    const quiet = qr.quietDots
    if (qr.moduleDots < 2 || quiet < 4 * qr.moduleDots) out.push('QR too small')
    const box = { x0: qr.x - quiet, x1: qr.x + qr.sizeDots + quiet, y0: qr.y - quiet, y1: qr.y + qr.sizeDots + quiet }
    if (box.x0 < 0 || box.y0 < 0 || box.x1 > l.width || box.y1 > l.height) out.push('QR quiet zone off the label')
    for (const t of texts) if (overlap(t, box)) out.push(`"${t.text}" in the QR quiet zone`)
    if (bar && overlap({ x0: bar.x, x1: bar.x + bar.widthDots, y0: bar.y, y1: bar.y + bar.heightDots }, box)) {
      out.push('bars in the QR quiet zone')
    }
  }
  return out
}

describe('layoutLabel', () => {
  const shapes = LABEL_SIZES.flatMap(spec => {
    const stock = SHEET_STOCK[spec.size]
    return [
      { name: `${spec.size} roll`, w: spec.widthMm, h: spec.heightMm, padMm: undefined as number | undefined },
      { name: `${spec.size} sheet`, w: stock.labelW, h: stock.labelH, padMm: stock.pad },
    ]
  })

  it.each(shapes)('keeps text and codes apart and scannable on $name', { timeout: 30_000 }, ({ w, h, padMm }) => {
    for (const content of contents) expect(faults(layoutLabel(content, w, h, { padMm }))).toEqual([])
  })

  it('gives the QR the space the text leaves blank, keeping the bars 7 mm tall', () => {
    const l = layoutLabel(productContent(product), 60, 40)
    expect(l.qr?.moduleDots).toBe(5)
    expect(l.barcode?.heightDots).toBeGreaterThanOrEqual(56)
  })

  it('prints the QR and a note when the SKU is too long for bars', () => {
    const l = layoutLabel(productContent({ ...product, sku: longSku }), 30, 20)
    expect(l.barcode).toBeNull()
    expect(l.qr).not.toBeNull()
    expect(l.notes).toEqual(['barcode-omitted'])
  })

  it('swaps in a QR for a barcode-only label that cannot hold bars', () => {
    const l = layoutLabel(productContent({ ...product, sku: longSku, codes: 'barcode' }), 30, 20)
    expect(l.qr?.value).toBe(longSku)
    expect(l.notes).toEqual(['barcode-replaced'])
  })

  it('prints only the code that was asked for', () => {
    expect(layoutLabel(productContent({ ...product, codes: 'qr' }), 60, 40)).toMatchObject({ barcode: null, notes: [] })
    expect(layoutLabel(productContent({ ...product, codes: 'barcode' }), 60, 40).qr).toBeNull()
  })

  it('lays out a product with no SKU as text only', () => {
    const l = layoutLabel(productContent({ ...product, sku: null as any }), 60, 40)
    expect(l).toMatchObject({ barcode: null, qr: null, notes: [] })
    expect(l.ops.length).toBeGreaterThan(0)
  })

  it('keeps the brand on a wide label without a price', () => {
    const l = layoutLabel(productContent({ ...product, showPrice: false }), 80, 20)
    expect(l.ops.some(op => op.type === 'text' && op.text === 'Unbrako')).toBe(true)
  })
})
