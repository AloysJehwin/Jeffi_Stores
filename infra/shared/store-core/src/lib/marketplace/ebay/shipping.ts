import type { TrackingInput } from '../fulfilment-contract'
import { EBAY_CARRIERS } from './config'
import { EbayError, type EbayClient } from './client'

// Our own courier's carrier and tracking number go to eBay when the order leaves (eBay gives an Indian
// seller no label). The first parcel uses shipping_fulfillment; every further parcel create_additional,
// because a second plain call for the same lines replaces the first. Since 31 Aug 2026 every parcel to
// the US, UK and Germany needs a courier scan, so carrier and number are always required.

type Obj = Record<string, any>

/** eBay's carrier code for the courier staff typed; an eBay code passes as it is. */
export function ebayCarrierCode(courier: string): string {
  const name = courier.trim()
  const known = EBAY_CARRIERS[name.toLowerCase()]
  if (known) return known
  if (Object.values(EBAY_CARRIERS).includes(name)) return name
  throw new EbayError(`eBay does not know the courier "${name.slice(0, 40)}". Choose a courier eBay lists (for example FedEx, DHL, Aramex, India Post, UPS).`, 0)
}

/** Letters and digits only, as eBay asks. */
export function ebayTrackingNumber(raw: string): string {
  const n = raw.replace(/[^A-Za-z0-9]/g, '')
  if (!n) throw new EbayError('The tracking number is empty. eBay needs the courier\'s tracking number for every parcel.', 0)
  return n
}

export interface EbayParcel {
  orderId: string
  lines: { lineItemId: string; quantity: number }[]
  tracking: TrackingInput
  now?: Date
}

/** Existing parcels of an order. */
export async function ebayFulfillments(client: EbayClient, orderId: string): Promise<Obj[]> {
  const body = await client.json({ api: 'fulfillment', path: `/sell/fulfillment/v1/order/${encodeURIComponent(orderId)}/shipping_fulfillment` })
  return Array.isArray(body?.fulfillments) ? body.fulfillments : []
}

/** Sends one parcel; a further parcel for lines already shipped goes as an additional one. Returns eBay's fulfillment id. */
export async function shipEbayParcel(client: EbayClient, p: EbayParcel): Promise<{ fulfillmentId: string | null; additional: boolean }> {
  if (!p.lines.length) throw new EbayError('Choose at least one item of the order for this parcel.', 0)
  const body = {
    lineItems: p.lines.map(l => ({ lineItemId: l.lineItemId, quantity: Math.max(1, Math.floor(l.quantity)) })),
    shippedDate: new Date(p.tracking.shipDate ?? (p.now ?? new Date()).toISOString()).toISOString(),
    shippingCarrierCode: ebayCarrierCode(p.tracking.courier),
    trackingNumber: ebayTrackingNumber(p.tracking.trackingNumber),
  }
  const earlier = await ebayFulfillments(client, p.orderId)
  const sent = new Set(earlier.flatMap(f => (Array.isArray(f.lineItems) ? f.lineItems.map((l: Obj) => String(l.lineItemId)) : [])))
  const same = earlier.some(f => String(f.shipmentTrackingNumber ?? '') === body.trackingNumber)
  if (same) return { fulfillmentId: earlier.find(f => String(f.shipmentTrackingNumber ?? '') === body.trackingNumber)?.fulfillmentId ?? null, additional: false }
  const additional = body.lineItems.some(l => sent.has(l.lineItemId))
  const path = `/sell/fulfillment/v1/order/${encodeURIComponent(p.orderId)}/shipping_fulfillment${additional ? '/create_additional' : ''}`
  const res = await client.raw({ api: 'fulfillment', path, method: 'POST', body })
  const location = res.headers.get('location') ?? ''
  return { fulfillmentId: location.split('/').filter(Boolean).pop() ?? res.body?.fulfillmentId ?? null, additional }
}
