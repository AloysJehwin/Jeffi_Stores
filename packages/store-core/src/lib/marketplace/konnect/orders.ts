import { eventKey, type PushEvent } from '../adapter'
import { pick, pickArr, pickIso, pickNum, pickStr } from '../mapping'
import type { Logistics, MarketStatus, NormalizedLine, NormalizedOrder, OrderChannel, ReturnStatus } from '../types'
import { isObj, konnectList, type KonnectClient, type Obj } from './client'

// Konnect orders (GET /oms/v3/shipment and the order notices) in our normalised form. Field names are the
// documented ones; where the specification names a field but not its inner keys (addresses, gstDetails,
// invoice), the candidates are listed here.

export const KONNECT_ORDER = {
  id: ['id', 'orderId'],
  marketplaceId: ['marketplaceOrderId'],
  channel: ['orderingChannel'],
  status: ['orderStatus', 'status'],
  placedAt: ['orderDate', 'createdAt'],
  updatedAt: ['updatedAt', 'statusUpdatedAt', 'lastUpdatedAt'],
  packBy: ['packByDate'],
  currency: ['orderPrice.currency'],
  total: ['orderPrice.orderTotalAmount'],
  cod: ['orderPrice.codAmount'],
  paymentType: ['paymentType'],
  selfShip: ['is_self_ship', 'isSelfShip'],
  awb: ['awbNumber'],
  courier: ['courierName'],
  label: ['labelPdfUrl'],
  invoicePdf: ['A4invoicePdfUrl'],
  invoiceNumber: ['invoiceNumber', 'invoice.invoiceNumber', 'invoiceDetails.invoiceNumber'],
  invoiceType: ['invoiceType', 'invoice.invoiceType', 'invoiceDetails.invoiceType'],
  invoiceDate: ['invoiceDate', 'invoice.invoiceDate', 'invoiceDetails.invoiceDate'],
  city: ['shippingAddress.city'],
  state: ['shippingAddress.state', 'shippingAddress.stateName'],
  postalCode: ['shippingAddress.pincode', 'shippingAddress.pinCode', 'shippingAddress.zipCode', 'shippingAddress.postalCode'],
  country: ['shippingAddress.country', 'shippingAddress.countryCode'],
  items: ['orderItems'],
  item: {
    id: ['orderItemId'],
    sku: ['sku'],
    title: ['productName', 'name', 'title'],
    size: ['size'],
    quantity: ['quantity'],
    total: ['orderItemPrice.totalItemPrice'],
    mrp: ['orderItemPrice.totalMarkedPrice'],
    discount: ['orderItemPrice.discount'],
    transfer: ['orderItemPrice.transferPrice'],
    tax: ['gstDetails.gstAmount', 'gstDetails.taxAmount', 'gstDetails.totalTax'],
    status: ['orderItemStatus', 'status'],
  },
  returnId: ['returnId', 'return.returnId'],
  returnReason: ['returnReason', 'return.reason', 'reasonText'],
  event: ['event', 'eventName', 'eventType'],
} as const

/** Documented states, in order. */
export const KONNECT_STATES = [
  'CREATED',
  'CONFIRMED',
  'PROCESSING',
  'COMPLETED',
  'TRANSIT',
  'DELIVERED',
  'CANCELLED',
  'RETURN_PROCESSING',
  'RETURN_DELIVERED',
  'CREDIT_NOTE_GENERATED',
] as const

// PROCESSING = invoiced and courier given, still before packing; COMPLETED = packed.
export const KONNECT_STATUS: Record<string, MarketStatus> = {
  CREATED: 'created',
  CONFIRMED: 'accepted',
  PROCESSING: 'accepted',
  COMPLETED: 'packed',
  READY_TO_DISPATCH: 'ready_to_dispatch',
  DISPATCHED: 'shipped',
  TRANSIT: 'shipped',
  IN_TRANSIT: 'shipped',
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
  RETURN_PROCESSING: 'returned',
  RETURN_DELIVERED: 'returned',
  CREDIT_NOTE_GENERATED: 'returned',
  RTO_INITIATED: 'returned',
  RTO_DELIVERED: 'returned',
}

