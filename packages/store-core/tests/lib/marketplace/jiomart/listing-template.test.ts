import { describe, expect, it, vi } from 'vitest'
import ExcelJS from 'exceljs'
import * as XLSX from 'xlsx'

vi.mock('@/lib/google-ads/notify', () => ({ readSetting: vi.fn(async () => null), writeSettings: vi.fn(async () => {}) }))

import { fillTemplate, readTemplate } from '@/lib/marketplace/catalog-export'
import type { SellableUnit } from '@/lib/marketplace/catalog-load'
import { jiomartListingProblems, readJiomartQcLog, suggestJiomartColumns } from '@/lib/marketplace/jiomart/listing-template'

const HEADERS = ['Seller SKU ID*', 'Product Title*', 'Brand*', 'EAN*', 'HSN Code*', 'MRP*', 'Selling Price*', 'Image URL 1*', 'BIS Registration Number', 'Flux Rating', 'Warranty']

// Shaped like a JioMart category file: a title row, headers with required ones marked *, an empty data area.
async function template(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Power Tools')
  ws.getCell('A1').value = 'JioMart bulk upload - Power Tools'
  ws.getRow(2).values = HEADERS
  return Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer)
}

function unit(over: Partial<SellableUnit> = {}): SellableUnit {
  return {
    key: 'p1:v1:-',
    level: 'variant',
    productId: 'p1',
    variantId: 'v1',
    subVariantId: null,
    name: 'Impact Drill 500W',
    brandId: null,
    brandBlocked: false,
    listed: true,
    variantName: null,
    subVariantName: null,
    ourSku: 'DRILL-500',
    size: null,
    colour: null,
    brand: 'Torq',
    category: 'Power Tools',
    description: 'Drill',
    shortDescription: null,
    material: null,
    hsn: '8467',
    gstRate: 18,
    gtin: '8901234567890',
    price: 2499,
    mrp: 3299,
    quantity: 4,
    stockStatus: 'In Stock',
    weightGrams: 1800,
    lengthCm: null,
    breadthCm: null,
    heightCm: null,
    attributes: { bis_number: 'R-41000000' },
    details: { warranty_months: '12' },
    images: ['https://img.test/drill.jpg'],
    listing: null,
    ...over,
  }
}

describe('JioMart category file', () => {
  it('guesses the usual columns and leaves unknown ones to the owner', async () => {
    const [sheet] = await readTemplate(await template())
    expect(sheet.required).toEqual(HEADERS.filter(h => h.endsWith('*')))
    const { columns, unknown } = suggestJiomartColumns(sheet.headers, ['bis_number'])
    expect(columns['Seller SKU ID*']).toEqual({ field: 'marketplace_sku' })
    expect(columns['Product Title*']).toEqual({ field: 'name' })
    expect(columns['EAN*']).toEqual({ field: 'gtin' })
    expect(columns['Selling Price*']).toEqual({ field: 'price' })
    expect(columns['Image URL 1*']).toEqual({ field: 'image_1' })
    expect(columns['BIS Registration Number']).toEqual({ field: 'attr:bis_number' })
    expect(columns['Warranty']).toEqual({ field: 'warranty' })
    expect(unknown).toEqual(['Flux Rating'])
  })

  it('names every product’s missing fields before the download', async () => {
    const [sheet] = await readTemplate(await template())
    const { columns } = suggestJiomartColumns(sheet.headers, ['bis_number'])
    const mapping = { columns, required: sheet.required }
    const units = [
      unit(),
      unit({ key: 'p2', ourSku: 'SAW-1', name: 'Jigsaw', gtin: '12345', hsn: null, images: [] }),
      unit({ key: 'p3', ourSku: 'TAP-1', name: 'Tapper', price: 4000, mrp: 3000, brandBlocked: true }),
    ]
    expect(jiomartListingProblems(units, mapping)).toEqual([
      { key: 'p2', sku: 'SAW-1', name: 'Jigsaw', problems: ['HSN Code is empty.', 'The EAN must have 13 digits.', 'Add at least one picture (at least 1000 × 1000 pixels).'] },
      { key: 'p3', sku: 'TAP-1', name: 'Tapper', problems: ['The brand Torq is not approved for JioMart yet.', 'The selling price is above the MRP.'] },
    ])
  })

  it('fills the portal’s own file for the chosen products, pictures as addresses', async () => {
    const buf = await template()
    const [sheet] = await readTemplate(buf)
    const { columns } = suggestJiomartColumns(sheet.headers, ['bis_number'])
    const out = await fillTemplate(buf, [unit()], { sheet: sheet.name, headerRow: sheet.headerRow, dataStartRow: sheet.dataStartRow, columns })
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(out.buffer as any)
    const row = wb.getWorksheet('Power Tools')!.getRow(sheet.dataStartRow)
    expect(row.getCell(1).value).toBe('DRILL-500')
    expect(row.getCell(4).value).toBe('8901234567890')
    expect(row.getCell(7).value).toBe(2499)
    expect(row.getCell(8).value).toBe('https://img.test/drill.jpg')
    expect(row.getCell(9).value).toBe('R-41000000')
    expect(row.getCell(10).value).toBeNull()
  })

  it('reads the rejected rows of the QC log back in', () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['Seller SKU ID', 'QC Status', 'QC Remarks'],
      ['DRILL-500', 'Passed', ''],
      ['SAW-1', 'Rejected', 'Image below 1000 px'],
      ['SAW-1', 'Rejected', 'EAN invalid'],
      ['TAP-1', 'Rejected', ''],
      ['LIVE-1', 'Active', ''],
      ['WAIT-1', 'In review', ''],
      ['OK-1', 'QC Passed', ''],
      ['BAD-1', 'QC Failed', 'Blurred image'],
      ['NO-1', 'Not Approved', 'Brand not approved'],
    ])
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'QC Log')
    const res = readJiomartQcLog(Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })))
    expect(res.rejected).toEqual([
      { sku: 'SAW-1', reasons: ['Image below 1000 px', 'EAN invalid'] },
      { sku: 'TAP-1', reasons: ['Rejected without a reason; open the row on the seller portal.'] },
      { sku: 'BAD-1', reasons: ['Blurred image'] },
      { sku: 'NO-1', reasons: ['Brand not approved'] },
    ])
  })
})
