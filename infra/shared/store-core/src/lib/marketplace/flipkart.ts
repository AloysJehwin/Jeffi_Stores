import { createHash, timingSafeEqual } from 'crypto'
import type { MarketplaceCreds } from '@/lib/integrations/resolve'
import { RETURN_DECISIONS, eventKey, type DocumentKind, type InventoryResult, type ListingRow, type ListingTaskResult, type MarketplaceAdapter, type MarketplaceDocument, type OrderActionInput, type OrderActionResult, type PushEvent, type ReturnActionInput } from './adapter'
import { endpointUrl, resolveEndpoints, type ResolvedEndpoints } from './endpoints'
import { flipkartAccessToken, flipkartAppKeys, flipkartTokenKey } from './flipkart-auth'
import { decideReturn, returnResult } from './flipkart-returns'
import { handoverGroups, istDate, istDateTime, logMultiUnitPrice, logShapeOnce, selfShipVendors } from './flipkart-shapes'
import type { PacketDimensions } from './fulfilment-contract'
import { MarketplaceApiError, marketplaceJson, marketplaceRequest } from './http'
import { ACTION_STATUS, chunk, eventsFrom, normalizeRecord, pick, pickArr, pickNum, pickStr, readDocument, type PushMap } from './mapping'
import type { Logistics } from './types'

// Flipkart Marketplace Seller API v3 (seller.flipkart.com/api-docs). Our "order" is a Flipkart
// shipment: actions, labels and dispatch all key on the shipment id. Orders arrive approved, so accept
// is a no-op; pack sends tax and parcel size (Flipkart then makes the label and invoice), then
// ready-to-dispatch and one manifest per courier group. Notifications need a Seller Hub ticket (VAPT +
// NDA), so the sync cron also polls shipments and returns. A notification only names what changed, so
// hydrate() reads the current shipment before normalising. Self-ship shipments (our own courier) are
// dispatched with tracking and marked delivered by call. Pushes are signed (FKLOGIN), not token-checked.

// confirm against a live payload: line price per unit or per line, notification attribute names,
// return status values, listing package weight unit.
export const FLIPKART_MAP = {
  push: {
    list: ['shipments'],
    eventId: [],
    eventType: ['eventType'],
    orderId: ['shipmentId'],
    status: ['eventType', 'status'],
    eventAt: ['timestamp', 'updatedAt'],
    placedAt: ['orderDate'],
    acceptBy: [],
    dispatchBy: ['dispatchByDate'],
    total: [],
    invoiceRef: ['invoiceNumber'],
    city: ['deliveryAddress.city'],
    state: ['deliveryAddress.state'],
    postalCode: ['deliveryAddress.pinCode', 'deliveryAddress.pincode'],
    lines: ['orderItems'],
    packetId: ['shipmentId'],
    tracking: ['trackingId'],
    courier: ['courier'],
    trackingUrl: [],
    manifestId: [],
    line: {
      id: ['orderItemId'],
      sku: ['sku'],
      styleId: ['fsn'],
      title: ['title', 'productTitle'],
      size: [],
      colour: [],
      quantity: ['quantity'],
      price: ['priceComponents.sellingPrice', 'sellingPrice'],
      tax: [],
      mrp: [],
      status: ['status'],
    },
    return: {
      id: ['returnId'],
      type: ['returnType', 'source'],
      status: ['returnStatus', 'eventType'],
      reason: ['reason', 'returnReason'],
      lineIds: ['returnLineIds'],
      refund: [],
      tracking: ['returnTrackingId'],
    },
    statuses: {
      APPROVED: 'accepted',
      PACKING_IN_PROGRESS: 'accepted',
      FORM_FAILED: 'accepted',
      PACKED: 'packed',
      READY_TO_DISPATCH: 'ready_to_dispatch',
      PICKUP_COMPLETE: 'shipped',
      SHIPPED: 'shipped',
      DELIVERED: 'delivered',
      COMPLETED: 'delivered',
      CANCELLED: 'cancelled',
      RETURN_REQUESTED: 'returned',
      RETURNED: 'returned',
      SHIPMENT_CREATED: 'accepted',
      SHIPMENT_PACKED: 'packed',
      SHIPMENT_READY_TO_DISPATCH: 'ready_to_dispatch',
      SHIPMENT_PICKUP_COMPLETE: 'shipped',
      SHIPMENT_SHIPPED: 'shipped',
      SHIPMENT_DELIVERED: 'delivered',
      SHIPMENT_CANCELLED: 'cancelled',
      RETURN_CREATED: 'returned',
      RETURN_PICKED_UP: 'returned',
      RETURN_COMPLETED: 'returned',
      RETURN_CANCELLED: 'returned',
    },
    returnStatuses: {
      RETURN_CREATED: 'initiated',
      CREATED: 'initiated',
      REQUESTED: 'initiated',
      RETURN_REQUESTED: 'initiated',
      APPROVED: 'initiated',
      RETURN_PICKED_UP: 'in_transit',
      PICKED_UP: 'in_transit',
      IN_TRANSIT: 'in_transit',
      RETURN_COMPLETED: 'received',
      COMPLETED: 'received',
      DELIVERED: 'received',
      RETURN_CANCELLED: 'cancelled',
      CANCELLED: 'cancelled',
      REJECTED: 'cancelled',
    },
  } satisfies PushMap,
  /** Notifications that change nothing we track; the next poll carries any new dates. */
  ignoredEvents: ['shipment_hold', 'shipment_unhold', 'shipment_dispatch_dates_changed', 'shipment_form_failed', 'return_item_tracking_id_update', 'return_expected_date_changed'],
  cancelReasons: ['not_enough_inventory', 'cannot_procure_item', 'b2b_order'],
  cancellationTypes: ['sellerCancellation', 'buyerCancellation', 'marketplaceCancellation'],
  returnSources: ['customer_return', 'courier_return'],
  gstSlabs: [0, 3, 5, 12, 18, 28, 40],
  paths: {
    handoverCounts: '/sellers/v3/shipments/handover/counts',
    selfShipVendors: '/sellers/v3/shipments/selfShip/vendors',
  },
  pollPages: 25,
  signatureSkewMs: 15 * 60_000,
} as const

