import { resolveAmazonCreds } from '@/lib/integrations/resolve'
import { readSetting } from '@/lib/google-ads/notify'
import { AMAZON_PUSH_DISABLED, spApiRequest } from '@/lib/amazon/client'
import { easyShipLabel, listSlots, schedulePickup } from '@/lib/amazon/easyship'
import { FULL_ORDER, getOrder, ordersV0, searchOrders, toV0 } from '@/lib/amazon/orders-api'
import { eventKey, type DocumentKind, type MarketplaceAdapter, type OrderActionResult, type PushEvent } from './adapter'
import { mockAdapter } from './mock'
import type { Logistics, MarketplaceMode, MarketStatus, NormalizedLine, NormalizedOrder } from './types'

// Amazon orders in the shared pipeline: polled with Orders 2026-01-01 (lib/amazon/orders-api), Easy Ship
// 2022-03-23 (lib/amazon/easyship), self-ship via Orders v0 confirmShipment. Amazon contacts the buyer;
// we never do. Stock and listings stay in lib/amazon.

export const SETTING_AMAZON_ORDERS_MODE = 'amazon_orders_mode'
const ITEMS_PAUSE_MS = 2100
const MAX_FETCH = 1000
export const MAX_ORDERS_PER_RUN = 200
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

/** live (default), sandbox (SP-API sandbox host) or mock (no Amazon calls at all). */
export async function amazonOrdersMode(): Promise<MarketplaceMode> {
  const v = await readSetting(SETTING_AMAZON_ORDERS_MODE)
  return v === 'mock' || v === 'sandbox' ? v : 'live'
}

