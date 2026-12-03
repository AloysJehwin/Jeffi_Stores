import { eventKey } from './adapter'
import { AJIO_MAP } from './ajio'
import { statusFrom } from './mapping'
import { cellText, parseAmount, parseDate, suggestColumns, type SheetData } from './sheet'

// AJIO Seller Central reports (dropship orders, shipments, returns) turned into records of the
// AJIO_MAP.push shape, so they go through the same ingest as a push. Column names and status values
// are unconfirmed: the owner maps the columns, and rows with an unknown status are skipped and listed.

export const AJIO_REPORT_KINDS = ['orders', 'shipments', 'returns'] as const
export type AjioReportKind = (typeof AJIO_REPORT_KINDS)[number]

const COLUMNS = {
  order_id: { label: 'Order number', synonyms: ['cust order no', 'customer order no', 'cust order number', 'order id', 'order no', 'order number'] },
  line_id: { label: 'Order line id', synonyms: ['order line id', 'order item id', 'line id'] },
  sku: { label: 'Seller SKU', synonyms: ['seller sku', 'seller sku code', 'sku', 'sku code', 'ean', 'jiocode'] },
  quantity: { label: 'Quantity', synonyms: ['order qty', 'return qty', 'quantity', 'qty'] },
  price: { label: 'Selling price per unit', synonyms: ['selling price', 'unit selling price', 'unit price'] },
  status: { label: 'Status', synonyms: ['order status', 'cust order status', 'shipment status', 'status'] },
  order_date: { label: 'Order date', synonyms: ['cust order date', 'order date'] },
  dispatch_by: { label: 'Dispatch by', synonyms: ['estimated dispatch date', 'dispatch by', 'sla date'] },
  mrp: { label: 'MRP', synonyms: ['mrp'] },
  size: { label: 'Size', synonyms: ['size'] },
  colour: { label: 'Colour', synonyms: ['color', 'colour'] },
  title: { label: 'Product name', synonyms: ['product name', 'product description', 'style name'] },
  city: { label: 'Ship-to city', synonyms: ['ship city', 'city'] },
  state: { label: 'Ship-to state', synonyms: ['ship state', 'state'] },
  pincode: { label: 'Ship-to PIN', synonyms: ['pincode', 'pin code'] },
  shipment_id: { label: 'Shipment id', synonyms: ['shipment id', 'shipment no', 'fwd shipment no', 'packet id'] },
  awb: { label: 'AWB number', synonyms: ['awb', 'awb no', 'awb number', 'fwd awb', 'tracking number', 'return awb'] },
  courier: { label: 'Courier', synonyms: ['carrier', 'carrier name', 'courier', 'courier name', 'logistics partner'] },
  ship_date: { label: 'Shipment date', synonyms: ['fwd shipment date', 'shipment date', 'ship date'] },
  return_id: { label: 'Return id', synonyms: ['return id', 'return no', 'return order no', 'rtv no'] },
  return_type: { label: 'Return type', synonyms: ['return type'] },
  return_status: { label: 'Return status', synonyms: ['return status', 'rtv status', 'status'] },
  reason: { label: 'Return reason', synonyms: ['return reason', 'reason'] },
  return_date: { label: 'Return date', synonyms: ['return date', 'return created date', 'rtv date'] },
  po_number: { label: 'PO number', synonyms: ['po number', 'po no'] },
  po_date: { label: 'PO date', synonyms: ['po date'] },
  po_amount: { label: 'PO value', synonyms: ['po value', 'po amount'] },
  // Only the invoice to AJIO (B2B): a bare "invoice no" column may be the buyer's B2C invoice.
  invoice_no: { label: 'Your invoice number to AJIO (B2B)', synonyms: ['b2b invoice no', 'b2b invoice number', 'supplier invoice no', 'supplier invoice number'] },
  invoice_date: { label: 'Your invoice date to AJIO (B2B)', synonyms: ['b2b invoice date', 'supplier invoice date'] },
} as const
type Column = keyof typeof COLUMNS

const BY_KIND: Record<AjioReportKind, Column[]> = {
  orders: ['order_id', 'sku', 'quantity', 'price', 'line_id', 'status', 'order_date', 'dispatch_by', 'mrp', 'size', 'colour', 'title', 'city', 'state', 'pincode', 'shipment_id', 'awb', 'courier', 'po_number', 'po_date', 'po_amount', 'invoice_no', 'invoice_date'],
  shipments: ['order_id', 'status', 'ship_date', 'shipment_id', 'awb', 'courier'],
  returns: ['order_id', 'return_id', 'sku', 'quantity', 'return_type', 'return_status', 'reason', 'return_date', 'awb'],
}
const REQUIRED: Record<AjioReportKind, Column[]> = { orders: ['order_id', 'sku', 'price'], shipments: ['order_id'], returns: ['order_id'] }

