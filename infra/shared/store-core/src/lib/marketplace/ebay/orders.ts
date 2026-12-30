import { eventKey, type PushEvent } from '../adapter'
import type { MarketStatus, NormalizedLine, NormalizedOrder } from '../types'
import type { EbayClient } from './client'
import { buyerRef } from './notifications'

// Orders from eBay's Fulfillment API, polled by last change (a notice only makes the poll sooner). The
// order is kept in the store's currency at the day's rate with eBay's original beside it. Tax eBay
// collects and pays itself (US sales tax, UK/EU VAT under IOSS) is not the store's income: it is carried
// for display and customs, never counted. Unpaid, failed or fully refunded orders are never shippable.

type Obj = Record<string, any>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : [])
const num = (v: unknown): number => {
  const n = Number(isObj(v) ? v.value : v)
  return Number.isFinite(n) ? n : 0
}
/** Cents, then back: sums stay exact. */
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const cur = (v: unknown): string | null => (isObj(v) && typeof v.currency === 'string' ? v.currency : null)

export const ORDER_PAGE = 200
export const MAX_ORDER_PAGES = 25

/** `lastmodifieddate:[<iso>..]`; eBay wants milliseconds and Z. */
export function orderFilter(since: Date): string {
  return `lastmodifieddate:[${since.toISOString()}..]`
}

/** An order that changed. Only its id and time are kept with the event: hydrate reads the order again, so
 *  the buyer's name and address never stand in the event log. */
export function orderEvent(order: Obj, type = 'order'): PushEvent {
  const id = String(order.orderId ?? '')
  const at = order.lastModifiedDate ?? order.creationDate ?? null
  return { key: eventKey('ebay', type, id, at ?? ''), type, externalOrderId: id || null, occurredAt: at, payload: { orderId: id, lastModifiedDate: at } }
}

/** Every order changed since `since`, page by page (offset counts orders here). */
export async function pollEbayOrders(client: EbayClient, since: Date): Promise<PushEvent[]> {
  const out: PushEvent[] = []
  for (let page = 0; page < MAX_ORDER_PAGES; page++) {
    const body = await client.json({ api: 'fulfillment', path: '/sell/fulfillment/v1/order', query: { filter: orderFilter(since), limit: ORDER_PAGE, offset: page * ORDER_PAGE, fieldGroups: 'TAX_BREAKDOWN' } })
    const orders = arr(body?.orders)
    for (const o of orders) out.push(orderEvent(o))
    const total = Number(body?.total)
    if (orders.length < ORDER_PAGE || (Number.isFinite(total) && (page + 1) * ORDER_PAGE >= total)) break
  }
  return out
}

/** One order, the only read that fills cancelStatus.cancelRequests. */
export async function readEbayOrder(client: EbayClient, orderId: string): Promise<Obj> {
  return client.json({ api: 'fulfillment', path: `/sell/fulfillment/v1/order/${encodeURIComponent(orderId)}`, query: { fieldGroups: 'TAX_BREAKDOWN' } })
}

const UNPAID = new Set(['PENDING', 'FULLY_REFUNDED'])

/** The buyer's money arrived. FAILED is also eBay's word for a failed refund of a paid order. */
const paid = (order: Obj) => arr(order.paymentSummary?.payments).some(p => String(p.paymentStatus ?? '') === 'PAID')

/** May this order go out? Never unpaid, fully refunded or cancelled; FAILED only when the payment itself went through. */
export function shippable(order: Obj): boolean {
  const pay = String(order.orderPaymentStatus ?? '')
  if (UNPAID.has(pay) || (pay === 'FAILED' && !paid(order))) return false
  return String(order.cancelStatus?.cancelState ?? '') !== 'CANCELED'
}

/** What the buyer pays for a line: after its discount. */
const lineCost = (li: Obj) =>
  li.discountedLineItemCost ? num(li.discountedLineItemCost) : num(li.lineItemCost) - arr(li.appliedPromotions).reduce((t, p) => t + num(p.discountAmount), 0)

/** A line refunded in whole (its refunds reach its cost). */
const lineRefunded = (li: Obj) => {
  const refunded = arr(li.refunds).reduce((t, r) => t + num(r.amount), 0)
  return refunded > 0 && refunded >= num(li.lineItemCost) - 0.005
}

const LINE_STATUS: Record<string, MarketStatus> = { NOT_STARTED: 'accepted', IN_PROGRESS: 'accepted', FULFILLED: 'shipped' }

/** Money given back for goods that left: a return record with the refund and no pieces back (no stock), so Finance
 * and the GST returns count it, plus the credit-note notice. One record per order, holding every such refund. */