const amt = (m: any) => (m?.Amount == null ? null : Number(m.Amount))
const ts = (v: unknown) => {
  const t = v ? Date.parse(String(v)) : NaN
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

/** Easy Ship statuses (letters only, lower case) to ours. */
const EASY_SHIP: Record<string, MarketStatus> = {
  pendingschedule: 'accepted',
  labelcanceled: 'accepted',
  labelcancelled: 'accepted',
  pendingpickup: 'ready_to_dispatch',
  pendingdropoff: 'ready_to_dispatch',
  pendingcarrierscan: 'ready_to_dispatch',
  pickedup: 'shipped',
  droppedoff: 'shipped',
  atoriginfc: 'shipped',
  atdestinationfc: 'shipped',
  outfordelivery: 'shipped',
  lost: 'shipped',
  damaged: 'shipped',
  delivered: 'delivered',
  rejectedbybuyer: 'returned',
  undeliverable: 'returned',
  returningtoseller: 'returned',
  returnedtoseller: 'returned',
  returned: 'returned',
}

/** Amazon order status (and Easy Ship status) to ours. */
export function amazonStatus(o: any): MarketStatus {
  const easy = EASY_SHIP[String(o?.EasyShipShipmentStatus ?? '').toLowerCase().replace(/[^a-z]/g, '')]
  if (easy === 'returned') return 'returned'
  const status = String(o?.OrderStatus)
  if (status === 'Canceled' || status === 'Unfulfillable') return 'cancelled'
  if (status === 'Pending' || status === 'PendingAvailability') return 'created'
  if (easy) return easy
  return status === 'Shipped' ? 'shipped' : 'accepted'
}

export function amazonLogistics(o: any): Logistics {
  if (String(o?.FulfillmentChannel) === 'AFN') return 'fba'
  return o?.EasyShipShipmentStatus ? 'marketplace' : 'self'
}

export function amazonNormalize(order: any, items: any[]): NormalizedOrder {
  const id = String(order.AmazonOrderId)
  const lines: NormalizedLine[] = items
    .filter(i => i?.SellerSKU)
    .map(i => {
      const qty = Math.max(1, Number(i.QuantityOrdered ?? 1) || 1)
      // Amazon keeps a cancelled line with nothing ordered.
      const cancelled = Number(i.QuantityOrdered ?? 1) === 0
      return {
        lineId: String(i.OrderItemId),
        sku: String(i.SellerSKU),
        styleId: i.ASIN ?? null,
        title: i.Title ?? null,
        quantity: qty,
        unitPrice: Math.round(((amt(i.ItemPrice) ?? 0) / qty) * 100) / 100,
        unitTax: i.ItemTax ? Math.round(((amt(i.ItemTax) ?? 0) / qty) * 100) / 100 : null,
        ...(cancelled ? { status: 'cancelled' as const } : {}),
      }
    })
  const addr = order.ShippingAddress ?? {}
  // v0 reports a buyer's cancel request on the items.
  const asked = [order, ...items].map(x => x?.BuyerRequestedCancel?.IsBuyerRequestedCancel).filter(v => v != null)
  const status = amazonStatus(order)
  const tracking = order.Package?.trackingNumber ? String(order.Package.trackingNumber) : null
  return {
    channel: 'amazon',
    externalOrderId: id,
    status,
    rawStatus: String(order.OrderStatus ?? ''),
    eventAt: ts(order.LastUpdateDate),
    placedAt: ts(order.PurchaseDate),
    dispatchBy: ts(order.LatestShipDate),
    currency: order.OrderTotal?.CurrencyCode ?? 'INR',
    total: amt(order.OrderTotal),
    shipping: { city: addr.City ?? null, state: addr.StateOrRegion ?? null, postalCode: addr.PostalCode ?? null, country: addr.CountryCode ?? 'IN' },
    logistics: amazonLogistics(order),
    buyerCancelRequested: asked.length ? asked.some(v => String(v) === 'true') : null,
    ...(tracking ? { shipment: { trackingNumber: tracking, courier: order.Package.carrier ?? null } } : {}),
    // An Easy Ship parcel on its way back is an RTO; customer returns have no Orders API.
    ...(status === 'returned' ? { returnInfo: { externalReturnId: `RTO-${id}`, type: 'rto' as const, status: 'in_transit' as const } } : {}),
    lines,
    raw: order,
  }
}

async function fetchOrdersV0(since: string): Promise<any[]> {
  const creds = await resolveAmazonCreds()
  const out: any[] = []
  let nextToken: string | undefined
  do {
    const res = await spApiRequest('GET', '/orders/v0/orders', {
      query: nextToken ? { MarketplaceIds: creds.marketplaceId, NextToken: nextToken } : { MarketplaceIds: creds.marketplaceId, LastUpdatedAfter: since, MaxResultsPerPage: '100' },
    })
    out.push(...(res?.payload?.Orders ?? []))
    nextToken = res?.payload?.NextToken
    if (nextToken) await sleep(ITEMS_PAUSE_MS)
  } while (nextToken && out.length < MAX_FETCH)
  return out
}

async function fetchItems(amazonOrderId: string): Promise<any[]> {
  if (!ordersV0()) return toV0(await getOrder(amazonOrderId)).items
  const out: any[] = []
  let nextToken: string | undefined
  do {
    const res = await spApiRequest('GET', `/orders/v0/orders/${encodeURIComponent(amazonOrderId)}/orderItems`, { query: nextToken ? { NextToken: nextToken } : {} })
    out.push(...(res?.payload?.OrderItems ?? []))
    nextToken = res?.payload?.NextToken
  } while (nextToken)
  return out
}

const updatedAt = (o: any) => Date.parse(o.LastUpdateDate ?? 0)

function orderEvent(order: any, items: any[]): PushEvent {
  return {
    key: eventKey('amazon', order.AmazonOrderId, order.OrderStatus, order.EasyShipShipmentStatus, order.LastUpdateDate),
    type: `order.${String(order.OrderStatus ?? 'update').toLowerCase()}`,
    externalOrderId: String(order.AmazonOrderId),
    occurredAt: ts(order.LastUpdateDate),
    payload: { order, items },
  }
}

/** Orders updated since `since` as events, oldest first. */
export async function fetchAmazonOrderEvents(since: Date, max = MAX_ORDERS_PER_RUN): Promise<{ events: PushEvent[]; error?: string }> {
  if (ordersV0()) return fetchAmazonOrderEventsV0(since, max)
  const { orders, truncated } = await searchOrders(since.toISOString())
  const events = orders
    .map(toV0)
    .sort((a, b) => updatedAt(a.order) - updatedAt(b.order))
    .map(({ order, items }) => orderEvent(order, items))
  return truncated ? { events, error: 'More Amazon orders changed than one run can read; check Seller Central for any that are missing.' } : { events }
}

/** v0 reads items per order. Stops at the first failure and returns what it has with the error, so the
 * next run's cursor (the newest stored update) never skips an older order. */
async function fetchAmazonOrderEventsV0(since: Date, max: number): Promise<{ events: PushEvent[]; error?: string }> {
  const orders = (await fetchOrdersV0(since.toISOString())).sort((a, b) => updatedAt(a) - updatedAt(b)).slice(0, max)
  const events: PushEvent[] = []
  for (const o of orders) {
    try {
      const items = await fetchItems(String(o.AmazonOrderId))
      await sleep(ITEMS_PAUSE_MS)
      events.push(orderEvent(o, items))
    } catch (e) {
      return { events, error: e instanceof Error ? e.message : String(e) }
    }
  }
  return { events }
}

/** The named orders as events: what an order-change notification points at. Stops at the first failure. */
export async function fetchAmazonOrderEventsById(ids: string[]): Promise<{ events: PushEvent[]; error?: string }> {
  const events: PushEvent[] = []
  for (const id of ids) {
    try {
      if (ordersV0()) {
        const order = (await spApiRequest('GET', `/orders/v0/orders/${encodeURIComponent(id)}`))?.payload
        if (order?.AmazonOrderId) events.push(orderEvent(order, await fetchItems(id)))
      } else {
        const { order, items } = toV0(await getOrder(id, FULL_ORDER))
        if (order.AmazonOrderId) events.push(orderEvent(order, items))
      }
    } catch (e) {
      return { events, error: e instanceof Error ? e.message : String(e) }
    }
  }
  return { events }
}

// Spellings from Amazon's CarrierCode list (amzn-base.xsd release_1_9, linked from its notice that India must send
// a carrier code). Keys are letters and digits only. A courier not on that list (Ekart, say) goes as Other.
const CARRIER_CODES: Record<string, string> = {
  delhivery: 'Delhivery',
  bluedart: 'BlueDart',
  dtdc: 'DTDC',
  indiapost: 'India Post',
  speedpost: 'India Post',
  ecomexpress: 'Ecom Express',
  xpressbees: 'Xpressbees',
  shadowfax: 'Shadowfax',
  gati: 'Gati',
  safexpress: 'Safexpress',
  trackon: 'Trackon',
  dotzot: 'Dotzot',
  firstflight: 'First Flight',
  overniteexpress: 'Overnite Express',
  professionalcouriers: 'The Professional Couriers',
  theprofessionalcouriers: 'The Professional Couriers',
  shreemaruticourier: 'Shree Maruti Courier',
  shreetirupaticourier: 'Shree Tirupati Courier',
  amazonshipping: 'Amazon Shipping',
  fedex: 'FedEx',
  dhl: 'DHL',
  aramex: 'Aramex',
}

const carrierKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '')

