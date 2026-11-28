import { gunzipSync } from 'zlib'
import { resolveAmazonCreds } from '@/lib/integrations/resolve'
import { readSetting } from '@/lib/google-ads/notify'
import { AMAZON_PUSH_DISABLED, spApiRequest } from '@/lib/amazon/client'
import { DocumentPendingError, eventKey, type DocumentKind, type MarketplaceAdapter, type OrderActionResult, type PushEvent } from './adapter'
import type { PacketDimensions, PickupSlot } from './fulfilment-contract'
import { mockAdapter } from './mock'
import type { Logistics, MarketplaceMode, MarketStatus, NormalizedLine, NormalizedOrder } from './types'

// Amazon orders in the shared pipeline (SP-API Orders v0 polled, Easy Ship v2022-03-23, self-ship
// via Orders v0 confirmShipment). The unconfirmed paths and field names are marked below; check
// them against the sandbox before relying on them. Stock and listings stay in lib/amazon.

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

/** Amazon order status (and Easy Ship status) to ours. */
export function amazonStatus(o: any): MarketStatus {
  const easy = String(o?.EasyShipShipmentStatus ?? '')
  if (/^delivered$/i.test(easy)) return 'delivered'
  if (/^(returned|returningtoseller|returnedtoseller)$/i.test(easy)) return 'returned'
  switch (String(o?.OrderStatus)) {
    case 'Pending':
    case 'PendingAvailability':
      return 'created'
    case 'Shipped':
      return 'shipped'
    case 'Canceled':
    case 'Unfulfillable':
      return 'cancelled'
    default:
      return 'accepted'
  }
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
      return {
        lineId: String(i.OrderItemId),
        sku: String(i.SellerSKU),
        styleId: i.ASIN ?? null,
        title: i.Title ?? null,
        quantity: qty,
        unitPrice: Math.round(((amt(i.ItemPrice) ?? 0) / qty) * 100) / 100,
        unitTax: i.ItemTax ? Math.round(((amt(i.ItemTax) ?? 0) / qty) * 100) / 100 : null,
      }
    })
  const addr = order.ShippingAddress ?? {}
  const cancel = order.BuyerRequestedCancel?.IsBuyerRequestedCancel
  return {
    channel: 'amazon',
    externalOrderId: id,
    status: amazonStatus(order),
    rawStatus: String(order.OrderStatus ?? ''),
    eventAt: ts(order.LastUpdateDate),
    placedAt: ts(order.PurchaseDate),
    dispatchBy: ts(order.LatestShipDate),
    currency: order.OrderTotal?.CurrencyCode ?? 'INR',
    total: amt(order.OrderTotal),
    shipping: { city: addr.City ?? null, state: addr.StateOrRegion ?? null, postalCode: addr.PostalCode ?? null, country: addr.CountryCode ?? 'IN' },
    logistics: amazonLogistics(order),
    buyerCancelRequested: cancel == null ? null : String(cancel) === 'true',
    lines,
    raw: order,
  }
}

async function fetchOrders(since: string): Promise<any[]> {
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
  const out: any[] = []
  let nextToken: string | undefined
  do {
    const res = await spApiRequest('GET', `/orders/v0/orders/${encodeURIComponent(amazonOrderId)}/orderItems`, { query: nextToken ? { NextToken: nextToken } : {} })
    out.push(...(res?.payload?.OrderItems ?? []))
    nextToken = res?.payload?.NextToken
  } while (nextToken)
  return out
}

/** Orders updated since `since` as events, oldest first. Stops at the first failure and returns what it
 * has with the error, so the next run's cursor (the newest stored update) never skips an older order. */
export async function fetchAmazonOrderEvents(since: Date, max = MAX_ORDERS_PER_RUN): Promise<{ events: PushEvent[]; error?: string }> {
  const orders = (await fetchOrders(since.toISOString())).sort((a, b) => Date.parse(a.LastUpdateDate ?? 0) - Date.parse(b.LastUpdateDate ?? 0)).slice(0, max)
  const events: PushEvent[] = []
  for (const o of orders) {
    try {
      const items = await fetchItems(String(o.AmazonOrderId))
      await sleep(ITEMS_PAUSE_MS)
      events.push({
        key: eventKey('amazon', o.AmazonOrderId, o.OrderStatus, o.EasyShipShipmentStatus, o.LastUpdateDate),
        type: `order.${String(o.OrderStatus ?? 'update').toLowerCase()}`,
        externalOrderId: String(o.AmazonOrderId),
        occurredAt: ts(o.LastUpdateDate),
        payload: { order: o, items },
      })
    } catch (e) {
      return { events, error: e instanceof Error ? e.message : String(e) }
    }
  }
  return { events }
}

const DEFAULT_PACKET: PacketDimensions = { weightGrams: 500, lengthCm: 20, breadthCm: 15, heightCm: 5 }