const RETURN_STATUS: Record<string, ReturnStatus> = {
  RETURN_PROCESSING: 'initiated',
  RTO_INITIATED: 'in_transit',
  RETURN_DELIVERED: 'received',
  RTO_DELIVERED: 'received',
  CREDIT_NOTE_GENERATED: 'closed',
}

// Order notices (webhooks/order-events.md) and the state each implies, for a notice whose body has no status.
export const KONNECT_EVENTS: Record<string, string> = {
  new: 'CREATED',
  cancelled_customer: 'CANCELLED',
  bag_confirmed: 'CONFIRMED',
  bag_invoiced: 'PROCESSING',
  dp_assigned: 'PROCESSING',
  bag_packed: 'COMPLETED',
  bag_picked: 'TRANSIT',
  delivery_done: 'DELIVERED',
  return_initiated: 'RETURN_PROCESSING',
  return_bag_delivered: 'RETURN_DELIVERED',
  rto_bag_delivered: 'RTO_DELIVERED',
  credit_note_generated: 'CREDIT_NOTE_GENERATED',
}

const paise = (n: number) => Math.round(n * 100) / 100
const code = (s: string | null) => (s ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_')

export function konnectStatus(rec: unknown): string {
  const raw = code(pickStr(rec, KONNECT_ORDER.status))
  if (raw) return raw
  const ev = (pickStr(rec, KONNECT_ORDER.event) ?? '').trim().toLowerCase()
  return KONNECT_EVENTS[ev] ?? ''
}

export const konnectOrderId = (rec: unknown) => pickStr(rec, KONNECT_ORDER.id)

/** The order's own channel code, upper-cased; empty when the record doesn't say. */
export const konnectChannelOf = (rec: unknown) => code(pickStr(rec, KONNECT_ORDER.channel))

/** The invoice that counts on this order, when Konnect or the marketplace issued one. */
export function konnectInvoice(rec: unknown): { number: string; type: 'sale' | 'return'; date: string | null } | null {
  const number = pickStr(rec, KONNECT_ORDER.invoiceNumber)
  if (!number) return null
  const type = (pickStr(rec, KONNECT_ORDER.invoiceType) ?? 'sale').toLowerCase() === 'return' ? 'return' : 'sale'
  return { number, type, date: pickIso(rec, KONNECT_ORDER.invoiceDate) }
}

function line(item: Obj, status: MarketStatus | null): NormalizedLine | null {
  const m = KONNECT_ORDER.item
  const lineId = pickStr(item, m.id)
  const sku = pickStr(item, m.sku)
  if (!lineId || !sku) return null
  const quantity = Math.max(1, Math.round(pickNum(item, m.quantity) ?? 1))
  const total = pickNum(item, m.total)
  const mrp = pickNum(item, m.mrp)
  const tax = pickNum(item, m.tax)
  return {
    lineId,
    sku,
    title: pickStr(item, m.title),
    size: pickStr(item, m.size),
    quantity,
    unitPrice: total != null ? paise(total / quantity) : 0,
    unitTax: tax != null ? paise(tax / quantity) : null,
    mrp: mrp != null ? paise(mrp / quantity) : null,
    status: KONNECT_STATUS[code(pickStr(item, m.status))] ?? status,
  }
}

/** A Konnect order as NormalizedOrder, or null when it is not an order of `channelCode`. */
export function normalizeKonnectOrder(channel: OrderChannel, channelCode: string, rec: unknown, event?: Pick<PushEvent, 'occurredAt' | 'type'>): NormalizedOrder | null {
  if (!isObj(rec)) return null
  const id = konnectOrderId(rec)
  if (!id) return null
  const own = konnectChannelOf(rec)
  if (own && own !== code(channelCode)) return null
  const raw = konnectStatus(rec)
  const status = KONNECT_STATUS[raw]
  if (!status) return null
  const lines = pickArr(rec, KONNECT_ORDER.items)
    .filter(isObj)
    .map(i => line(i, status))
    .filter((l): l is NormalizedLine => !!l)
  const awb = pickArr(rec, KONNECT_ORDER.awb).map(String).filter(Boolean)
  const tracking = awb[0] ?? pickStr(rec, KONNECT_ORDER.awb)
  const selfShip = pick(rec, KONNECT_ORDER.selfShip)
  const logistics: Logistics = selfShip === true || selfShip === 'true' ? 'self' : 'marketplace'
  const invoice = konnectInvoice(rec)
  const ret = RETURN_STATUS[raw]
  const rto = raw.startsWith('RTO') || (event?.type ?? '').startsWith('rto')
  const total = pickNum(rec, KONNECT_ORDER.total)
  return {
    channel,
    logistics,
    externalOrderId: id,
    status,
    rawStatus: raw,
    eventAt: pickIso(rec, KONNECT_ORDER.updatedAt) ?? event?.occurredAt ?? null,
    placedAt: pickIso(rec, KONNECT_ORDER.placedAt),
    dispatchBy: pickIso(rec, KONNECT_ORDER.packBy),
    currency: pickStr(rec, KONNECT_ORDER.currency),
    total: total != null ? paise(total) : null,
    shipping: {
      city: pickStr(rec, KONNECT_ORDER.city),
      state: pickStr(rec, KONNECT_ORDER.state),
      postalCode: pickStr(rec, KONNECT_ORDER.postalCode),
      country: pickStr(rec, KONNECT_ORDER.country),
    },
    invoiceRef: invoice?.type === 'sale' ? invoice.number : null,
    shipment: tracking || pickStr(rec, KONNECT_ORDER.courier) ? { packetId: id, trackingNumber: tracking ?? null, courier: pickStr(rec, KONNECT_ORDER.courier) } : null,
    returnInfo: ret
      ? {
          externalReturnId: pickStr(rec, KONNECT_ORDER.returnId) ?? `${id}-${rto ? 'RTO' : 'R'}`,
          type: rto ? 'rto' : 'customer',
          status: ret,
          reason: pickStr(rec, KONNECT_ORDER.returnReason),
          lineIds: lines.map(l => l.lineId),
        }
      : null,
    lines,
    raw: rec,
  }
}

/** One event per order in a Konnect answer or notice body. The key is the order and its state, so the same
 *  notice twice, or the same state on every poll, is recorded once. */
export function konnectEvents(body: unknown, source: 'push' | 'poll'): PushEvent[] {
  const recs = isObj(body) && !konnectOrderId(body) ? konnectList(body) : Array.isArray(body) ? body.filter(isObj) : isObj(body) ? [body] : []
  const out: PushEvent[] = []
  for (const rec of recs) {
    const id = konnectOrderId(rec)
    if (!id) continue
    const status = konnectStatus(rec)
    const at = pickIso(rec, KONNECT_ORDER.updatedAt)
    out.push({
      key: eventKey('konnect', id, status, at),
      type: (pickStr(rec, KONNECT_ORDER.event) ?? `${source}:${status || 'unknown'}`).toLowerCase(),
      externalOrderId: id,
      occurredAt: at,
      payload: rec,
    })
  }
  return out
}

/** The order as Konnect has it now; a notice only says which order to read. */
export async function readKonnectOrder(client: KonnectClient, id: string, hint: string): Promise<Obj | null> {
  const find = async (status: string) => konnectList(await client.shipments({ orderStatus: status, orderId: id })).find(r => konnectOrderId(r) === id) ?? null
  if (hint) {
    const hit = await find(hint)
    if (hit) return hit
  }
  const info = await client.shipmentInfo({ orderId: id })
  const first = konnectList(info)[0] ?? (isObj(info) ? info : null)
  const now = konnectStatus(first)
  return now && now !== hint ? find(now) : null
}
