import { createHash } from 'crypto'
import type { RetryOptions } from '@/lib/channels/ratelimit'
import { MarketplaceApiError, cachedToken, clearTokenCache, marketplaceJson, marketplaceRequest } from '../http'
import { chunk, pickArr, pickNum, pickStr } from '../mapping'
import { safeStoreUrl } from '../endpoints'

// Fynd Konnect Seller API 1.0.0 (documentation.fynd.com/konnect/apis/konnect.md). One client for every channel
// Konnect carries: the channel code (JIOMART, AJIO_VMS, …) is a parameter. Sign-in is the store's own Konnect
// user name and password; the token lasts 24 hours and goes in x-access-token.
// Anything the specification leaves open (envelope keys, per-row results, date format) is in KONNECT_MAP.

export const KONNECT_TEST_HOST = 'https://api.konnect.uat.fyndx1.de'
export type KonnectEnv = 'live' | 'test'
/** Fynd publishes no live address; it tells each store its own. */
export const KONNECT_ASK_ADDRESS = 'Ask Fynd for your Konnect address and type it here.'

export const KONNECT_PATHS = {
  token: '/aggregator/v1/token',
  listings: '/ims/v3/listings',
  price: '/ims/v3/price',
  inventory: '/ims/v3/inventory',
  shipments: '/oms/v3/shipment',
  shipmentInfo: '/oms/v3/shipment/info',
  confirm: '/oms/v3/shipment/confirm',
  cancel: '/oms/v3/shipment/cancel',
  invoiceUpdate: '/oms/v3/shipment/invoiceUpdate',
  courierDetails: '/oms/v3/shipment/courierDetails',
  pack: '/oms/v3/shipment/pack',
  dispatch: '/oms/v3/shipment/dispatch',
  labels: '/oms/v3/shipment/labels',
  invoice: '/oms/v3/shipment/invoice',
  awb: '/oms/v3/shipment/awb',
  status: '/oms/v3/shipment/status',
  return: '/oms/v3/shipment/return',
} as const

/** Documented batch sizes: 500 price or stock rows, 20 orders per order call. */
export const KONNECT_LIMITS = { stockRows: 500, priceRows: 500, orders: 20, pageSize: 50, pages: 20 } as const

// Not in the specification: where lists sit in an answer, and how a refused row is reported. First key present wins.
export const KONNECT_MAP = {
  token: ['access_token', 'data.access_token', 'token'],
  expiresIn: ['expires_in', 'data.expires_in'],
  list: ['data', 'items', 'shipments', 'orders', 'listings', 'result', 'results'],
  failedRows: ['failed', 'errors', 'error_rows', 'data.failed'],
  rowSku: ['sku', 'seller_identifier'],
  rowOrder: ['orderId', 'order_id'],
  rowReason: ['message', 'reason', 'error'],
  message: ['message', 'error.message', 'error', 'errors.0.message', 'detail'],
  hasNext: ['page.has_next', 'hasNext', 'has_next'],
  // The spec shows dd-mm-yyyy, the polling page YYYY-MM-DDTHH:MM:SS; the latter until a test account says otherwise.
  dateFormat: 'iso-seconds' as 'iso-seconds' | 'dd-mm-yyyy',
} as const

export const TOKEN_TTL_SECS = 24 * 3600

export interface KonnectConfig {
  env: KonnectEnv
  username: string
  password: string
  /** orderingChannel, e.g. JIOMART. */
  channel: string
  /** The host Fynd gave the store (https only): a must in live, in test instead of the documented one. */
  host?: string | null
  /** A token kept from an earlier run. */
  session?: { token: string; expiresAt: number } | null
  retry?: RetryOptions
  perSecond?: number
}

export interface KonnectOrderItem {
  orderItemId: string
  quantity: number
}
export interface KonnectOrderRef {
  orderId: string
  orderItems?: KonnectOrderItem[]
}
export interface RowResult {
  key: string
  /** Selling location, for price and stock rows. */
  location?: string
  ok: boolean
  error?: string
}

export type Obj = Record<string, any>
export const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

/** Every list a Konnect answer may carry (a bare array too). */
export function konnectList(res: unknown): Obj[] {
  if (Array.isArray(res)) return res.filter(isObj)
  return pickArr(res, KONNECT_MAP.list).filter(isObj)
}