function refundAfterSending(order: Obj, items: Obj[], lines: NormalizedLine[], conv: (n: number) => number): Pick<NormalizedOrder, 'returnInfo' | 'creditNote'> {
  const sent = lines.filter(l => l.status === 'shipped').map(l => l.lineId)
  if (!sent.length) return {}
  const ok = (r: Obj) => !/FAIL/i.test(String(r.refundStatus ?? ''))
  const orderRefunds = arr(order.paymentSummary?.refunds).filter(ok)
  const lineRefunds = items.filter(li => sent.includes(String(li.lineItemId ?? '')) && arr(li.refunds).length)
  const amount = orderRefunds.length
    ? orderRefunds.reduce((t, r) => t + num(r.amount), 0)
    : lineRefunds.reduce((t, li) => t + arr(li.refunds).reduce((s, r) => s + num(r.amount), 0), 0)
  if (!(amount > 0)) return {}
  const refunded = lineRefunds.length ? lineRefunds.map(li => String(li.lineItemId)) : sent
  return {
    returnInfo: {
      externalReturnId: `REFUND-${order.orderId}`,
      type: 'customer',
      status: 'closed',
      reason: 'Refunded after sending; the goods did not come back.',
      lineIds: refunded,
      pieces: Object.fromEntries(refunded.map(id => [id, 0])),
      refundAmount: conv(amount),
      trackingNumber: null,
    },
    creditNote: 'refunded the buyer after sending',
  }
}

/** A line that never left and was refunded (alone, or with the whole order) is cancelled and leaves the packing. */
function lineStatus(li: Obj, pay: string): MarketStatus | null {
  const ful = String(li.lineItemFulfillmentStatus ?? '')
  if (ful !== 'FULFILLED' && (pay === 'FULLY_REFUNDED' || lineRefunded(li))) return 'cancelled'
  return LINE_STATUS[ful] ?? null
}

export function ebayOrderStatus(order: Obj): MarketStatus {
  const pay = String(order.orderPaymentStatus ?? '')
  const ful = String(order.orderFulfillmentStatus ?? '')
  if (String(order.cancelStatus?.cancelState ?? '') === 'CANCELED') return 'cancelled'
  // Refunded before anything left: cancelled. Partly sent, then refunded: what left stays shipped, the rest is cancelled by line.
  if (pay === 'FULLY_REFUNDED' && ful === 'NOT_STARTED') return 'cancelled'
  if (ful === 'FULFILLED' || (pay === 'FULLY_REFUNDED' && ful === 'IN_PROGRESS')) return 'shipped'
  // A paid eBay order is binding: there is no accept step. FAILED cancels nothing.
  return pay === 'PENDING' || (pay === 'FAILED' && !paid(order)) ? 'created' : 'accepted'
}

export interface CustomsRef {
  /** IOSS, OSS, VOEC, ABN, … as eBay names it. */
  name: string
  value: string
}

export interface EbayShipTo {
  fullName: string | null
  line1: string | null
  line2: string | null
  city: string | null
  state: string | null
  postalCode: string | null
  country: string | null
  phone: string | null
  email: string | null
  /** eBay's partner warehouse (eBay International Shipping): print this on the label. */
  referenceId: string | null
}

export interface EbayOrderExtra {
  site: string | null
  /** eBay's own currency and sums, before conversion. */
  foreign: { currency: string; subtotal: number; shipping: number; total: number; ebayTax: number }
  /** Store currency for one unit of the order's currency; 1 when they are the same. */
  rate: number
  storeCurrency: string
  /** Tax eBay collected and pays itself, in the store's currency: shown, never income. */
  ebayTaxStore: number
  customs: CustomsRef[]
  buyerCountry: string | null
  /** Full address for our own courier's label; forgotten on an account deletion notice. */
  shipTo: EbayShipTo | null
  buyerRef: string | null
  shippable: boolean
  paymentStatus: string | null
  marketplaceFee: number | null
}

export type EbayNormalizedOrder = Omit<NormalizedOrder, 'channel'> & { channel: 'ebay'; ebay: EbayOrderExtra }

export interface OrderContext {
  storeCurrency: string
  /** Store currency for one unit of `currency`, at the day's rate. */
  rate: number
  storeCountry: string
}

export function customsRefs(order: Obj): CustomsRef[] {
  const seen = new Map<string, CustomsRef>()
  for (const li of arr(order.lineItems))
    for (const t of arr(li.ebayCollectAndRemitTaxes)) {
      const ref = t.ebayReference
      if (isObj(ref) && ref.value) seen.set(`${ref.name}:${ref.value}`, { name: String(ref.name ?? ''), value: String(ref.value) })
    }
  return [...seen.values()]
}

function shipToOf(order: Obj): EbayShipTo | null {
  const step = arr(order.fulfillmentStartInstructions)[0]?.shippingStep
  const t = step?.shipTo
  if (!isObj(t)) return null
  const a = isObj(t.contactAddress) ? t.contactAddress : {}
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  return {
    fullName: s(t.fullName),
    line1: s(a.addressLine1),
    line2: s(a.addressLine2),
    city: s(a.city),
    state: s(a.stateOrProvince),
    postalCode: s(a.postalCode),
    country: s(a.countryCode),
    phone: s(t.primaryPhone?.phoneNumber),
    email: s(t.email),
    referenceId: s(step?.shipToReferenceId),
  }
}