export type AjioMapping = Record<string, string | null | undefined>

export const ajioReportFields = (kind: AjioReportKind) => BY_KIND[kind].map(key => ({ key, label: COLUMNS[key].label, required: REQUIRED[kind].includes(key) }))

export function suggestAjioColumns(kind: AjioReportKind, headers: string[]): AjioMapping {
  const synonyms = Object.fromEntries(BY_KIND[kind].map(k => [k, [...COLUMNS[k].synonyms]])) as Record<string, string[]>
  return suggestColumns(headers, synonyms)
}

export function ajioMappingProblems(kind: AjioReportKind, mapping: AjioMapping, headers: string[]): string[] {
  const unmapped = REQUIRED[kind].filter(k => !mapping[k]).map(k => `Map the ${COLUMNS[k].label} column.`)
  const gone = BY_KIND[kind].filter(k => mapping[k] && !headers.includes(mapping[k]!)).map(k => `This file has no "${mapping[k]}" column.`)
  return [...unmapped, ...gone]
}

/** An order already imported, per line: what shipments and returns rows are matched against. */
export interface KnownLine {
  lineId: string
  sku: string | null
  units: number
  unitPrice: number
}

type Row = Record<string, unknown>
type Rec = Record<string, unknown>

const clean = (o: Rec): Rec => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== ''))
/** The event key is the record's content, so an unchanged row is skipped and a changed one re-applies. */
const keyed = (kind: AjioReportKind, rec: Rec): Rec => ({ eventId: eventKey('ajio-file', kind, JSON.stringify(rec)), eventType: `report.${kind}`, ...rec })
const noon = (day: string | null) => (day ? `${day}T12:00:00+05:30` : null)

function reader(mapping: AjioMapping) {
  const cell = (row: Row, k: Column) => (mapping[k] ? row[mapping[k]!] : null)
  return {
    text: (row: Row, k: Column) => cellText(cell(row, k)),
    amount: (row: Row, k: Column) => parseAmount(cell(row, k)),
    day: (row: Row, k: Column) => parseDate(cell(row, k)),
  }
}

export function reportOrderIds(sheet: SheetData, mapping: AjioMapping): string[] {
  const read = reader(mapping)
  return [...new Set(sheet.rows.map(r => read.text(r, 'order_id')).filter((v): v is string => !!v))]
}

export interface ReportRecords {
  records: Rec[]
  errors: string[]
}

const badStatus = (status: string | null) => !!status && !statusFrom(AJIO_MAP.push.statuses, status)
const notImported = (orderId: string) => `Order ${orderId} is not imported yet: import the order report first.`

function orderRecords(sheet: SheetData, mapping: AjioMapping): ReportRecords {
  const read = reader(mapping)
  const orders = new Map<string, { head: Rec; lines: Map<string, Rec> }>()
  // One bad row would import an order with a line missing, so its whole order is skipped.
  const bad = new Set<string>()
  const errors: string[] = []
  sheet.rows.forEach((row, i) => {
    const orderId = read.text(row, 'order_id')
    if (!orderId) return void errors.push(`Row ${i + 1}: no order number.`)
    const sku = read.text(row, 'sku')
    const price = read.amount(row, 'price')
    const status = read.text(row, 'status')
    const problem = !sku ? 'no SKU' : price == null || price <= 0 ? 'no selling price' : badStatus(status) ? `unknown status "${status}"` : null
    if (problem) {
      bad.add(orderId)
      return void errors.push(`Row ${i + 1} (order ${orderId}): ${problem}.`)
    }
    const order = orders.get(orderId) ?? { head: {}, lines: new Map<string, Rec>() }
    orders.set(orderId, order)
    const dispatchBy = read.day(row, 'dispatch_by')
    order.head = {
      ...clean({
        orderDate: read.day(row, 'order_date'),
        dispatchBy: dispatchBy ? `${dispatchBy}T23:59:00+05:30` : null,
        city: read.text(row, 'city'),
        state: read.text(row, 'state'),
        pincode: read.text(row, 'pincode'),
        shipmentId: read.text(row, 'shipment_id'),
        awbNumber: read.text(row, 'awb'),
        courierName: read.text(row, 'courier'),
        poNumber: read.text(row, 'po_number'),
        poDate: read.day(row, 'po_date'),
        poAmount: read.amount(row, 'po_amount'),
        supplierInvoiceNumber: read.text(row, 'invoice_no'),
        supplierInvoiceDate: read.day(row, 'invoice_date'),
      }),
      ...order.head,
    }
    const lineId = read.text(row, 'line_id') ?? sku!
    const quantity = Math.max(1, Math.round(read.amount(row, 'quantity') ?? 1))
    const line = order.lines.get(lineId)
    if (line) line.quantity = Number(line.quantity) + quantity
    else
      order.lines.set(
        lineId,
        clean({ lineId, sellerSku: sku, quantity, sellingPrice: price, mrp: read.amount(row, 'mrp'), size: read.text(row, 'size'), color: read.text(row, 'colour'), productName: read.text(row, 'title'), status: status ?? 'CREATED' })
      )
  })
  const records = [...orders].filter(([id]) => !bad.has(id)).map(([orderId, o]) => keyed('orders', { orderId, ...o.head, items: [...o.lines.values()] }))
  return { records, errors }
}

