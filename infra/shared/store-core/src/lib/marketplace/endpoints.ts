import { z } from 'zod'
import { MARKETPLACE_CHANNELS, type MarketplaceChannel, type MarketplaceMode } from './types'

// Per-channel API addresses, header names, batch sizes and rate limits. The defaults are
// placeholders until the partner docs arrive; corrections are config, not code:
// MARKETPLACE_ENDPOINTS_JSON overrides them platform-wide ({"myntra": {"baseUrl": ...}}), and a
// store's creds.endpoints overrides baseUrl, pushTokenHeader or any path (sandbox URLs).

export const ENDPOINT_PATHS = [
  'token',
  'inventory',
  'orderAction',
  'ack',
  'label',
  'invoice',
  'manifest',
  'manifestDocument',
  'invoiceUpload',
  'listings',
  'listingTask',
  'returns',
  'settlements',
  'selfShipDispatch',
  'selfShipDeliver',
  'shipmentDetails',
  'postDispatchFilter',
  'returnsList',
  'tokenRefresh',
  'readyToDispatch',
  'readyToShip',
  'packet',
  'orderList',
  'paymentReports',
  'listingStatus',
] as const
export type EndpointPath = (typeof ENDPOINT_PATHS)[number]
/** Calls only some channels have; absent = no such call. */
type OptionalPath = 'tokenRefresh' | 'readyToDispatch' | 'readyToShip' | 'packet' | 'orderList' | 'paymentReports' | 'listingStatus'

export interface ChannelEndpoints {
  baseUrl: string
  sandboxBaseUrl: string
  /** {orderId}, {packetId}, {taskId} etc. are filled by endpointUrl; '' = no such call. */
  paths: Record<Exclude<EndpointPath, OptionalPath>, string> & Partial<Record<OptionalPath, string>>
  headers: { pushToken: string; auth: string; authScheme: string }
  batch: { inventory: number; listings: number; manifest: number }
  rateLimit: { perSecond: number }
  tokenTtlSecs: number
}

// A channel with no entry here makes its own calls (its client) and starts from NEUTRAL: no paths, a push token header.
const NEUTRAL: ChannelEndpoints = {
  baseUrl: '',
  sandboxBaseUrl: '',
  paths: Object.fromEntries(ENDPOINT_PATHS.map(p => [p, ''])) as ChannelEndpoints['paths'],
  headers: { pushToken: 'x-push-token', auth: 'Authorization', authScheme: 'Bearer' },
  batch: { inventory: 50, listings: 50, manifest: 100 },
  rateLimit: { perSecond: 5 },
  tokenTtlSecs: 3600,
}