/** The order in our shape. `ctx` carries the day's rate and the store's GST standing (hydrate reads them). */
export function normalizeEbayOrder(order: Obj, ctx: OrderContext, occurredAt?: string | null): EbayNormalizedOrder | null {
  const externalOrderId = String(order.orderId ?? '')
  if (!externalOrderId) return null
  const rate = ctx.rate > 0 ? ctx.rate : 1
  const conv = (n: number) => r2(n * rate)
  const items = arr(order.lineItems)
  const currency = cur(order.pricingSummary?.total) ?? cur(items[0]?.lineItemCost) ?? ctx.storeCurrency

  // With fieldGroups=TAX_BREAKDOWN the total includes collect-and-remit tax: take it back out.
  const ebayTax = r2(items.reduce((s, li) => s + arr(li.ebayCollectAndRemitTaxes).reduce((t, x) => t + num(x.amount), 0), 0))
  const total = r2(num(order.pricingSummary?.total) - ebayTax)
  const subtotal = r2(num(order.pricingSummary?.priceSubtotal))
  const shipping = r2(num(order.pricingSummary?.deliveryCost))

  const status = ebayOrderStatus(order)
  const cancelled = status === 'cancelled'
  const lines: NormalizedLine[] = items.map(li => {
    const qty = Math.max(1, Number(li.quantity) || 1)
    const aspects = arr(li.variationAspects)
    const aspect = (re: RegExp) => aspects.find(a => re.test(String(a.name ?? '')))?.value ?? null
    return {
      lineId: String(li.lineItemId ?? ''),
      // A listing made by hand at eBay may have no SKU: the line stays, matching nothing, and staff are told its stock is theirs to take.
      sku: String(li.sku ?? '').trim() || `ebay-item-${li.legacyItemId ?? li.lineItemId ?? ''}`,
      styleId: li.legacyItemId != null ? String(li.legacyItemId) : null,
      title: typeof li.title === 'string' ? li.title : null,
      size: aspect(/size|größe|taille|taglia|talla/i),
      colour: aspect(/colou?r|farbe|couleur|colore/i),
      quantity: qty,
      unitPrice: conv(lineCost(li) / qty),
      unitTax: null,
      mrp: null,
      status: cancelled ? 'cancelled' : lineStatus(li, String(order.orderPaymentStatus ?? '')),
    }
  })

  const refund = refundAfterSending(order, items, lines, conv)

  const shipTo = shipToOf(order)
  const buyerCountry = shipTo?.country ?? null
  const shipBy = items.map(li => li.lineItemFulfillmentInstructions?.shipByDate).filter((d): d is string => typeof d === 'string').sort()[0] ?? null

  return {
    channel: 'ebay',
    logistics: 'self',
    externalOrderId,
    status,
    rawStatus: `${order.orderPaymentStatus ?? ''}/${order.orderFulfillmentStatus ?? ''}`,
    eventAt: order.lastModifiedDate ?? occurredAt ?? null,
    placedAt: order.creationDate ?? null,
    acceptBy: null,
    dispatchBy: shipBy,
    currency: ctx.storeCurrency,
    total: conv(total),
    // City, region, postcode and country only here: enough for tax; the full address stays in `ebay.shipTo`.
    shipping: shipTo ? { city: shipTo.city, state: shipTo.state, postalCode: shipTo.postalCode, country: shipTo.country } : null,
    // A withdrawn or refused request clears the mark; no requests at all leave it as it is.
    buyerCancelRequested: arr(order.cancelStatus?.cancelRequests).length ? arr(order.cancelStatus?.cancelRequests).some(r => String(r.cancelRequestState ?? '') === 'REQUESTED') : null,
    lines,
    ...refund,
    // No buyer data: the original sums, the tax eBay collected (shown, not the store's income) and customs numbers.
    raw: {
      orderId: externalOrderId,
      lastModifiedDate: order.lastModifiedDate ?? null,
      site: items[0]?.listingMarketplaceId ?? null,
      foreign: { currency, subtotal, shipping, total, ebayTax },
      rate: ctx.rate > 0 ? ctx.rate : 1,
      ebayTaxStore: conv(ebayTax),
      customs: customsRefs(order),
      paymentStatus: order.orderPaymentStatus ?? null,
    },
    ebay: {
      site: items[0]?.listingMarketplaceId ?? order.salesRecordReference?.marketplaceId ?? null,
      foreign: { currency, subtotal, shipping, total, ebayTax },
      rate: ctx.rate > 0 ? ctx.rate : 1,
      storeCurrency: ctx.storeCurrency,
      ebayTaxStore: conv(ebayTax),
      customs: customsRefs(order),
      buyerCountry,
      shipTo,
      buyerRef: buyerRef(order.buyer?.username),
      shippable: shippable(order),
      paymentStatus: order.orderPaymentStatus ?? null,
      marketplaceFee: order.totalMarketplaceFee ? conv(num(order.totalMarketplaceFee)) : null,
    },
  }
}

/** The currency an order is in, before hydrate fetches the rate. */
export const orderCurrency = (order: Obj): string | null => cur(order?.pricingSummary?.total) ?? cur(arr(order?.lineItems)[0]?.lineItemCost)