/** confirmShipment wants Amazon's carrier code; AMAZON_CARRIER_CODES_JSON (courier name to code) overrides ours. */
function carrierFor(courier: string): { carrierCode: string; carrierName?: string } {
  const codes = new Map(Object.entries(CARRIER_CODES))
  try {
    for (const [name, code] of Object.entries(JSON.parse(process.env.AMAZON_CARRIER_CODES_JSON || '{}'))) codes.set(carrierKey(name), String(code))
  } catch {
    /* an unreadable map leaves the built-in one */
  }
  const code = codes.get(carrierKey(courier))
  return code && code !== 'Other' ? { carrierCode: code } : { carrierCode: 'Other', carrierName: courier }
}

const manual = (what: string): OrderActionResult => ({ ok: false, message: `${what} is done on Seller Central: do it there, then record it here with "already done".` })

/** The Amazon order adapter. Writes go to the mock when the mode is mock or AMAZON_PUSH_DISABLED is set. */
export function amazonOrderAdapter(creds: { mode: MarketplaceMode }, pushDisabled = AMAZON_PUSH_DISABLED): MarketplaceAdapter {
  const mock = mockAdapter('amazon')
  const writesMocked = pushDisabled || creds.mode === 'mock'
  const mode: MarketplaceMode = writesMocked ? 'mock' : creds.mode
  return {
    channel: 'amazon',
    mode,
    async test() {
      try {
        const since = new Date(Date.now() - 3_600_000 * 24).toISOString()
        if (ordersV0()) {
          const c = await resolveAmazonCreds()
          await spApiRequest('GET', '/orders/v0/orders', { query: { MarketplaceIds: c.marketplaceId, LastUpdatedAfter: since, MaxResultsPerPage: '1' } })
        } else {
          await searchOrders(since, 1, 1)
        }
        return { ok: true, message: 'Amazon accepted the connection for orders.' }
      } catch (e) {
        return { ok: false, message: `Amazon orders check failed: ${(e as Error).message.slice(0, 200)}` }
      }
    },
    parsePush() {
      throw new Error('Amazon orders are polled; there is no push.')
    },
    normalize(event) {
      const p = event.payload as { order?: any; items?: any[] } | null
      return p?.order?.AmazonOrderId ? amazonNormalize(p.order, p.items ?? []) : null
    },
    async ack() {},
    async pollOrders(since) {
      const { events, error } = await fetchAmazonOrderEvents(since)
      if (error && !events.length) throw new Error(error)
      return events
    },
    async pushInventory(updates) {
      return updates.map(u => ({ sku: u.sku, ok: false, error: 'Amazon stock is pushed by the Amazon stock job.' }))
    },
    async orderAction(input) {
      if (writesMocked) return mock.orderAction(input)
      switch (input.action) {
        case 'accept':
          return { ok: true, status: 'accepted', message: 'Amazon orders arrive confirmed.' }
        case 'ready_to_dispatch': {
          if (!input.pickupSlotId) return { ok: false, message: 'Pick a pickup slot.' }
          const slots = await listSlots(input.externalOrderId, input.packet)
          const slot = slots.find(s => s.id === input.pickupSlotId)
          if (!slot) return { ok: false, message: 'That pickup slot is no longer available; pick another.' }
          const pickup = await schedulePickup(input.externalOrderId, slot)
          return {
            ok: true,
            status: 'ready_to_dispatch',
            shipment: {
              packetId: pickup.packageId,
              trackingNumber: pickup.trackingId,
              courier: 'Amazon Easy Ship',
              pickupSlotStart: pickup.start,
              pickupSlotEnd: pickup.end,
              lineIds: input.lineIds ?? [],
            },
            message: 'Pickup scheduled; the label is ready to download once Amazon prepares it.',
            raw: pickup.raw,
          }
        }
        case 'pack':
          return { ok: false, message: 'Amazon has no pack step; schedule the pickup instead.' }
        default:
          return manual('Cancelling')
      }
    },
    async shipOrder(input) {
      if (writesMocked) return mock.shipOrder!(input)
      const creds = await resolveAmazonCreds()
      const items = await fetchItems(input.externalOrderId)
      await spApiRequest('POST', `/orders/v0/orders/${encodeURIComponent(input.externalOrderId)}/shipmentConfirmation`, {
        body: {
          marketplaceId: creds.marketplaceId,
          packageDetail: {
            packageReferenceId: '1',
            ...carrierFor(input.tracking.courier),
            trackingNumber: input.tracking.trackingNumber,
            shippingMethod: 'Standard',
            shipDate: input.tracking.shipDate ?? new Date().toISOString(),
            orderItems: items.map(i => ({ orderItemId: String(i.OrderItemId), quantity: Number(i.QuantityOrdered ?? 1) })),
          },
        },
      })
      return { ok: true, status: 'shipped', message: 'Amazon has the tracking.' }
    },
    async pickupSlots(externalOrderId, packet) {
      if (writesMocked) return mock.pickupSlots!(externalOrderId, packet)
      return (await listSlots(externalOrderId, packet)).map(({ id, start, end }) => ({ id, start, end }))
    },
    async document(kind: DocumentKind, externalOrderId, ref) {
      if (writesMocked) return mock.document(kind, externalOrderId, ref)
      if (kind !== 'label') throw new Error('Amazon invoices come from your own Orders page; manifests are not used for Amazon.')
      const body = await easyShipLabel(externalOrderId, ref || undefined)
      return { contentType: 'application/pdf', filename: `Amazon-label-${externalOrderId}.pdf`, body }
    },
  }
}