export function konnectDate(d: Date, format = KONNECT_MAP.dateFormat): string {
  const iso = d.toISOString()
  return format === 'dd-mm-yyyy' ? `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}` : iso.slice(0, 19)
}

const LATER = 'Try again in a few minutes.'

/** What staff read when a Konnect call fails: what is wrong and what to do. Never holds a credential. */
export function konnectProblem(e: unknown, secrets: string[] = []): string {
  const scrub = (s: string) => secrets.filter(Boolean).reduce((t, x) => t.split(x).join('…'), s)
  if (e instanceof MarketplaceApiError) {
    let said = ''
    try {
      said = pickStr(JSON.parse(e.body), KONNECT_MAP.message) ?? ''
    } catch {
      said = ''
    }
    const tail = said ? ` Konnect said: "${scrub(said).slice(0, 160)}".` : ''
    if (e.status === 401 || e.status === 403)
      return `Fynd Konnect refused the sign-in. Copy the user name and password again from the Konnect extension (Settings, or the selling location's Show Token) and check test or live.${tail}`
    if (e.status === 404) return `Fynd Konnect does not know this order or address. Check the order on Konnect, or the host Fynd gave you.${tail}`
    if (e.status === 422 || e.status === 400) return `Fynd Konnect refused the request.${tail || ' Check the order is in the right state on Konnect.'}`
    if (e.status === 429) return `Fynd Konnect asked us to slow down. ${LATER}`
    if (e.status >= 500) return `Fynd Konnect is not answering properly (HTTP ${e.status}). ${LATER}`
    return `Fynd Konnect answered HTTP ${e.status}.${tail}`
  }
  if (e instanceof Error && /timeout|abort/i.test(e.name + e.message)) return `Fynd Konnect did not answer in time. ${LATER}`
  return `Fynd Konnect could not be reached. ${LATER}`
}

/** The same in a run, where nobody has to press anything again. */
export const inRun = (said: string): string => said.replace(LATER, 'It is tried again on the next run.')

export class KonnectError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
    this.name = 'KonnectError'
  }
}

/** Null: live without an address. The client can still be made; every call asks for it. */
function hostOf(cfg: Pick<KonnectConfig, 'env' | 'host'>): string | null {
  const own = (cfg.host ?? '').trim().replace(/\/+$/, '')
  if (own) {
    // The repository's own check (public https host, no private address), and no path.
    if (!safeStoreUrl(own) || new URL(own).pathname !== '/') throw new KonnectError('The Konnect host must be a public https address without a path.', 400)
    return own
  }
  return cfg.env === 'test' ? KONNECT_TEST_HOST : null
}

/** Rows a Konnect answer names as refused; every other row of the batch went through. */
function refusedRows(res: unknown, keyOf: readonly string[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const keys of KONNECT_MAP.failedRows) {
    for (const r of pickArr(res, [keys])) {
      const k = isObj(r) ? pickStr(r, keyOf) : typeof r === 'string' ? r : null
      if (k) out.set(k, (isObj(r) && pickStr(r, KONNECT_MAP.rowReason)) || 'Refused by Fynd Konnect')
    }
  }
  return out
}

export type KonnectClient = ReturnType<typeof konnectClient>

