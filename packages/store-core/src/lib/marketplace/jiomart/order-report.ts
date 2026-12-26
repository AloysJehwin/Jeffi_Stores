import { eventKey, type PushEvent } from '../adapter'
import { cellText, parseAmount, parseDate, suggestColumns, type SheetData } from '../sheet'
import { JIOMART_KONNECT_CODE } from './channel'

// JioMart's "Order & Return Report" (Reports › Order & Return Reports, CSV) turned into records of Konnect's
// order shape, so file orders and Konnect orders take one path (normalizeKonnectOrder) and one order is
// the same order either way. Columns as sellers' GST guides list them (3P); status words are not published,
// so the owner maps the columns and a row with an unknown status is skipped and named.

const COLUMNS = {
  order_id: { label: 'Order ID', synonyms: ['order id', 'order no', 'order number'] },
  line_id: { label: 'Order Item ID', synonyms: ['order item id', 'item id', 'order line id'] },
  sku: { label: 'Seller SKU', synonyms: ['seller sku', 'seller sku id', 'sku id', 'sku', 'article id'] },
  type: { label: 'Type', synonyms: ['type'] },
  event_type: { label: 'Event Type', synonyms: ['event type'] },
  event_sub_type: { label: 'Event Sub Type', synonyms: ['event sub type'] },
  status: { label: 'Order Status', synonyms: ['order status', 'status'] },
  hsn: { label: 'HSN Code', synonyms: ['hsn code', 'hsn'] },
  title: { label: 'Product Title/Description', synonyms: ['product title description', 'product title', 'product description'] },
  quantity: { label: 'Item Quantity', synonyms: ['item quantity', 'quantity', 'qty'] },
  from_state: { label: 'Order Shipped From (State)', synonyms: ['order shipped from state', 'shipped from state'] },
  to_state: { label: "Customer's Delivery State", synonyms: ['customers delivery state', 'customer delivery state', 'delivery state'] },
  amount: { label: 'Final Invoice Amount', synonyms: ['final invoice amount', 'invoice amount'] },
  taxable: { label: 'Taxable Value', synonyms: ['taxable value'] },
  igst: { label: 'IGST Amount', synonyms: ['igst amount'] },
  cgst: { label: 'CGST Amount', synonyms: ['cgst amount'] },
  sgst: { label: 'SGST Amount', synonyms: ['sgst amount', 'sgst utgst amount', 'utgst amount'] },
  invoice_no: { label: 'Buyer Invoice ID', synonyms: ['buyer invoice id', 'buyer invoice no', 'buyer invoice number'] },
  invoice_date: { label: 'Buyer Invoice Date', synonyms: ['buyer invoice date'] },
  tcs: { label: 'TCS Amount', synonyms: ['total tcs deducted', 'tcs amount'] },
  tds: { label: 'TDS 194O Amount', synonyms: ['tds 194o amount', 'tds amount'] },
} as const
export type OrderReportColumn = keyof typeof COLUMNS
export type OrderReportMapping = Partial<Record<OrderReportColumn, string | null>>

const REQUIRED: OrderReportColumn[] = ['order_id', 'line_id', 'amount']

export const ORDER_REPORT_FIELDS = (Object.keys(COLUMNS) as OrderReportColumn[]).map(key => ({ key, label: COLUMNS[key].label, required: REQUIRED.includes(key) }))

export function suggestOrderReportColumns(headers: string[]): OrderReportMapping {
  return suggestColumns(headers, Object.fromEntries(Object.entries(COLUMNS).map(([k, c]) => [k, [...c.synonyms]])) as Record<OrderReportColumn, string[]>)
}

export function orderReportProblems(mapping: OrderReportMapping, headers: string[]): string[] {
  const unmapped = REQUIRED.filter(k => !mapping[k]).map(k => `Map the ${COLUMNS[k].label} column.`)
  const gone = (Object.keys(mapping) as OrderReportColumn[]).filter(k => mapping[k] && !headers.includes(mapping[k]!)).map(k => `This file has no "${mapping[k]}" column.`)
  return [...unmapped, ...gone]
}

// Words the report may use, to Konnect's states. Unknown words are named, never guessed.
export const REPORT_STATUS: Record<string, string> = {
  CREATED: 'CREATED',
  NEW: 'CREATED',
  CONFIRMED: 'CONFIRMED',
  ACCEPTED: 'CONFIRMED',
  INVOICED: 'PROCESSING',
  PACKED: 'COMPLETED',
  READY_TO_SHIP: 'COMPLETED',
  SHIPPED: 'TRANSIT',
  DISPATCHED: 'TRANSIT',
  IN_TRANSIT: 'TRANSIT',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
  CANCELED: 'CANCELLED',
  RETURN_INITIATED: 'RETURN_PROCESSING',
  RETURN_REQUESTED: 'RETURN_PROCESSING',
  RETURN_IN_TRANSIT: 'RETURN_PROCESSING',
  RETURNED: 'RETURN_DELIVERED',
  RETURN_DELIVERED: 'RETURN_DELIVERED',
  RETURN_COMPLETED: 'CREDIT_NOTE_GENERATED',
  RTO: 'RTO_DELIVERED',
  RTO_DELIVERED: 'RTO_DELIVERED',
}
// When the row has no status word: what its event says.
const EVENT_STATE: [RegExp, string][] = [
  [/\brto\b/i, 'RTO_DELIVERED'],
  [/return|credit/i, 'RETURN_DELIVERED'],
  [/cancel/i, 'CANCELLED'],
  [/sale|shipment|forward|invoice/i, 'TRANSIT'],
]