function shipmentRecords(sheet: SheetData, mapping: AjioMapping, known: Map<string, KnownLine[]>): ReportRecords {
  const read = reader(mapping)
  const records = new Map<string, Rec>()
  const errors: string[] = []
  sheet.rows.forEach((row, i) => {
    const orderId = read.text(row, 'order_id')
    if (!orderId) return void errors.push(`Row ${i + 1}: no order number.`)
    if (!known.has(orderId)) return void errors.push(`Row ${i + 1}: ${notImported(orderId)}`)
    const status = read.text(row, 'status')
    if (badStatus(status)) return void errors.push(`Row ${i + 1} (order ${orderId}): unknown status "${status}".`)
    const rec = keyed(
      'shipments',
      clean({ orderId, orderStatus: status ?? 'SHIPPED', eventTime: noon(read.day(row, 'ship_date')), shipmentId: read.text(row, 'shipment_id'), awbNumber: read.text(row, 'awb'), courierName: read.text(row, 'courier') })
    )
    records.set(String(rec.eventId), rec)
  })
  return { records: [...records.values()], errors }
}

function returnRecords(sheet: SheetData, mapping: AjioMapping, known: Map<string, KnownLine[]>): ReportRecords {
  const read = reader(mapping)
  const returns = new Map<string, { orderId: string; returnId: string; head: Rec; skus: Map<string, number> }>()
  const errors: string[] = []
  sheet.rows.forEach((row, i) => {
    const orderId = read.text(row, 'order_id')
    if (!orderId) return void errors.push(`Row ${i + 1}: no order number.`)
    if (!known.has(orderId)) return void errors.push(`Row ${i + 1}: ${notImported(orderId)}`)
    const returnId = read.text(row, 'return_id') ?? `RTV-${orderId}`
    const key = `${orderId}\u001f${returnId}`
    const ret = returns.get(key) ?? { orderId, returnId, head: {}, skus: new Map<string, number>() }
    returns.set(key, ret)
    ret.head = {
      ...clean({
        returnType: read.text(row, 'return_type'),
        returnStatus: read.text(row, 'return_status'),
        returnReason: read.text(row, 'reason'),
        returnAwbNumber: read.text(row, 'awb'),
        eventTime: noon(read.day(row, 'return_date')),
      }),
      ...ret.head,
    }
    const sku = read.text(row, 'sku')
    if (sku) ret.skus.set(sku, (ret.skus.get(sku) ?? 0) + Math.max(1, Math.round(read.amount(row, 'quantity') ?? 1)))
  })
  const records: Rec[] = []
  for (const { orderId, returnId, head, skus } of returns.values()) {
    const lines: (KnownLine & { returned: number })[] = []
    let unknownSku: string | null = null
    for (const [sku, returned] of skus) {
      const line = known.get(orderId)!.find(l => l.sku?.toLowerCase() === sku.toLowerCase())
      if (line) lines.push({ ...line, returned })
      else unknownSku = sku
    }
    if (unknownSku) {
      errors.push(`Order ${orderId}: it has no item with SKU ${unknownSku}.`)
      continue
    }
    // Part of a line can't be named, so mark it as partial: QC then never restocks the whole line.
    const partialLine = lines.some(l => l.returned < l.units)
    records.push(
      keyed(
        'returns',
        clean({
          orderId,
          orderStatus: 'RETURNED',
          returnId,
          ...head,
          returnLineIds: lines.map(l => (partialLine ? `${l.lineId}:part` : l.lineId)),
          items: partialLine ? [] : lines.map(l => ({ lineId: l.lineId, sellerSku: l.sku, quantity: l.units, sellingPrice: l.unitPrice, status: 'RETURNED' })),
        })
      )
    )
  }
  return { records, errors }
}

export function ajioReportRecords(kind: AjioReportKind, sheet: SheetData, mapping: AjioMapping, known: Map<string, KnownLine[]> = new Map()): ReportRecords {
  if (kind === 'orders') return orderRecords(sheet, mapping)
  return kind === 'shipments' ? shipmentRecords(sheet, mapping, known) : returnRecords(sheet, mapping, known)
}