type Obj = Record<string, any>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : [])

/** A notification, polled shipment or return flattened so the pickers find order items, tracking and
 * the shipment a return belongs to at the top level. A return whose shipment isn't named gets the
 * placeholder id "return:<returnId>", which hydrate() resolves. */
export function flipkartRecord(r: Obj): Obj {
  const a = isObj(r.attributes) ? r.attributes : {}
  const items = arr(r.orderItems).length ? arr(r.orderItems) : arr(a.orderItems)
  let returnItems = arr(r.returnItems).length ? arr(r.returnItems) : arr(a.returnItems)
  if (!returnItems.length && r.returnId && r.orderItemId) returnItems = [r]
  const first = returnItems[0] ?? {}
  const sub = arr(r.subShipments)[0] ?? arr(a.subShipments)[0] ?? {}
  const courier = sub.courierDetails?.deliveryDetails ?? sub.courierDetails?.pickupDetails ?? {}
  const returnId = r.returnId ?? a.returnId ?? first.returnId ?? null
  const out: Obj = {
    ...a,
    ...r,
    orderItems: items,
    shipmentId: r.shipmentId ?? a.shipmentId ?? first.shipmentId ?? (returnId ? `return:${returnId}` : null),
    orderDate: r.orderDate ?? a.orderDate ?? items[0]?.orderDate ?? first.orderDate ?? null,
  }
  if (!returnId) {
    out.trackingId = r.trackingId ?? a.trackingId ?? courier.trackingId ?? null
    out.courier = r.courier ?? a.courier ?? courier.vendorName ?? null
    return out
  }
  // A return record's own status and tracking are not the shipment's.
  const source = r.source ?? a.source ?? first.source
  out.returnId = returnId
  out.returnStatus = r.returnStatus ?? r.status ?? a.status ?? first.status ?? null
  out.returnType = source ? (/courier/i.test(String(source)) ? 'rto' : 'customer') : r.returnType ?? null
  out.returnLineIds = returnItems.length ? returnItems.map(i => i.orderItemId).filter(Boolean) : pickArr(r, ['returnLineIds'])
  out.returnTrackingId = r.returnTrackingId ?? a.trackingId ?? first.trackingId ?? null
  out.reason = r.reason ?? a.reason ?? first.reason ?? null
  out.updatedAt = r.updatedAt ?? r.updatedDate ?? first.updatedDate ?? null
  delete out.status
  delete out.trackingId
  delete out.courier
  return out
}

const sha1 = (s: string) => createHash('sha1').update(s, 'utf8').digest()

/** Flipkart's notification signature: X-Authorization "FKLOGIN " + base64(appId:sig), where sig is the
 * SHA-1 of date (epoch seconds) + notification URL + method + app secret. Hex per Flipkart's sample;
 * base64, and the date as the header sent it, are accepted too. */
export function flipkartSignatureValid(
  input: { headers: Headers; url: string; method: string },
  fields: { app_id?: string; app_secret?: string },
  now = Date.now()
): boolean {
  if (!fields.app_id || !fields.app_secret) return false
  const h = input.headers
  const date = h.get('x-date') ?? h.get('x_date')
  const auth = h.get('x-authorization') ?? h.get('x_authorization')
  if (!date || !auth?.startsWith('FKLOGIN ')) return false
  const at = /^\d{10}$/.test(date) ? Number(date) * 1000 : /^\d{13}$/.test(date) ? Number(date) : Date.parse(date)
  if (!Number.isFinite(at) || Math.abs(now - at) > FLIPKART_MAP.signatureSkewMs) return false
  const decoded = Buffer.from(auth.slice(8).trim(), 'base64').toString('utf8')
  const sep = decoded.indexOf(':')
  if (sep < 0 || decoded.slice(0, sep) !== fields.app_id) return false
  const presented = decoded.slice(sep + 1).trim()
  const asBytes = /^[0-9a-f]{40}$/i.test(presented) ? Buffer.from(presented, 'hex') : Buffer.from(presented, 'base64')
  return [String(Math.floor(at / 1000)), date].some(d => {
    const expected = sha1(`${d}${input.url}${input.method.toUpperCase()}${fields.app_secret}`)
    return asBytes.length === expected.length && timingSafeEqual(asBytes, expected)
  })
}

/** Events from a notification body or a page of polled shipments or returns. */
export function flipkartEvents(body: unknown, source: 'push' | 'poll' = 'push'): PushEvent[] {
  const records = Array.isArray(body) ? arr(body) : isObj(body) && Array.isArray(body.shipments) ? arr(body.shipments) : isObj(body) ? [body] : []
  const relevant = records.filter(r => !(FLIPKART_MAP.ignoredEvents as readonly string[]).includes(String(r.eventType ?? '')))
  if (records.length && !relevant.length) return []
  const events = eventsFrom('flipkart', relevant.map(flipkartRecord), FLIPKART_MAP.push)
  // A polled record has no event id; its key changes only when Flipkart updates it.
  const returnPart = (e: PushEvent) => {
    const id = pickStr(e.payload, ['returnId'])
    return id ? [id, pickStr(e.payload, ['status', 'returnStatus'])] : []
  }
  return source === 'poll'
    ? events.map(e => ({ ...e, key: eventKey('flipkart', 'poll', e.externalOrderId, pickStr(e.payload, ['updatedAt']), JSON.stringify(pickArr(e.payload, ['orderItems']).map(i => pick(i, ['status']))), ...returnPart(e)) }))
    : events
}

