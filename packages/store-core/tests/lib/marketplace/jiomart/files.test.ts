import { describe, expect, it, vi } from 'vitest'
import ExcelJS from 'exceljs'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/google-ads/notify', () => ({ readSetting: vi.fn(async () => null), writeSettings: vi.fn(async () => {}) }))

import { readSheet } from '@/lib/marketplace/sheet'
import { jiomartAdapter } from '@/lib/marketplace/jiomart/adapter'
import { orderReportEvents, orderReportProblems, suggestOrderReportColumns } from '@/lib/marketplace/jiomart/order-report'
import { jiomartPayoutLines, suggestJiomartPayoutColumns } from '@/lib/marketplace/jiomart/payout-file'
import { fillJiomartFile, jiomartFileProblems, suggestJiomartFileColumns } from '@/lib/marketplace/jiomart/stock-file'

const REPORT_HEADERS =
  "Seller GSTIN,Order ID,Order Item ID,Type,Event Type,Event Sub Type,Order Status,HSN Code,Product Title/Description,Item Quantity,Order Shipped From (State),Customer's Delivery State,Final Invoice Amount,Taxable Value,IGST Rate,IGST Amount,CGST Rate,CGST Amount,SGST Rate,SGST Amount,Buyer Invoice ID,Buyer Invoice Date,Buyer Invoice Amount,TCS Rate,TCS Amount,Total TCS Deducted,TDS 194O Rate,TDS 194O Amount"
const row = (o: Record<string, string>) =>
  REPORT_HEADERS.split(',')
    .map(h => o[h] ?? '')
    .map(v => (v.includes(',') ? `"${v}"` : v))
    .join(',')
const sale = { 'Seller GSTIN': '33ABCDE1234F1Z5', 'Order ID': 'JM-100', Type: 'Shipment', 'Event Type': 'Sale', 'Order Status': 'Delivered', 'HSN Code': '8467', "Customer's Delivery State": 'Karnataka', 'Buyer Invoice ID': 'JIO-INV-7', 'Buyer Invoice Date': '20-12-2026', 'TCS Rate': '0.5' }
const csv = (rows: Record<string, string>[]) => Buffer.from([REPORT_HEADERS, ...rows.map(row)].join('\n'))

const report = csv([
  { ...sale, 'Order Item ID': 'JM-100-1', 'Product Title/Description': 'Impact Drill', 'Item Quantity': '1', 'Final Invoice Amount': '2,499.00', 'Taxable Value': '2117.80', 'IGST Amount': '381.20', 'TCS Amount': '10.59' },
  { ...sale, 'Order Item ID': 'JM-100-2', 'Product Title/Description': 'Drill bits', 'Item Quantity': '3', 'Final Invoice Amount': '1000.01', 'Taxable Value': '847.47', 'IGST Amount': '152.54', 'TCS Amount': '4.24' },
  { ...sale, 'Order Item ID': 'JM-100-2', 'Event Type': 'Return', 'Order Status': 'Returned', 'Item Quantity': '1', 'Final Invoice Amount': '-333.34', 'Buyer Invoice ID': 'JIO-CN-7' },
  { ...sale, 'Order ID': 'JM-200', 'Order Item ID': 'JM-200-1', 'Order Status': 'Lost in space', 'Final Invoice Amount': '99' },
])

describe('JioMart Order & Return Report', () => {
  const sheet = readSheet(report)
  const mapping = { ...suggestOrderReportColumns(sheet.headers), sku: null }
  const known = new Map([
    ['JM-100-1', { sku: 'DRILL-500' }],
    ['JM-100-2', { sku: 'BITS-3' }],
  ])

  it('maps the documented columns by their headers', () => {
    expect(mapping).toMatchObject({ order_id: 'Order ID', line_id: 'Order Item ID', amount: 'Final Invoice Amount', invoice_no: 'Buyer Invoice ID', to_state: "Customer's Delivery State", tcs: 'Total TCS Deducted' })
    expect(orderReportProblems(mapping, sheet.headers)).toEqual([])
  })

  it('makes the order and, apart, its return; names an unknown status', () => {
    const { events, errors } = orderReportEvents(sheet, mapping, known)
    expect(errors).toEqual(['Row 5 (order JM-200): unknown status "Lost in space". The order is left out until the status is known.'])
    const a = jiomartAdapter({ mode: 'live', fields: { connect_via: 'files' } })
    const [sold, back] = events
    const order = a.normalize(sold)!
    // The return row is not a sale and not the order's state: the order stays as sold.
    expect(order).toMatchObject({ externalOrderId: 'JM-100', status: 'delivered', total: 3499.01, invoiceRef: 'JIO-INV-7', shipping: { state: 'Karnataka' } })
    expect(order.lines).toEqual([
      expect.objectContaining({ lineId: 'JM-100-1', sku: 'DRILL-500', quantity: 1, unitPrice: 2499, unitTax: 381.2 }),
      expect.objectContaining({ lineId: 'JM-100-2', sku: 'BITS-3', quantity: 3, unitPrice: 333.34, unitTax: 50.85 }),
    ])
    expect(back).toMatchObject({ type: 'report-return', externalOrderId: 'JM-100' })
    expect(back.payload).toEqual({ orderId: 'JM-100', returnId: 'JM-100-R-JIO-CN-7', type: 'customer', status: 'received', pieces: { 'JM-100-2': 1 }, refundAmount: 333.34, creditNote: 'JIO-CN-7' })
  })

  it('the same report twice gives the same events', () => {
    const one = orderReportEvents(sheet, mapping, known).events.map(e => e.key)
    const two = orderReportEvents(readSheet(report), mapping, known).events.map(e => e.key)
    expect(two).toEqual(one)
  })

  it('without a SKU it says what to do, and leaves the order out', () => {
    const { events, errors } = orderReportEvents(sheet, mapping)
    expect(events.map(e => e.externalOrderId)).toEqual([])
    expect(errors[0]).toBe('Row 2 (order JM-100): no SKU for item JM-100-1. Map the SKU column, or bring this order in through Konnect.')
  })
})

