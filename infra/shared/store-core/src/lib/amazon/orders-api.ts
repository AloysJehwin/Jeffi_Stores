import { resolveAmazonCreds } from '@/lib/integrations/resolve'
import { spApiRequest } from './client'

// Orders API 2026-01-01. Amazon removes v0 getOrders/getOrder/getOrderItems on 2027-03-27, so orders are
// read here and converted to the v0 field names the pipeline, its stored events and the console read.
// AMAZON_ORDERS_API=v0 goes back to the old calls.

export const ordersV0 = () => process.env.AMAZON_ORDERS_API === 'v0'

const BASE = '/orders/2026-01-01/orders'
// BUYER is left out: we never contact an Amazon buyer.
export const FULL_ORDER = 'PROCEEDS,RECIPIENT,CANCELLATION,FULFILLMENT,PACKAGES'
// searchOrders bursts 20 requests, then allows about one every three minutes.
const MAX_PAGES = 20

/** Orders updated since `since`; each carries its items. `truncated` when the page limit cut the list. */
export async function searchOrders(since: string, pageSize = 100, maxPages = MAX_PAGES): Promise<{ orders: any[]; truncated: boolean }> {
  const creds = await resolveAmazonCreds()
  const query = { lastUpdatedAfter: since, marketplaceIds: creds.marketplaceId, maxResultsPerPage: String(pageSize), includedData: FULL_ORDER }
  const orders: any[] = []
  let token: string | undefined
  for (let page = 0; page < maxPages; page++) {
    const res = await spApiRequest('GET', BASE, { query: { ...query, paginationToken: token } })
    orders.push(...(res?.orders ?? []))
    token = res?.pagination?.nextToken
    if (!token) break
  }
  return { orders, truncated: !!token }
}

/** One order; pass FULL_ORDER for everything searchOrders returns. */
export async function getOrder(orderId: string, includedData = 'FULFILLMENT'): Promise<any> {
  const res = await spApiRequest('GET', `${BASE}/${encodeURIComponent(orderId)}`, { query: { includedData } })
  return res?.order ?? res
}

const STATUS: Record<string, string> = {
  PENDING_AVAILABILITY: 'PendingAvailability',
  PENDING: 'Pending',
  UNSHIPPED: 'Unshipped',
  PARTIALLY_SHIPPED: 'PartiallyShipped',
  SHIPPED: 'Shipped',
  CANCELLED: 'Canceled',
  UNFULFILLABLE: 'Unfulfillable',
}

const money = (m: any) => (m?.amount == null ? undefined : { Amount: String(m.amount), CurrencyCode: m.currencyCode })
const pascal = (s: string) => s.toLowerCase().split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join('')

function itemToV0(i: any) {
  const qty = Number(i.quantityOrdered ?? 0)
  const breakdowns: any[] = i.proceeds?.breakdowns ?? []
  const item = breakdowns.find(b => b?.type === 'ITEM')?.subtotal
  const tax = breakdowns.find(b => b?.type === 'TAX')?.detailedBreakdowns?.find((d: any) => d?.subtype === 'ITEM')?.value
  const unit = i.product?.price?.unitPrice
  // ITEM excludes tax when tax is listed on its own and includes it otherwise; ours is tax-inclusive.
  const price = item?.amount != null ? Number(item.amount) + Number(tax?.amount ?? 0) : unit?.amount != null ? Number(unit.amount) * qty : null
  const requester = i.cancellation?.cancellationRequest?.requester ?? i.cancellation?.requester
  return {
    OrderItemId: i.orderItemId,
    SellerSKU: i.product?.sellerSku,
    ASIN: i.product?.asin,
    Title: i.product?.title,
    QuantityOrdered: qty,
    ...(price == null ? {} : { ItemPrice: { Amount: price.toFixed(2), CurrencyCode: item?.currencyCode ?? unit?.currencyCode } }),
    ...(tax ? { ItemTax: money(tax) } : {}),
    ...(i.cancellation ? { BuyerRequestedCancel: { IsBuyerRequestedCancel: String(requester === 'BUYER') } } : {}),
  }
}

/** One 2026-01-01 order as a v0-shaped order and its items. */
export function toV0(o: any): { order: any; items: any[] } {
  const programs: string[] = o.programs ?? []
  const f = o.fulfillment ?? {}
  const pkg = [...(o.packages ?? [])].sort((a: any, b: any) => String(a?.createdTime).localeCompare(String(b?.createdTime))).pop()
  const a = o.recipient?.deliveryAddress
  const easy = programs.includes('AMAZON_EASY_SHIP')
  return {
    order: {
      AmazonOrderId: o.orderId,
      PurchaseDate: o.createdTime,
      LastUpdateDate: o.lastUpdatedTime,
      OrderStatus: STATUS[f.fulfillmentStatus] ?? f.fulfillmentStatus,
      FulfillmentChannel: f.fulfilledBy === 'AMAZON' ? 'AFN' : 'MFN',
      ...(easy ? { EasyShipShipmentStatus: pascal(String(pkg?.packageStatus?.detailedStatus || 'PENDING_SCHEDULE')) } : {}),
      IsPrime: programs.includes('PRIME'),
      LatestShipDate: f.shipByWindow?.latestDateTime,
      OrderTotal: money(o.proceeds?.grandTotal),
      ...(a ? { ShippingAddress: { City: a.city, StateOrRegion: a.stateOrRegion, PostalCode: a.postalCode, CountryCode: a.countryCode } } : {}),
      ...(pkg?.trackingNumber ? { Package: { trackingNumber: pkg.trackingNumber, carrier: pkg.carrier } } : {}),
    },
    items: (o.orderItems ?? []).map(itemToV0),
  }
}