const code = (s: string | null) => (s ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_')
const paise = (n: number) => Math.round(n * 100) / 100

/** A line already imported, by its Order Item ID: the SKU a report without a SKU column gives it. */
export interface KnownItem {
  sku: string
}

export interface OrderReportResult {
  events: PushEvent[]
  errors: string[]
}

type Rec = Record<string, any>

export function orderReportEvents(sheet: SheetData, mapping: OrderReportMapping, known: Map<string, KnownItem> = new Map()): OrderReportResult {
  const cell = (row: Rec, k: OrderReportColumn) => (mapping[k] ? row[mapping[k]!] : null)
  const text = (row: Rec, k: OrderReportColumn) => cellText(cell(row, k))
  const amount = (row: Rec, k: OrderReportColumn) => parseAmount(cell(row, k))
  const errors: string[] = []
  // One record per order and state: a sale row and its return row are two events of one order.
  const groups = new Map<string, { head: Rec; items: Map<string, Rec> }>()
  const bad = new Set<string>()

  sheet.rows.forEach((row, i) => {
    const n = i + 2
    const orderId = text(row, 'order_id')
    if (!orderId) return void errors.push(`Row ${n}: no Order ID.`)
    const lineId = text(row, 'line_id')
    if (!lineId) return void errors.push(`Row ${n} (order ${orderId}): no Order Item ID.`)
    const word = text(row, 'status')
    const event = [text(row, 'type'), text(row, 'event_type'), text(row, 'event_sub_type')].filter(Boolean).join(' ')
    const state = word ? REPORT_STATUS[code(word)] : EVENT_STATE.find(([re]) => re.test(event))?.[1]
    if (!state) {
      bad.add(orderId)
      return void errors.push(`Row ${n} (order ${orderId}): unknown status "${word ?? event}". The order is left out until the status is known.`)
    }
    const sku = text(row, 'sku') ?? known.get(lineId)?.sku ?? null
    if (!sku) {
      bad.add(orderId)
      return void errors.push(`Row ${n} (order ${orderId}): no SKU for item ${lineId}. Map the SKU column, or bring this order in through Konnect.`)
    }
    const total = amount(row, 'amount')
    if (total == null) {
      bad.add(orderId)
      return void errors.push(`Row ${n} (order ${orderId}): no Final Invoice Amount.`)
    }
    const key = `${orderId}\u001f${state}`
    const g = groups.get(key) ?? { head: { id: orderId, orderingChannel: JIOMART_KONNECT_CODE, orderStatus: state }, items: new Map<string, Rec>() }
    groups.set(key, g)
    const isReturn = /RETURN|RTO|CREDIT/.test(state)
    const invoiceDate = parseDate(cell(row, 'invoice_date'))
    Object.assign(g.head, {
      ...(text(row, 'to_state') ? { shippingAddress: { state: text(row, 'to_state') } } : {}),
      ...(text(row, 'invoice_no') ? { invoiceNumber: text(row, 'invoice_no'), invoiceType: isReturn ? 'return' : 'sale' } : {}),
      ...(invoiceDate ? { invoiceDate, orderDate: g.head.orderDate ?? invoiceDate } : {}),
    })
    const quantity = Math.max(1, Math.round(Math.abs(amount(row, 'quantity') ?? 1)))
    const tax = ['igst', 'cgst', 'sgst'].reduce((s, k) => s + Math.abs(amount(row, k as OrderReportColumn) ?? 0), 0)
    const prev = g.items.get(lineId)
    const item = prev ?? { orderItemId: lineId, sku, quantity: 0, orderItemPrice: { totalItemPrice: 0 }, gstDetails: { gstAmount: 0 }, hsn: text(row, 'hsn'), productName: text(row, 'title') }
    item.quantity += quantity
    item.orderItemPrice.totalItemPrice = paise(item.orderItemPrice.totalItemPrice + Math.abs(total))
    item.gstDetails.gstAmount = paise(item.gstDetails.gstAmount + tax)
    const withheld = { tcs: amount(row, 'tcs'), tds: amount(row, 'tds') }
    if (withheld.tcs != null || withheld.tds != null) item.withheld = { tcs: paise((item.withheld?.tcs ?? 0) + (withheld.tcs ?? 0)), tds: paise((item.withheld?.tds ?? 0) + (withheld.tds ?? 0)) }
    g.items.set(lineId, item)
  })

  const events: PushEvent[] = []
  for (const g of groups.values()) {
    if (bad.has(g.head.id)) continue
    const items = [...g.items.values()]
    const rec = { ...g.head, orderItems: items, orderPrice: { orderTotalAmount: paise(items.reduce((s, it) => s + it.orderItemPrice.totalItemPrice, 0)) } }
    // The key is the content: the same report twice changes nothing, a changed row applies again.
    events.push({ key: eventKey('jiomart-file', JSON.stringify(rec)), type: `report:${g.head.orderStatus.toLowerCase()}`, externalOrderId: g.head.id, occurredAt: g.head.invoiceDate ?? null, payload: rec })
  }
  return { events, errors }
}