const DEFAULTS: Partial<Record<MarketplaceChannel, ChannelEndpoints>> = {
  // Myntra Seller API V4 (https://documenter.getpostman.com/view/34879541/2sA3JNbLQG). The host is the
  // one in the published collection (unconfirmed); there is no published sandbox host. Myntra has no
  // manifest, return-QC or dispatch/deliver calls, so those paths are empty. `listings` takes the
  // filled catalogue sheet, not JSON rows.
  myntra: {
    baseUrl: 'https://api.pretr.com',
    sandboxBaseUrl: '',
    paths: {
      token: '/authorization/generate_token',
      tokenRefresh: '/authorization/refresh_token',
      inventory: '/partner/v4/inventory/update',
      // {action}: ACCEPT, REJECT or cancelItems.
      orderAction: '/partner/v4/order/{orderId}/{action}',
      readyToDispatch: '/partner/v4/order/readyToDispatch/',
      readyToShip: '/partner/v4/trackingNumber/{trackingNumber}/readyToShip',
      packet: '/partner/v4/packet/{packetId}',
      label: '/partner/v4/packet/{packetId}/shippingLabel/',
      invoice: '/partner/v4/packet/{packetId}/getDocument/?type=invoice',
      shipmentDetails: '/partner/v4/order/{orderId}',
      orderList: '/partner/v4/order/getOrderList?page={page}&statusCode={statusCode}&startDate={startDate}&endDate={endDate}',
      // Search and details share the path.
      returns: '/partner/v4/returns/returnRecon',
      // {paymentType}: POSTPAID or PREPAID.
      settlements: '/partner/v4/payments/history/{paymentType}?fromDate={fromDate}&toDate={toDate}&pageNo={page}&pageSize={pageSize}',
      // {reportType}: MONTHLY_REPORTS or ONE_TIME_REPORTS.
      paymentReports: '/partner/v4/payments/reports/{reportType}',
      listings: '/partner/catalog/diy/import/sheetValidator?source=seller&styleCreationSource=diy&studio=other_studios&partnerEmailId={email}',
      listingTask: '/partner/catalog/diy/task/{taskId}',
      listingStatus: '/partner/catalog/diy/status/export/{taskId}?filterStatus={filter}',
      ack: '',
      manifest: '',
      manifestDocument: '',
      invoiceUpload: '',
      selfShipDispatch: '',
      selfShipDeliver: '',
      postDispatchFilter: '',
      returnsList: '',
    },
    // Myntra sends our token in the same header it expects its own in.
    headers: { pushToken: 'access_token', auth: 'access_token', authScheme: '' },
    // Documented limits: 10 SKUs a call, 100 calls a minute.
    batch: { inventory: 10, listings: 19, manifest: 100 },
    rateLimit: { perSecond: 1.5 },
    tokenTtlSecs: 29 * 86_400,
  },
  // AJIO publishes no seller API and nothing calls these: placeholders the channel type requires.
  ajio: {
    baseUrl: 'https://seller.ajio.com',
    sandboxBaseUrl: 'https://seller.ajio.com',
    paths: {
      token: '/api/v1/auth/login',
      inventory: '/api/v1/inventory',
      orderAction: '/api/v1/orders/{orderId}/action',
      ack: '/api/v1/orders/ack',
      label: '/api/v1/orders/{orderId}/label',
      invoice: '/api/v1/orders/{orderId}/invoice',
      manifest: '/api/v1/manifests',
      manifestDocument: '/api/v1/manifests/{manifestId}',
      invoiceUpload: '/api/v1/orders/{orderId}/b2b-invoice',
      listings: '/api/v1/listings',
      listingTask: '/api/v1/listings/tasks/{taskId}',
      returns: '/api/v1/returns/{returnId}/action',
      settlements: '/api/v1/settlements',
      selfShipDispatch: '/api/v1/orders/{orderId}/ship',
      selfShipDeliver: '/api/v1/orders/{orderId}/deliver',
      shipmentDetails: '/api/v1/orders/{orderId}',
      postDispatchFilter: '/api/v1/orders/search',
      returnsList: '/api/v1/returns',
    },
    headers: { pushToken: 'x-push-token', auth: 'Authorization', authScheme: 'Bearer' },
    batch: { inventory: 100, listings: 50, manifest: 250 },
    rateLimit: { perSecond: 5 },
    tokenTtlSecs: 3600,
  },
  // Flipkart Marketplace Seller API v3 (seller.flipkart.com/api-docs). The token is a GET with Basic app
  // id:secret; orders are shipments, and listingTask is the listing-details call. Ack has no Flipkart call.
  // settlements is the Reports API (no /sellers prefix): {taskId} is the report type, then the report id.
  flipkart: {
    baseUrl: 'https://api.flipkart.net',
    sandboxBaseUrl: 'https://sandbox-api.flipkart.net',
    paths: {
      token: '/oauth-service/oauth/token',
      inventory: '/sellers/listings/v3/update/inventory',
      orderAction: '/sellers/v3/shipments/{action}',
      ack: '/sellers/v3/shipments/filter/',
      label: '/sellers/v3/shipments/{packetId}/labels',
      invoice: '/sellers/v3/shipments/{packetId}/invoices',
      manifest: '/sellers/v3/shipments/manifest',
      manifestDocument: '/sellers/v3/shipments/manifest',
      invoiceUpload: '/sellers/v3/shipments/labels',
      listings: '/sellers/listings/v3',
      listingTask: '/sellers/listings/v3/details',
      returns: '/sellers/v2/returns/{action}',
      settlements: '/reports/{taskId}',
      selfShipDispatch: '/sellers/v3/shipments/selfShip/dispatch',
      selfShipDeliver: '/sellers/v3/shipments/selfShip/delivery',
      shipmentDetails: '/sellers/v3/shipments',
      postDispatchFilter: '/sellers/v3/shipments/filter/',
      returnsList: '/sellers/v2/returns',
    },
    headers: { pushToken: 'x-push-token', auth: 'Authorization', authScheme: 'Bearer' },
    batch: { inventory: 10, listings: 10, manifest: 100 },
    rateLimit: { perSecond: 5 },
    tokenTtlSecs: 3600,
  },
}