export function konnectClient(cfg: KonnectConfig) {
  const base = hostOf(cfg)
  const at = (path: string) => {
    if (!base) throw new KonnectError(KONNECT_ASK_ADDRESS, 409)
    return `${base}${path}`
  }
  const secrets = [cfg.password]
  const cacheKey = `konnect:${base}:${createHash('sha256').update(`${cfg.username}\u001f${cfg.password}`).digest('hex').slice(0, 16)}`
  let seeded = cfg.session && cfg.session.token ? cfg.session : null
  let issued: { token: string; expiresAt: number } | null = null

  const fetchToken = async () => {
    if (!cfg.username || !cfg.password) throw new KonnectError('Enter the Konnect user name and password.', 400)
    const q = new URLSearchParams({ username: cfg.username, password: cfg.password })
    const res = await marketplaceJson({ url: `${at(KONNECT_PATHS.token)}?${q}`, timeoutMs: 20_000, retry: cfg.retry }).catch(e => {
      throw new KonnectError(konnectProblem(e, secrets), e instanceof MarketplaceApiError ? e.status : 0)
    })
    const token = pickStr(res, KONNECT_MAP.token)
    if (!token) throw new KonnectError('Fynd Konnect signed in but sent no token. Try again; if it stays, ask Fynd.', 502)
    const secs = pickNum(res, KONNECT_MAP.expiresIn) ?? TOKEN_TTL_SECS
    issued = { token, expiresAt: Date.now() + secs * 1000 }
    return { token, expiresInSecs: secs }
  }

  const getToken = async (force: boolean) => {
    if (!force && seeded && seeded.expiresAt > Date.now() + 60_000) return seeded.token
    seeded = null
    return cachedToken(cacheKey, fetchToken, force)
  }

  const auth = { getToken, header: 'x-access-token', scheme: '' }
  const paceKey = cacheKey
  const perSecond = cfg.perSecond ?? 5

  async function call<T = any>(method: string, path: string, opts: { query?: Record<string, string | number | null | undefined>; body?: unknown } = {}): Promise<T> {
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries(opts.query ?? {})) if (v != null && v !== '') q.set(k, String(v))
    const url = `${at(path)}${q.size ? `?${q}` : ''}`
    try {
      return await marketplaceJson<T>({ url, method, body: opts.body, auth, paceKey, perSecond, retry: cfg.retry })
    } catch (e) {
      if (e instanceof KonnectError) throw e
      throw new KonnectError(konnectProblem(e, secrets), e instanceof MarketplaceApiError ? e.status : 0)
    }
  }

  /** Price or stock rows, up to 500 a call; a refused row is named by its SKU. */
  async function rows(path: string, list: { location_id: string; sku: string }[], size: number): Promise<RowResult[]> {
    const out: RowResult[] = []
    for (const batch of chunk(list, size)) {
      try {
        const refused = refusedRows(await call('PUT', path, { body: batch }), KONNECT_MAP.rowSku)
        for (const r of batch) {
          const why = refused.get(r.sku)
          out.push({ key: r.sku, location: r.location_id, ok: !why, ...(why ? { error: why } : {}) })
        }
      } catch (e) {
        for (const r of batch) out.push({ key: r.sku, location: r.location_id, ok: false, error: (e as Error).message })
      }
    }
    return out
  }

  /** Order calls take up to 20 orders; one refused batch doesn't stop the next. */
  async function orders(path: string, list: Obj[], opts: { method?: string; query?: Record<string, string> } = {}): Promise<RowResult[]> {
    const out: RowResult[] = []
    for (const batch of chunk(list, KONNECT_LIMITS.orders)) {
      try {
        const res = await call(opts.method ?? 'POST', path, { body: batch, query: opts.query })
        const refused = refusedRows(res, KONNECT_MAP.rowOrder)
        for (const r of batch) {
          const why = refused.get(String(r.orderId))
          out.push(why ? { key: String(r.orderId), ok: false, error: why } : { key: String(r.orderId), ok: true })
        }
      } catch (e) {
        for (const r of batch) out.push({ key: String(r.orderId), ok: false, error: (e as Error).message })
      }
    }
    return out
  }

  async function pdf(path: string, orderId: string, printSize: 'a4' | 'a6' | 'pos'): Promise<{ contentType: string; body: Buffer } | { url: string }> {
    const res = await marketplaceRequest({ url: `${at(path)}?printSize=${printSize}`, method: 'POST', body: [{ orderId }], auth, paceKey, perSecond, retry: cfg.retry }).catch(e => {
      throw new KonnectError(konnectProblem(e, secrets), e instanceof MarketplaceApiError ? e.status : 0)
    })
    const type = res.headers.get('content-type') ?? ''
    if (/pdf|octet-stream/i.test(type)) return { contentType: 'application/pdf', body: Buffer.from(await res.arrayBuffer()) }
    const json = await res.json().catch(() => null)
    const first = konnectList(json)[0] ?? json
    const b64 = pickStr(first, ['base64', 'pdf', 'data.base64', 'file'])
    if (b64 && !/^https?:/i.test(b64)) return { contentType: 'application/pdf', body: Buffer.from(b64, 'base64') }
    const url = pickStr(first, ['url', 'labelUrl', 'label_url', 'invoiceUrl', 'invoice_url', 'pdfUrl', 'data.url'])
    if (url) return { url }
    throw new KonnectError('Fynd Konnect has not made this document yet. Try again in a minute.', 202)
  }

  return {
    channel: cfg.channel,
    base,
    /** The token to keep with the credentials, once a call fetched one. */
    session: () => issued,
    forget: () => {
      seeded = null
      issued = null
      clearTokenCache(cacheKey)
    },
    signIn: () => getToken(true),
    listings: (q: { pageNo?: number; pageSize?: number; skus?: string[] } = {}) =>
      call('GET', KONNECT_PATHS.listings, { query: { page_no: q.pageNo ?? 1, page_size: q.pageSize ?? KONNECT_LIMITS.pageSize, skus: q.skus?.join(',') } }),
    updatePrice: (list: { location_id: string; sku: string; esp: number; mrp: number; currency: string }[]) =>
      rows(KONNECT_PATHS.price, list, KONNECT_LIMITS.priceRows),
    updateInventory: (list: { location_id: string; sku: string; quantity: number }[]) =>
      rows(KONNECT_PATHS.inventory, list, KONNECT_LIMITS.stockRows),
    shipments: (q: { orderStatus: string; orderId?: string; locationCode?: string; from?: Date; to?: Date; pageNumber?: number; pageSize?: number }) =>
      call('GET', KONNECT_PATHS.shipments, {
        query: {
          orderStatus: q.orderStatus,
          orderId: q.orderId,
          orderingChannel: cfg.channel,
          locationCode: q.locationCode,
          orderDateFrom: q.from ? konnectDate(q.from) : null,
          orderDateTo: q.to ? konnectDate(q.to) : null,
          pageNumber: q.pageNumber ?? 1,
          pageSize: q.pageSize ?? KONNECT_LIMITS.pageSize,
        },
      }),
    shipmentInfo: (q: { orderId?: string; orderStatus?: string }) => call('GET', KONNECT_PATHS.shipmentInfo, { query: q }),
    confirm: (list: KonnectOrderRef[]) => orders(KONNECT_PATHS.confirm, list),
    cancel: (list: (KonnectOrderRef & { reasonCode: string })[]) => orders(KONNECT_PATHS.cancel, list),
    invoiceUpdate: (list: Obj[]) => orders(KONNECT_PATHS.invoiceUpdate, list),
    courierDetails: async (orderId: string) => {
      const res = await call('POST', KONNECT_PATHS.courierDetails, { body: [{ orderId }] })
      const first = konnectList(res).find(r => String(pickStr(r, KONNECT_MAP.rowOrder) ?? orderId) === orderId) ?? (isObj(res) ? res : {})
      const awb = pickArr(first, ['awbNumber']).map(String)
      return { courierName: pickStr(first, ['courierName']), courierCode: pickStr(first, ['courierCode']), awbNumber: awb.length ? awb : [pickStr(first, ['awbNumber'])].filter((x): x is string => !!x) }
    },
    pack: (ids: string[]) => orders(KONNECT_PATHS.pack, ids.map(orderId => ({ orderId }))),
    dispatch: (ids: string[]) => orders(KONNECT_PATHS.dispatch, ids.map(orderId => ({ orderId }))),
    label: (orderId: string, printSize: 'a4' | 'a6' | 'pos' = 'a4') => pdf(KONNECT_PATHS.labels, orderId, printSize),
    invoicePdf: (orderId: string, printSize: 'a4' | 'a6' | 'pos' = 'a4') => pdf(KONNECT_PATHS.invoice, orderId, printSize),
    ownCourier: (list: { orderId: string; awbNumber: string; courierName: string; autoDispatch: boolean }[]) => orders(KONNECT_PATHS.awb, list, { method: 'PUT' }),
    setStatus: (list: { orderId: string; orderStatus: string }[]) => orders(KONNECT_PATHS.status, list, { method: 'PUT' }),
    returnReceived: (list: { orderId: string; orderItems: { orderItemId: string; quantity: number; badQc: boolean; reasonCode?: string; remarks?: string }[] }[]) =>
      orders(KONNECT_PATHS.return, list),
  }
}