/** Who ships it: Flipkart's warehouse (FBF), our courier (SELF) or E-kart. Null when the record doesn't say. */
export function flipkartLogistics(rec: unknown): Logistics | null {
  const profiles = pickArr(rec, ['orderItems']).map(i => pickStr(i, ['serviceProfile']))
  if (profiles.length && profiles.every(p => p?.toUpperCase() === 'FBF')) return 'fba'
  const type = pickStr(rec, ['shipmentType'])
  return type ? (type.toUpperCase() === 'SELF' ? 'self' : 'marketplace') : null
}

const failedRow = (row: unknown) => /^fail/i.test(pickStr(row, ['processingStatus', 'status']) ?? '') || !!pickStr(row, ['errorCode'])

const errorsOf = (hit: unknown) =>
  pickArr(hit, ['errors'])
    .map(e => pickStr(e, ['description', 'message', 'code']))
    .filter(Boolean)
    .join('; ')

/** The result row for a shipment: listed under `shipments`, or the body itself (self-ship delivery). */
const shipmentResult = (res: unknown, shipmentId: string) => {
  const rows = pickArr(res, ['shipments'])
  return rows.find(r => pickStr(r, ['shipmentId']) === shipmentId) ?? rows[0] ?? (isObj(res) ? res : null)
}

const liveItems = (shipment: Obj) => arr(shipment.orderItems).filter(i => !/^cancel/i.test(String(i.status ?? '')))

function cancelReason(text = ''): string {
  const exact = FLIPKART_MAP.cancelReasons.find(r => r === text)
  if (exact) return exact
  if (/b2b/i.test(text)) return 'b2b_order'
  return /procure|supplier|damage|in time/i.test(text) ? 'cannot_procure_item' : 'not_enough_inventory'
}

const rateFromTaxCode = (code: unknown) => {
  const m = /^GST_(\d+(?:\.\d+)?)$/i.exec(String(code ?? ''))
  return m ? Number(m[1]) : null
}

/** The packed parcel in cm and kg: what was entered, else the listing's package. */
function parcel(entered: Partial<PacketDimensions> | undefined, listing: Obj | undefined) {
  if (entered?.weightGrams && entered.lengthCm && entered.breadthCm && entered.heightCm)
    return { length: entered.lengthCm, breadth: entered.breadthCm, height: entered.heightCm, weight: Math.round(entered.weightGrams) / 1000 }
  const pack = arr(listing?.packages)[0]
  const d = pack?.dimensions
  const size = { length: Number(d?.length), breadth: Number(d?.breadth), height: Number(d?.height), weight: Number(pack?.weight) }
  return Object.values(size).every(v => v > 0) ? size : null
}

const taxCode = (a: ListingRow['attributes']) => {
  const code = pickStr(a, ['tax_code'])
  if (code && /^GST_/i.test(code)) return code
  const rate = pickNum(a, ['gst_rate', 'GST'])
  return rate != null && (FLIPKART_MAP.gstSlabs as readonly number[]).includes(rate) ? `GST_${rate}` : null
}

const COUNTRIES: Record<string, string> = { india: 'IN', china: 'CN', 'united states': 'US', usa: 'US', 'united kingdom': 'GB', germany: 'DE', japan: 'JP', bangladesh: 'BD', vietnam: 'VN', 'south korea': 'KR', italy: 'IT', thailand: 'TH', taiwan: 'TW' }

/** Legal Metrology fields Flipkart wants on a new listing, from the product's details. */
function addressLabel(a: ListingRow['attributes']): Obj | null {
  const joined = (name: string, address: string) => [pickStr(a, [name]), pickStr(a, [address])].filter(Boolean).join(', ')
  const country = pickStr(a, ['country_of_origin']) ?? ''
  const code = /^[A-Z]{2}$/.test(country) ? country : COUNTRIES[country.toLowerCase()]
  const manufacturer = joined('manufacturer_name', 'manufacturer_address')
  const packer = joined('packer_name', 'packer_address')
  const importer = joined('importer_name', 'importer_address')
  const label = {
    ...(manufacturer ? { manufacturer_details: [manufacturer] } : {}),
    ...(packer ? { packer_details: [packer] } : {}),
    ...(importer && code !== 'IN' ? { importer_details: [importer] } : {}),
    ...(code ? { countries_of_origin: [code] } : {}),
  }
  return Object.keys(label).length ? label : null
}

const stockOf = (a: ListingRow['attributes']) => Math.max(0, Math.round(pickNum(a, ['inventory', 'quantity', 'stock']) ?? 0))

const listingValues = (r: ListingRow) => ({
  productId: r.styleId ?? pickStr(r.attributes, ['product_id', 'fsn', 'FSN']),
  mrp: pickNum(r.attributes, ['mrp', 'MRP']),
  price: pickNum(r.attributes, ['selling_price', 'sellingPrice', 'price']),
  hsn: pickStr(r.attributes, ['hsn', 'HSN', 'hsn_code']),
  tax: taxCode(r.attributes),
})

const FULFILMENT = { dispatch_sla: 2, shipping_provider: 'FLIPKART', procurement_type: 'REGULAR' }
const NO_FEES = { local: 0, zonal: 0, national: 0, currency: 'INR' }

function newListing(r: ListingRow, locationId: string): Obj {
  const a = r.attributes
  const v = listingValues(r)
  const grams = pickNum(a, ['weight_grams'])
  const size = {
    length: pickNum(a, ['length_cm', 'length', 'package_length']),
    breadth: pickNum(a, ['breadth_cm', 'breadth', 'width', 'package_breadth']),
    height: pickNum(a, ['height_cm', 'height', 'package_height']),
  }
  const weight = pickNum(a, ['weight', 'package_weight']) ?? (grams ? grams / 1000 : null)
  const label = addressLabel(a)
  return {
    product_id: v.productId,
    price: { mrp: v.mrp, selling_price: v.price, currency: 'INR' },
    tax: { hsn: v.hsn, tax_code: v.tax },
    listing_status: 'ACTIVE',
    fulfillment_profile: 'NON_FBF',
    fulfillment: { ...FULFILMENT, dispatch_sla: pickNum(a, ['dispatch_sla', 'procurement_sla']) ?? FULFILMENT.dispatch_sla },
    shipping_fees: NO_FEES,
    ...(size.length && size.breadth && size.height && weight ? { packages: [{ name: r.sku, dimensions: size, weight }] } : {}),
    locations: [{ id: locationId, status: 'ENABLED', inventory: stockOf(a) }],
    ...(label ? { address_label: label } : {}),
  }
}