const url = z.string().url().refine(u => u.startsWith('https://'), 'must be https')
const pathsSchema = z.object(Object.fromEntries(ENDPOINT_PATHS.map(p => [p, z.string().startsWith('/').optional()])) as Record<EndpointPath, z.ZodOptional<z.ZodString>>)
const channelOverride = z.object({
  baseUrl: url.optional(),
  sandboxBaseUrl: url.optional(),
  paths: pathsSchema.optional(),
  headers: z.object({ pushToken: z.string().min(1), auth: z.string().min(1), authScheme: z.string() }).partial().optional(),
  batch: z.object({ inventory: z.number().int().positive(), listings: z.number().int().positive(), manifest: z.number().int().positive() }).partial().optional(),
  rateLimit: z.object({ perSecond: z.number().positive() }).partial().optional(),
  tokenTtlSecs: z.number().int().positive().optional(),
})
export const endpointsOverrideSchema = z.object(Object.fromEntries(MARKETPLACE_CHANNELS.map(c => [c, channelOverride.optional()]))) as unknown as z.ZodType<
  Partial<Record<MarketplaceChannel, z.infer<typeof channelOverride>>>
>
export type EndpointsOverride = z.infer<typeof endpointsOverrideSchema>

let cached: { raw: string | undefined; value: EndpointsOverride } | null = null

/** The platform override from MARKETPLACE_ENDPOINTS_JSON; an invalid value is logged and ignored. */
export function platformOverride(raw = process.env.MARKETPLACE_ENDPOINTS_JSON): EndpointsOverride {
  if (cached && cached.raw === raw) return cached.value
  let value: EndpointsOverride = {}
  if (raw?.trim()) {
    try {
      const parsed = endpointsOverrideSchema.safeParse(JSON.parse(raw))
      if (parsed.success) value = parsed.data
      else console.error('[marketplace] MARKETPLACE_ENDPOINTS_JSON ignored:', parsed.error.issues[0]?.message)
    } catch {
      console.error('[marketplace] MARKETPLACE_ENDPOINTS_JSON is not valid JSON; ignored')
    }
  }
  cached = { raw, value }
  return value
}

/** A store may only point at a public https host. */
export function safeStoreUrl(u: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(u)
  } catch {
    return false
  }
  const host = parsed.hostname.toLowerCase()
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false
  if (parsed.port && parsed.port !== '443') return false
  if (!host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':') || host.startsWith('[')) return false
  return !['localhost', '.localhost', '.local', '.internal', '.cluster.local', '.svc'].some(s => host === s || host.endsWith(s))
}

function merge(base: ChannelEndpoints, o?: z.infer<typeof channelOverride>): ChannelEndpoints {
  if (!o) return base
  const paths = { ...base.paths }
  for (const p of ENDPOINT_PATHS) if (o.paths?.[p]) paths[p] = o.paths[p]!
  return {
    baseUrl: o.baseUrl ?? base.baseUrl,
    sandboxBaseUrl: o.sandboxBaseUrl ?? base.sandboxBaseUrl,
    paths,
    headers: { ...base.headers, ...o.headers },
    batch: { ...base.batch, ...o.batch },
    rateLimit: { ...base.rateLimit, ...o.rateLimit },
    tokenTtlSecs: o.tokenTtlSecs ?? base.tokenTtlSecs,
  }
}

export interface ResolvedEndpoints extends ChannelEndpoints {
  /** The base URL for the store's mode. */
  base: string
}

/** Defaults, then the platform override, then the store's own overrides. */
export function resolveEndpoints(
  channel: MarketplaceChannel,
  creds?: { mode?: MarketplaceMode; endpoints?: Record<string, string> } | null,
  override: EndpointsOverride = platformOverride()
): ResolvedEndpoints {
  const ep = merge(DEFAULTS[channel] ?? NEUTRAL, override[channel])
  const store = creds?.endpoints ?? {}
  const paths = { ...ep.paths }
  for (const p of ENDPOINT_PATHS) {
    const v = store[p]
    if (typeof v === 'string' && v.startsWith('/') && !v.startsWith('//')) paths[p] = v
  }
  const headers = { ...ep.headers }
  if (typeof store.pushTokenHeader === 'string' && /^[a-z0-9-]{1,64}$/i.test(store.pushTokenHeader)) headers.pushToken = store.pushTokenHeader
  const modeBase = creds?.mode === 'sandbox' ? ep.sandboxBaseUrl : ep.baseUrl
  const base = typeof store.baseUrl === 'string' && safeStoreUrl(store.baseUrl) ? store.baseUrl : modeBase
  return { ...ep, paths, headers, base: base.replace(/\/+$/, '') }
}

/** Full URL for a path with its {placeholders} filled (values are URL-encoded). */
export function endpointUrl(ep: ResolvedEndpoints, path: EndpointPath, vars: Record<string, string> = {}): string {
  const template = ep.paths[path]
  if (!template) throw new Error(`There is no ${path} call for this marketplace`)
  const filled = template.replace(/\{(\w+)\}/g, (_, k: string) => {
    if (!(k in vars)) throw new Error(`Missing ${k} for the ${path} endpoint`)
    return encodeURIComponent(vars[k])
  })
  return `${ep.base}${filled}`
}