function easyShipPackage(p?: Partial<PacketDimensions>) {
  const d = { ...DEFAULT_PACKET, ...Object.fromEntries(Object.entries(p ?? {}).filter(([, v]) => Number(v) > 0)) }
  return {
    packageDimensions: { length: d.lengthCm, width: d.breadthCm, height: d.heightCm, unit: 'CM' },
    packageWeight: { value: d.weightGrams, unit: 'GRAMS' },
  }
}

// Unconfirmed: Easy Ship v2022-03-23 time-slot listing path and response keys (timeSlots vs handoverSlots).
async function listSlots(amazonOrderId: string, packet?: Partial<PacketDimensions>): Promise<(PickupSlot & { handoverMethod?: string })[]> {
  const creds = await resolveAmazonCreds()
  const res = await spApiRequest('POST', '/easyShip/2022-03-23/timeSlot', { body: { marketplaceId: creds.marketplaceId, amazonOrderId, ...easyShipPackage(packet) } })
  const list: any[] = res?.timeSlots ?? res?.handoverSlots ?? []
  return list
    .map(s => ({ id: String(s.slotId ?? ''), start: ts(s.startTime ?? s.handoverSlot?.startTime) ?? '', end: ts(s.endTime ?? s.handoverSlot?.endTime) ?? '', handoverMethod: s.handoverMethod }))
    .filter(s => s.id && s.start)
}

// Unconfirmed: the Reports API type that carries Easy Ship labels, and its option name.
const EASYSHIP_DOCS_REPORT = 'GET_EASYSHIP_DOCUMENTS'

async function easyShipLabel(amazonOrderId: string, reportRef?: string): Promise<Buffer> {
  const creds = await resolveAmazonCreds()
  let id = reportRef
  if (!id) {
    const created = await spApiRequest('POST', '/reports/2021-06-30/reports', {
      body: { reportType: EASYSHIP_DOCS_REPORT, marketplaceIds: [creds.marketplaceId], reportOptions: { amazonOrderId } },
    })
    id = created?.reportId ? String(created.reportId) : undefined
    if (!id) throw new Error('Amazon returned no report id for the label.')
  }
  for (let i = 0; i < 6; i++) {
    const r = await spApiRequest('GET', `/reports/2021-06-30/reports/${encodeURIComponent(id)}`)
    if (r?.processingStatus === 'DONE' && r.reportDocumentId) {
      const doc = await spApiRequest('GET', `/reports/2021-06-30/documents/${encodeURIComponent(r.reportDocumentId)}`)
      if (!doc?.url) throw new Error('Amazon returned no label link.')
      const res = await fetch(doc.url)
      if (!res.ok) throw new Error(`Label download failed (${res.status})`)
      const buf = Buffer.from(await res.arrayBuffer())
      return doc.compressionAlgorithm === 'GZIP' ? gunzipSync(buf) : buf
    }
    if (r?.processingStatus === 'CANCELLED' || r?.processingStatus === 'FATAL') throw new Error(`Amazon could not prepare the label (${r.processingStatus}).`)
    await sleep(3000)
  }
  throw new DocumentPendingError(id, 'Amazon is still preparing the label; try again in a minute.')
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
        const c = await resolveAmazonCreds()
        await spApiRequest('GET', '/orders/v0/orders', { query: { MarketplaceIds: c.marketplaceId, LastUpdatedAfter: new Date(Date.now() - 3_600_000 * 24).toISOString(), MaxResultsPerPage: '1' } })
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
          const creds = await resolveAmazonCreds()
          const slots = await listSlots(input.externalOrderId, input.packet)
          const slot = slots.find(s => s.id === input.pickupSlotId)
          if (!slot) return { ok: false, message: 'That pickup slot is no longer available; pick another.' }
          // Unconfirmed: createScheduledPackage body (slot goes under packageDetails.packageTimeSlot).
          const res = await spApiRequest('POST', '/easyShip/2022-03-23/package', {
            body: {
              marketplaceId: creds.marketplaceId,
              amazonOrderId: input.externalOrderId,
              packageDetails: { packageTimeSlot: { slotId: slot.id, ...(slot.handoverMethod ? { handoverMethod: slot.handoverMethod } : {}) }, ...easyShipPackage(input.packet) },
            },
          })
          const packageId = res?.scheduledPackageId?.packageId ?? res?.packageId ?? null
          const at = res?.packageDetails?.packageTimeSlot
          return {
            ok: true,
            status: 'ready_to_dispatch',
            shipment: { packetId: packageId ? String(packageId) : null, pickupSlotStart: ts(at?.startTime) ?? slot.start, pickupSlotEnd: ts(at?.endTime) ?? slot.end, lineIds: input.lineIds ?? [] },
            message: 'Pickup scheduled; the label is ready to download once Amazon prepares it.',
            raw: res,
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
            carrierName: input.tracking.courier,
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