/** An existing listing keeps its locations, stock, packages and fulfilment as set on Flipkart. */
function listingUpdate(r: ListingRow, live: Obj, locationId: string): Obj {
  const v = listingValues(r)
  const locations = arr(live.locations).map(l => ({ id: l.id, status: l.status ?? 'ENABLED', inventory: l.inventory ?? 0 }))
  return {
    product_id: live.product_id ?? v.productId,
    price: { mrp: v.mrp ?? live.price?.mrp, selling_price: v.price ?? live.price?.flipkart_selling_price ?? live.price?.selling_price, currency: 'INR' },
    tax: { hsn: v.hsn ?? live.tax?.hsn, tax_code: v.tax ?? live.tax?.tax_code },
    listing_status: 'ACTIVE',
    fulfillment_profile: live.fulfillment_profile ?? 'NON_FBF',
    fulfillment: live.fulfillment ?? FULFILMENT,
    shipping_fees: live.shipping_fees ?? NO_FEES,
    packages: arr(live.packages).length ? live.packages : undefined,
    locations: locations.length ? locations : [{ id: locationId, status: 'ENABLED', inventory: stockOf(r.attributes) }],
    address_label: live.address_label ?? addressLabel(r.attributes) ?? undefined,
  }
}

/** The same listing off sale: everything stays as it is on Flipkart, with no stock. */
const listingOff = (sku: string, live: Obj, locationId: string): Obj => {
  const same = listingUpdate({ sku, attributes: {} }, live, locationId)
  return { ...same, listing_status: 'INACTIVE', locations: same.locations.map((l: Obj) => ({ ...l, inventory: 0 })) }
}

async function mergePdfs(docs: MarketplaceDocument[], filename: string): Promise<MarketplaceDocument> {
  if (docs.length === 1) return { ...docs[0], filename }
  const { PDFDocument } = await import('pdf-lib')
  const out = await PDFDocument.create()
  for (const doc of docs) {
    const src = await PDFDocument.load(doc.body)
    for (const page of await out.copyPages(src, src.getPageIndices())) out.addPage(page)
  }
  return { contentType: 'application/pdf', filename, body: Buffer.from(await out.save()) }
}