describe('JioMart payout file', () => {
  it('adds up to the paisa with the column map the owner set', () => {
    const file = Buffer.from(
      [
        'Disbursement Ref,Disbursement Date,Order ID,Order Item ID,Transaction Type,Sale Amount,Commission,Shipping Fee,Total TCS Deducted,Disbursement Amount',
        'UTR-1,24-12-2026,JM-100,JM-100-1,Sale,2499.00,249.90,60.00,10.59,2178.51',
        'UTR-1,24-12-2026,JM-100,JM-100-2,Sale,1000.01,100.00,30.00,4.24,865.77',
        'UTR-1,24-12-2026,JM-100,JM-100-2,Return,-333.34,-33.33,0,-1.41,-298.60',
        'Total,,,,,,,,,2745.68',
      ].join('\n')
    )
    const sheet = readSheet(file)
    const mapping = suggestJiomartPayoutColumns(sheet.headers)
    expect(mapping).toMatchObject({ settlement_ref: 'Disbursement Ref', settled_on: 'Disbursement Date', net: 'Disbursement Amount', tax_withheld: 'Total TCS Deducted' })
    const { lines, payouts, errors } = jiomartPayoutLines(sheet, mapping, file)
    expect(errors).toEqual([])
    expect(lines.map(l => l.lineType)).toEqual(['sale', 'sale', 'refund'])
    expect(payouts).toHaveLength(1)
    expect(payouts[0]).toMatchObject({ ref: 'UTR-1', lines: 3, gross: 3499.01, refunds: 333.34, taxWithheld: 16.24, net: 2745.68 })
  })
})

describe('JioMart price and stock file', () => {
  async function download(): Promise<Buffer> {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Inventory')
    ws.getRow(1).values = ['Seller SKU ID', 'Product Name', 'Location ID', 'MRP', 'Offer Price', 'Stock', 'Mystery Column']
    ws.getRow(2).values = ['DRILL-500', 'Impact Drill', 'LOC-1', 3299, 2999, 0, 'x']
    ws.getRow(3).values = ['BITS-3', 'Drill bits', 'LOC-1', 300, 280, 5, 'y']
    ws.getRow(4).values = ['DRILL-500', 'Impact Drill', 'LOC-2', 3299, 2999, 0, 'z']
    ws.getRow(5).values = ['OTHER', 'Not ours', 'LOC-1', 100, 90, 1, '']
    return Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer)
  }

  it('fills our stock and price for the first location, keeps a price above the MRP out, and never invents columns', async () => {
    const buf = await download()
    const headers = ['Seller SKU ID', 'Product Name', 'Location ID', 'MRP', 'Offer Price', 'Stock', 'Mystery Column']
    const guess = suggestJiomartFileColumns(headers)
    expect(guess).toEqual({ sku: 'Seller SKU ID', quantity: 'Stock', mrp: 'MRP', location: 'Location ID' })
    const mapping = { ...guess, price: 'Offer Price' }
    expect(jiomartFileProblems({ sku: 'Nope' }, headers)).toEqual(['Pick the SKU column.', 'Pick the stock or the selling price column.'])
    const units = new Map([
      ['drill-500', { quantity: 7.9, price: 2499.5 }],
      ['bits-3', { quantity: 2, price: 350 }],
    ])
    const out = await fillJiomartFile(buf, mapping, units, 'LOC-1')
    expect(out).toMatchObject({ rows: 3, filled: 2, unmatched: 1, aboveMrp: ['BITS-3'] })
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(out.buffer as any)
    const ws = wb.getWorksheet('Inventory')!
    expect([ws.getRow(2).getCell(5).value, ws.getRow(2).getCell(6).value]).toEqual([2499.5, 7])
    expect([ws.getRow(3).getCell(5).value, ws.getRow(3).getCell(6).value]).toEqual([280, 2])
    expect(ws.getRow(4).getCell(6).value).toBe(0)
  })

  it('with files and no location set, the first location in the file gets the stock and the others 0', async () => {
    const mapping = { sku: 'Seller SKU ID', quantity: 'Stock', location: 'Location ID' }
    const out = await fillJiomartFile(await download(), mapping, new Map([['drill-500', { quantity: 10, price: null }]]), null)
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(out.buffer as any)
    const ws = wb.getWorksheet('Inventory')!
    expect([ws.getRow(2).getCell(6).value, ws.getRow(4).getCell(6).value]).toEqual([10, 0])
  })
})