/** The Flipkart adapter for a store's sandbox or live credentials. */
export function flipkartAdapter(creds: Pick<MarketplaceCreds, 'mode' | 'fields' | 'endpoints'>): MarketplaceAdapter {
  const mode = creds.mode === 'sandbox' ? 'sandbox' : 'live'
  const f = creds.fields ?? {}
  const ep: ResolvedEndpoints = resolveEndpoints('flipkart', creds)
  const locationId = f.location_id ?? ''
  const signedIn = !!f.refresh_token
  const app = flipkartAppKeys(f)
  const tokenKey = flipkartTokenKey(ep, f)
  const getToken = (force: boolean) => flipkartAccessToken(ep, f, force)

  const base = { auth: { getToken, header: ep.headers.auth, scheme: ep.headers.authScheme }, paceKey: tokenKey, perSecond: ep.rateLimit.perSecond }
  const get = <T = any>(url: string) => marketplaceJson<T>({ ...base, url })
  const post = (url: string, body: unknown) => marketplaceJson({ ...base, url, method: 'POST', body })
  const action = (name: string) => endpointUrl(ep, 'orderAction', { action: name })
  const query = (params: Record<string, string>) => new URLSearchParams(params).toString()

  const pdf = async (url: string, method: 'GET' | 'POST', filename: string, body?: unknown) => {
    const res = await marketplaceRequest({ ...base, url, method, body, headers: { Accept: 'application/pdf, application/octet-stream, application/json' } })
    return readDocument(res, filename, { base64: ['data', 'pdf'], url: ['url', 'downloadUrl'] })
  }

  /** The next page Flipkart names, kept on the API host. */
  const nextPage = (next: unknown): string | null => {
    if (typeof next !== 'string' || !next) return null
    const url = next.startsWith('https://') ? next : `${ep.base}${next.startsWith('/sellers') ? '' : '/sellers'}${next.startsWith('/') ? '' : '/'}${next}`
    return url.startsWith(`${ep.base}/`) ? url : null
  }

  const shipmentsBy = async (key: 'shipmentIds' | 'orderItemIds', ids: string[]) =>
    arr((await get(`${endpointUrl(ep, 'shipmentDetails')}?${key}=${ids.map(encodeURIComponent).join(',')}`))?.shipments)
  const snapshot = async (id: string): Promise<Obj | null> => (await shipmentsBy('shipmentIds', [id])).find(s => String(s.shipmentId) === id) ?? null
  const mustSnapshot = async (id: string) => {
    const s = await snapshot(id)
    if (!s) throw new MarketplaceApiError(`Flipkart returned no shipment ${id}`, 404, '')
    return s
  }
  /** Addresses and courier tracking, which the shipment list leaves out. */
  const detail = async (id: string): Promise<Obj | null> => arr((await get(`${endpointUrl(ep, 'shipmentDetails')}/${encodeURIComponent(id)}`))?.shipments)[0] ?? null
  /** City, state and PIN only: enough for GST, nothing about the buyer. */
  const shipTo = (d: Obj | null): Obj => {
    const a = d?.deliveryAddress
    return isObj(a) ? { deliveryAddress: { city: a.city ?? null, state: a.stateName || a.state || null, pinCode: a.pincode ?? a.pinCode ?? null } } : {}
  }

  const hydrateShipment = async (event: PushEvent, p: Obj): Promise<PushEvent> => {
    const id = pickStr(p, ['shipmentId'])
    if (!id) return event
    // A polled shipment is current already; a notification only names it.
    const current = p.eventType || !arr(p.orderItems).length ? await mustSnapshot(id) : p
    const d = await detail(id).catch(() => null)
    logMultiUnitPrice(current.orderItems)
    const record = flipkartRecord({ ...current, shipmentType: current.shipmentType ?? p.shipmentType, subShipments: arr(d?.subShipments).length ? d!.subShipments : current.subShipments })
    return { ...event, payload: { ...record, ...shipTo(d) } }
  }

  const returnById = async (returnId: string, type: string | null): Promise<Obj | null> => {
    const sources = type === 'rto' ? [...FLIPKART_MAP.returnSources].reverse() : [...FLIPKART_MAP.returnSources]
    for (const source of sources) {
      const items = arr((await get(`${endpointUrl(ep, 'returnsList')}?${query({ source, returnIds: returnId })}`))?.returnItems)
      if (items.length) return flipkartRecord({ ...items[0], source, returnItems: items })
    }
    return null
  }

  /** The return's forward shipment, naming only the lines coming back so the rest of the order stands. */
  const hydrateReturn = async (event: PushEvent, p: Obj): Promise<PushEvent> => {
    const returnId = String(p.returnId)
    const named = pickStr(p, ['shipmentId'])
    let shipmentId = named?.startsWith('return:') ? null : named
    let lineIds = pickArr(p, ['returnLineIds']).map(String)
    let found: Obj | null = null
    if (!shipmentId || !lineIds.length || !p.returnType) {
      found = await returnById(returnId, pickStr(p, ['returnType']))
      if (!lineIds.length) lineIds = pickArr(found, ['returnLineIds']).map(String)
      const theirs = pickStr(found, ['shipmentId'])
      if (!shipmentId && theirs && !theirs.startsWith('return:')) shipmentId = theirs
    }
    let forward = shipmentId ? await snapshot(shipmentId) : null
    if (!forward && lineIds.length) forward = (await shipmentsBy('orderItemIds', lineIds))[0] ?? null
    if (!forward) throw new MarketplaceApiError(`Flipkart returned no shipment for return ${returnId}`, 404, '')
    const returnStatus = p.returnStatus ?? p.eventType ?? found?.returnStatus ?? null
    const cancelled = /cancel|reject/i.test(String(returnStatus ?? ''))
    const lines = cancelled ? [] : arr(forward.orderItems).filter(i => lineIds.includes(String(i.orderItemId)))
    const d = await detail(String(forward.shipmentId)).catch(() => null)
    const payload: Obj = {
      ...p,
      returnStatus,
      returnType: p.returnType ?? found?.returnType ?? null,
      reason: p.reason ?? found?.reason ?? null,
      returnTrackingId: p.returnTrackingId ?? found?.returnTrackingId ?? null,
      // Self-ship returns take extra steps, so the order needs to know how it shipped.
      shipmentType: p.shipmentType ?? forward.shipmentType ?? d?.shipmentType,
      shipmentId: forward.shipmentId,
      orderDate: p.orderDate ?? arr(forward.orderItems)[0]?.orderDate ?? null,
      returnLineIds: lineIds,
      orderItems: lines.map(i => ({ ...i, status: 'RETURNED' })),
      ...shipTo(d),
    }
    delete payload.eventType
    return { ...event, externalOrderId: String(forward.shipmentId), payload }
  }

  const document = async (kind: DocumentKind, externalOrderId: string, ref?: string) => {
    if (kind === 'manifest') return manifestPdf(`flipkart-manifest-${ref ?? 'today'}.pdf`)
    const shipmentId = ref ?? externalOrderId
    return pdf(endpointUrl(ep, kind, { packetId: shipmentId }), 'GET', `flipkart-${kind}-${shipmentId}.pdf`)
  }

  /** Flipkart manifests everything waiting at the location, one PDF per courier group. */
  const manifestPdf = async (filename: string): Promise<MarketplaceDocument> => {
    const res: any = await get(`${ep.base}${FLIPKART_MAP.paths.handoverCounts}?${query({ locationId })}`)
    logShapeOnce('handover counts', res)
    const groups = handoverGroups(res)
    if (!groups.length) throw new Error('Flipkart has no shipments waiting for handover at this location.')
    const docs: MarketplaceDocument[] = []
    for (const g of groups) {
      const params = { vendorGroupCode: g.vendorGroupCode, locationId, isMps: !!g.isMps, ...(g.isMps ? { pickupDate: istDate() } : {}) }
      docs.push(await pdf(endpointUrl(ep, 'manifest'), 'POST', filename, { params }))
    }
    return mergePdfs(docs, filename)
  }

  /** The seller's listing per SKU (FSN as product_id, price, tax, locations, packages). */
  const listings = async (skus: string[]): Promise<Obj> => {
    const out: Obj = {}
    for (const batch of chunk(skus, ep.batch.listings)) {
      const res = await post(endpointUrl(ep, 'listingTask'), { sku_ids: batch })
      const available = isObj(res?.available) ? res.available : isObj(res) ? res : {}
      for (const sku of batch) if (isObj(available[sku])) out[sku] = available[sku]
    }
    return out
  }

  const packShipment = async (input: OrderActionInput): Promise<Obj | string> => {
    const id = input.externalOrderId
    const shipment = await mustSnapshot(id)
    const items = liveItems(shipment)
    if (!items.length) return 'Flipkart has nothing left to pack on this shipment.'
    const listed = await listings(items.map(i => String(i.sku)).filter(Boolean))
    const taxItems = items.map(i => ({ orderItemId: i.orderItemId, taxRate: input.lineTaxRates?.[String(i.orderItemId)] ?? rateFromTaxCode(listed[i.sku]?.tax?.tax_code), quantity: i.quantity ?? 1 }))
    const untaxed = items.filter((_, n) => taxItems[n].taxRate == null).map(i => i.sku)
    if (untaxed.length) return `Set the GST % on the product for ${untaxed.join(', ')}.`
    const size = parcel(input.packet, listed[items[0]?.sku])
    if (!size) return `Set the package weight and size on the Flipkart listing for ${items[0].sku}, then pack again.`
    const subs = arr(shipment.subShipments).length ? arr(shipment.subShipments) : [{ subShipmentId: 'SS-1' }]
    return {
      shipmentId: id,
      locationId: shipment.locationId ?? locationId,
      taxItems,
      invoices: [...new Set(items.map(i => i.orderId).filter(Boolean))].map(orderId => ({ orderId, invoiceDate: istDate() })),
      subShipments: subs.map(s => ({ subShipmentId: s.subShipmentId, dimensions: size })),
    }
  }

  const selfShipVendor = async (courier: string) => {
    const res: any = await get(`${ep.base}${FLIPKART_MAP.paths.selfShipVendors}`).catch(() => null)
    if (res) logShapeOnce('self-ship vendors', res)
    const list = selfShipVendors(res)
    if (!list.length) return { name: courier, code: courier }
    const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
    const hit = list.find(v => v.aliases.some(x => x && norm(x) === norm(courier)))
    return hit ? { name: hit.name ?? courier, code: hit.code ?? courier } : null
  }

  const outcome = (res: unknown, id: string, status: OrderActionResult['status'], message?: string): OrderActionResult => {
    const row = shipmentResult(res, id)
    const ok = !failedRow(row)
    return { ok, status, message: pickStr(row, ['errorMessage', 'message']) ?? (ok ? message : 'Flipkart did not accept this.'), raw: res }
  }

  const pollShipments = async (filter: Obj): Promise<PushEvent[]> => {
    const events: PushEvent[] = []
    let res: any = await post(endpointUrl(ep, 'postDispatchFilter'), { filter, pagination: { pageSize: 20 }, sort: { field: 'orderDate', order: 'desc' } })
    for (let page = 0; page < FLIPKART_MAP.pollPages; page++) {
      events.push(...flipkartEvents(arr(res?.shipments), 'poll'))
      const next = res?.hasMore ? nextPage(res.nextPageUrl) : null
      if (!next) break
      res = await get(next)
    }
    return events
  }

  const pollReturns = async (source: string, since: string): Promise<PushEvent[]> => {
    const items: Obj[] = []
    let res: any = await get(`${endpointUrl(ep, 'returnsList')}?${query({ source, modifiedAfter: since })}`)
    for (let page = 0; page < FLIPKART_MAP.pollPages; page++) {
      items.push(...arr(res?.returnItems).map(r => ({ ...r, source })))
      const next = res?.hasMore ? nextPage(res.nextUrl ?? res.nextPageUrl) : null
      if (!next) break
      res = await get(next)
    }
    if (items.length) logShapeOnce('return list', items[0])
    const byReturn = new Map<string, Obj[]>()
    for (const r of items) if (r.returnId) byReturn.set(String(r.returnId), [...(byReturn.get(String(r.returnId)) ?? []), r])
    return flipkartEvents([...byReturn.values()].map(group => ({ ...group[0], returnItems: group })), 'poll')
  }

  return {
    channel: 'flipkart',
    mode,
    async test() {
      if (!locationId) return { ok: false, message: 'Enter the Location ID (LOC…).' }
      if (!app.id || !app.secret) return { ok: false, message: signedIn ? 'The Flipkart app keys are not set up; sign in again.' : 'Sign in with Flipkart, or enter the Application ID and Secret.' }
      const status = (e: unknown) => (e instanceof MarketplaceApiError ? e.status : 0)
      try {
        await getToken(true)
      } catch (e) {
        if (![400, 401, 403].includes(status(e))) return { ok: false, message: `Could not reach Flipkart: ${(e as Error).message}` }
        // Flipkart's own reason (e.g. invalid_client) tells a wrong key from an app it hasn't approved yet.
        const why = e instanceof MarketplaceApiError && e.body ? ` Flipkart said (HTTP ${e.status}): ${e.body.slice(0, 200)}` : ''
        return { ok: false, message: (signedIn ? 'Flipkart no longer accepts this sign-in; sign in with Flipkart again.' : 'Flipkart rejected the Application ID or Secret.') + why }
      }
      // A token alone doesn't prove Seller API access to this location.
      try {
        await post(endpointUrl(ep, 'postDispatchFilter'), { filter: { type: 'preDispatch', states: ['APPROVED'], locationId }, pagination: { pageSize: 1 } })
      } catch (e) {
        if (status(e) === 401 || status(e) === 403) return { ok: false, message: 'Flipkart signed in but refused the order list; check the app has Seller API access to this account.' }
        const why = e instanceof MarketplaceApiError && e.body ? `: ${e.body.slice(0, 200)}` : ''
        return { ok: false, message: `Flipkart could not list orders for location ${locationId} (HTTP ${status(e) || 'error'})${why}` }
      }
      return { ok: true, message: 'Flipkart accepted the credentials.' }
    },
    verifyPush(input) {
      return flipkartSignatureValid(input, { app_id: app.id, app_secret: app.secret })
    },
    parsePush(body) {
      return flipkartEvents(body, 'push')
    },
    async hydrate(event) {
      const p = isObj(event.payload) ? event.payload : null
      if (!p) return event
      return pickStr(p, ['returnId']) ? hydrateReturn(event, p) : hydrateShipment(event, p)
    },
    normalize(event) {
      const order = normalizeRecord('flipkart', FLIPKART_MAP.push, event.payload, event)
      if (!order) return null
      const logistics = flipkartLogistics(event.payload)
      if (logistics) order.logistics = logistics
      // A cancelled return leaves the parcel where it was; it must not mark the order returned.
      if (order.returnInfo?.status === 'cancelled') order.status = order.returnInfo.type === 'rto' ? 'shipped' : 'delivered'
      return order
    },
    async ack() {},
    async pollOrders(since) {
      const range = { from: since.toISOString(), to: new Date().toISOString() }
      const filters: Obj[] = [
        { type: 'preDispatch', states: ['APPROVED', 'PACKING_IN_PROGRESS', 'PACKED', 'READY_TO_DISPATCH'], orderDate: range },
        ...['NORMAL', 'SELF'].map(type => ({ type: 'postDispatch', states: ['SHIPPED', 'DELIVERED', 'PICKUP_COMPLETE'], shipmentTypes: [type], orderDate: range })),
        ...FLIPKART_MAP.cancellationTypes.map(cancellationType => ({ type: 'cancelled', states: ['CANCELLED'], cancellationType, cancellationDate: range })),
      ]
      const polls = [...filters.map(filter => () => pollShipments(filter)), ...FLIPKART_MAP.returnSources.map(source => () => pollReturns(source, range.from))]
      const events: PushEvent[] = []
      const failures: unknown[] = []
      // One refused filter must not hide the others.
      for (const poll of polls) {
        try {
          events.push(...(await poll()))
        } catch (e) {
          failures.push(e)
          console.warn('[flipkart] poll failed', e instanceof Error ? e.message : e)
        }
      }
      if (failures.length === polls.length) throw failures[0]
      return events
    },
    async pushInventory(updates) {
      const out: InventoryResult[] = []
      for (const batch of chunk(updates, ep.batch.inventory)) {
        try {
          const listed = await listings(batch.map(r => r.sku))
          const body: Obj = {}
          for (const r of batch) {
            const productId = pickStr(listed[r.sku], ['product_id', 'productId'])
            if (!productId) out.push({ sku: r.sku, warehouseId: r.warehouseId ?? locationId, ok: false, error: 'Not listed on Flipkart' })
            else body[r.sku] = { product_id: productId, locations: [{ id: r.warehouseId ?? locationId, inventory: Math.max(0, r.quantity) }] }
          }
          if (!Object.keys(body).length) continue
          const res = await post(endpointUrl(ep, 'inventory'), body)
          for (const sku of Object.keys(body)) {
            const hit = isObj(res) ? res[sku] : null
            const ok = !hit || !failedRow(hit)
            out.push({ sku, warehouseId: body[sku].locations[0].id, ok, error: ok ? undefined : errorsOf(hit) || 'Rejected by Flipkart' })
          }
        } catch (e) {
          for (const r of batch) if (!out.some(o => o.sku === r.sku)) out.push({ sku: r.sku, warehouseId: r.warehouseId ?? locationId, ok: false, error: (e as Error).message })
        }
      }
      return out
    },
    async orderAction(input: OrderActionInput): Promise<OrderActionResult> {
      const id = input.externalOrderId
      if (input.action === 'accept') return { ok: true, status: 'accepted', message: 'Flipkart orders arrive approved.' }
      if (input.action === 'pack') {
        const shipment = await packShipment(input)
        if (typeof shipment === 'string') return { ok: false, message: shipment }
        const res = await post(action('labels'), { shipments: [shipment] })
        const result = outcome(res, id, 'packed', 'Flipkart is generating the label and invoice; it can take up to 30 minutes.')
        return { ...result, shipment: { packetId: id, lineIds: input.lineIds ?? [] } }
      }
      if (input.action === 'ready_to_dispatch') {
        const current = await snapshot(id).catch(() => null)
        const res = await post(action('dispatch'), { shipmentIds: [id], locationId: current?.locationId ?? locationId })
        return outcome(res, id, ACTION_STATUS.ready_to_dispatch)
      }
      const shipment = await mustSnapshot(id)
      const items = liveItems(shipment).filter(i => !input.lineIds?.length || input.lineIds.includes(String(i.orderItemId)))
      const cancellationGroupIds = [...new Set(items.map(i => i.cancellationGroupId).filter(Boolean))]
      if (!cancellationGroupIds.length) return { ok: false, message: 'Flipkart has nothing left to cancel on this shipment.' }
      const res = await post(action('cancel'), { shipments: [{ shipmentId: id, locationId: shipment.locationId ?? locationId, cancellationGroupIds, reason: cancelReason(input.reason) }] })
      return outcome(res, id, ACTION_STATUS[input.action])
    },
    async shipOrder(input) {
      const id = input.externalOrderId
      const t = input.tracking
      const vendor = await selfShipVendor(t.courier)
      if (!vendor) return { ok: false, message: `Flipkart doesn't list "${t.courier}" as a self-ship courier; use the courier name shown in Seller Hub.` }
      const [shipment, d] = await Promise.all([mustSnapshot(id), detail(id)])
      const from = d?.sellerAddress ?? {}
      const location = shipment.locationId ?? locationId
      const dispatched = new Date(t.shipDate ?? Date.now())
      const dates = { dispatchDate: istDateTime(dispatched), tentativeDeliveryDate: istDateTime(new Date(dispatched.getTime() + 5 * 86_400_000)) }
      const res = await post(endpointUrl(ep, 'selfShipDispatch'), {
        shipments: [
          {
            shipmentId: id,
            locationId: location,
            ...dates,
            deliveryPartner: vendor.name,
            deliveryPartnerCode: vendor.code,
            trackingId: t.trackingNumber,
            invoice: { invoiceDate: istDateTime(), items: liveItems(shipment).map(i => ({ orderItemId: i.orderItemId, quantity: i.quantity ?? 1 })) },
            dispatchLocation: {
              locationId: location,
              address: { address1: from.addressLine1, address2: from.addressLine2, landmark: from.landmark, city: from.city, state: from.stateName || from.state, pincode: from.pincode },
            },
          },
        ],
      })
      logShapeOnce('self-ship dispatch', { sent: dates, got: res })
      return outcome(res, id, 'shipped')
    },
    async markDelivered(input) {
      const id = input.externalOrderId
      const current = await snapshot(id).catch(() => null)
      const deliveryDate = istDate(input.deliveredAt)
      const res = await post(endpointUrl(ep, 'selfShipDeliver'), { shipments: [{ shipmentId: id, locationId: current?.locationId ?? locationId, deliveryDate }] })
      logShapeOnce('self-ship delivery', { sent: { deliveryDate }, got: res })
      return outcome(res, id, 'delivered')
    },
    document,
    async createManifest() {
      const manifestId = `FKM-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}`
      return { manifestId, document: await document('manifest', '', manifestId) }
    },
    async submitListings(rows) {
      if (rows.length > ep.batch.listings) throw new Error(`Flipkart takes at most ${ep.batch.listings} listings per call.`)
      const live = await listings(rows.map(r => r.sku))
      const fresh = rows.filter(r => !live[r.sku])
      const noFsn = fresh.filter(r => !listingValues(r).productId)
      if (noFsn.length) throw new Error(`Flipkart lists against an existing FSN (product_id); add it for ${noFsn.map(r => r.sku).join(', ')}.`)
      const incomplete = fresh.filter(r => Object.values(listingValues(r)).some(v => v == null))
      if (incomplete.length) throw new Error(`Flipkart needs MRP, price, HSN and a standard GST % for ${incomplete.map(r => r.sku).join(', ')}.`)
      const res: Obj = {}
      const creates = Object.fromEntries(fresh.map(r => [r.sku, newListing(r, locationId)]))
      const updates = Object.fromEntries(rows.filter(r => live[r.sku]).map(r => [r.sku, listingUpdate(r, live[r.sku], locationId)]))
      if (fresh.length) Object.assign(res, await post(endpointUrl(ep, 'listings'), creates))
      if (Object.keys(updates).length) Object.assign(res, await post(`${endpointUrl(ep, 'listings')}/update`, updates))
      const rejected = rows.filter(r => res[r.sku] && failedRow(res[r.sku]))
      if (rejected.length === rows.length) {
        const text = rejected.map(r => `${r.sku}: ${errorsOf(res[r.sku]) || 'rejected'}`).join(' | ')
        throw new MarketplaceApiError(`Flipkart rejected every listing: ${text}`.slice(0, 1000), 400, JSON.stringify(res).slice(0, 2000))
      }
      // Rejected SKUs are marked ("!sku~code") so the task never reports an older listing as this one.
      const entry = (r: ListingRow) => (rejected.includes(r) ? `!${r.sku}~${pickStr(arr(res[r.sku]?.errors)[0], ['code']) ?? ''}` : r.sku)
      return { taskId: `fk:${rows.map(entry).join(',')}` }
    },
    async deactivateListings(skus) {
      const out: InventoryResult[] = []
      for (const batch of chunk(skus, ep.batch.listings)) {
        const live = await listings(batch)
        const active = batch.filter(sku => live[sku] && pickStr(live[sku], ['listing_status']) !== 'INACTIVE')
        const res = active.length ? await post(`${endpointUrl(ep, 'listings')}/update`, Object.fromEntries(active.map(sku => [sku, listingOff(sku, live[sku], locationId)]))) : {}
        for (const sku of batch) {
          const hit = isObj(res) ? res[sku] : null
          const ok = !hit || !failedRow(hit)
          out.push({ sku, ok, error: ok ? undefined : errorsOf(hit) || 'Rejected by Flipkart' })
        }
      }
      return out
    },
    async listingTask(taskId): Promise<ListingTaskResult> {
      const entries = taskId
        .replace(/^fk:/, '')
        .split(',')
        .filter(Boolean)
        .map(e => {
          if (!e.startsWith('!')) return { sku: e, rejected: false, code: '' }
          const [sku, code = ''] = e.slice(1).split('~')
          return { sku, rejected: true, code }
        })
      const asked = entries.filter(e => !e.rejected).map(e => e.sku)
      const res = asked.length ? await post(endpointUrl(ep, 'listingTask'), { sku_ids: asked }) : null
      const available = isObj(res?.available) ? res.available : {}
      const rows = entries.map(({ sku, rejected, code }) => {
        if (rejected) return { sku, ok: false, listingRef: null, issues: [`Flipkart rejected it${code ? ` (${code})` : ''}; fix it and submit again.`] }
        const hit = available[sku]
        const state = pickStr(hit, ['listing_status'])
        const ok = !!hit && state !== 'INACTIVE'
        return { sku, ok, listingRef: pickStr(hit, ['listing_id', 'product_id']), issues: ok ? [] : [hit ? `Listing is ${state}` : 'Not listed on Flipkart'] }
      })
      const okCount = rows.filter(r => r.ok).length
      return { taskId, status: okCount === rows.length ? 'done' : okCount ? 'partial' : 'failed', rows, raw: res }
    },
    async returnAction(input: ReturnActionInput) {
      const returnId = input.externalReturnId
      // A return we named ourselves has no Flipkart id.
      const ours = /^(RTO|RET)-/.test(returnId)
      const decision = RETURN_DECISIONS.find(d => d === input.action)
      if (decision) {
        if (ours) return { ok: false, message: 'Flipkart has no return with this id yet.' }
        const api = { get, post, listUrl: endpointUrl(ep, 'returnsList'), actionUrl: endpointUrl(ep, 'returns', { action: decision }), locationId }
        return decideReturn(api, decision, returnId, input.note)
      }
      // Flipkart has no QC call, so that is recorded here only.
      if (input.action !== 'receive') return { ok: true, message: 'Recorded here. Raise any QC claim in Seller Hub.' }
      if (ours) return { ok: true }
      // Self-ship only. The docs list locationId and returnIds as headers; the body repeats them in case.
      const res = await marketplaceJson({ ...base, url: endpointUrl(ep, 'returns', { action: 'complete' }), method: 'POST', body: { returnIds: [returnId], locationId }, headers: { locationId, returnIds: returnId } })
      logShapeOnce('return complete', res)
      return returnResult(res, returnId)
    },
  }
}
