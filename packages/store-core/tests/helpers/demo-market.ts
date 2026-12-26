// A made-up marketplace for the tests: a fake seller API on this machine, and the "demo" channel's adapter, which
// speaks to it over HTTP and uses the adapter contract the way a real channel would. Import demo-channel first.
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { registerMarketplaceKit, type AdapterCreds } from '@/lib/marketplace/registry'
import type { MarketplaceAdapter, OrderActionResult, PushEvent, SettlementRow } from '@/lib/marketplace/adapter'
import type { MarketStatus, NormalizedOrder, ReturnStatus, ShipmentInfo } from '@/lib/marketplace/types'

export interface DemoOrder {
  id: string
  status: 'NEW' | 'ACCEPTED' | 'PACKED' | 'READY' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED' | 'RETURNED'
  updatedAt: string
  placedAt?: string
  currency?: string
  /** demo: the marketplace's courier and label; seller: the store's own courier. */
  shipBy: 'demo' | 'seller'
  buyer?: { country?: string; city?: string; region?: string; postcode?: string }
  items: { lineId: string; sku: string; qty: number; price: number }[]
  shipment?: { packetId?: string; trackingNumber?: string; courier?: string }
  return?: { id: string; type?: 'customer' | 'rto'; status?: ReturnStatus; reason?: string; lineIds?: string[]; refund?: number }
}

export interface DemoPayoutLine {
  ref: string
  orderId: string
  type: SettlementRow['lineType']
  gross: number
  commission: number
  fees: number
  tax: number
  net: number
  postedOn: string
}

export interface DemoCall {
  method: string
  path: string
  body: any
}

export interface DemoServer {
  url: string
  calls: DemoCall[]
  /** What the order poll returns. */
  feed: DemoOrder[]
  payouts: DemoPayoutLine[]
  callsTo(path: string | RegExp, method?: string): DemoCall[]
  close(): Promise<void>
}

export const DEMO_APP = { app_id: 'demo-app', app_secret: 'demo-secret' }
const ACTION_PATH = { accept: 'accept', reject: 'reject', pack: 'pack', ready_to_dispatch: 'ready', cancel: 'cancel' } as const
const AFTER: Record<string, DemoOrder['status']> = { accept: 'ACCEPTED', reject: 'CANCELLED', pack: 'PACKED', ready: 'READY', cancel: 'CANCELLED', ship: 'SHIPPED', deliver: 'DELIVERED' }

function pdf(text: string): Buffer {
  return Buffer.from(`%PDF-1.4\n% ${text}\ntrailer<<>>\n%%EOF\n`)
}

/** The seller API: OAuth tokens on the store's own app keys, then orders, listings, stock, prices, returns and payouts. */
export async function startDemoServer(): Promise<DemoServer> {
  const calls: DemoCall[] = []
  const tokens = new Set<string>()
  const tasks = new Map<string, { sku: string }[]>()
  let n = 0
  const state: Omit<DemoServer, 'url' | 'close'> = {
    calls,
    feed: [],
    payouts: [],
    callsTo: (path, method) => calls.filter(c => (typeof path === 'string' ? c.path === path : path.test(c.path)) && (!method || c.method === method)),
  }
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const raw = Buffer.concat(chunks).toString('utf8')
    const url = new URL(req.url ?? '/', 'http://demo.local')
    const body = raw ? JSON.parse(raw) : null
    calls.push({ method: req.method ?? 'GET', path: url.pathname, body })
    const send = (status: number, data: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(data))
    }
    if (url.pathname === '/oauth/token') {
      if (body?.client_id !== DEMO_APP.app_id || body?.client_secret !== DEMO_APP.app_secret) return send(401, { error: 'invalid_client' })
      const access = `at-${++n}`
      tokens.add(access)
      return send(200, { access_token: access, refresh_token: body.refresh_token ?? `rt-${n}`, expires_in: 3600 })
    }
    if (!tokens.has(String(req.headers.authorization ?? '').replace(/^Bearer /, ''))) return send(401, { error: 'unauthorized' })
    const [, v, what, id, step] = url.pathname.split('/')
    if (v !== 'v1') return send(404, { error: 'not found' })
    if (what === 'seller') return send(200, { id: 'S-1', name: 'Demo seller' })
    if (what === 'orders' && !id) return send(200, { orders: state.feed.filter(o => o.updatedAt >= (url.searchParams.get('since') ?? '')) })
    if (what === 'orders' && id === 'ack') return send(200, { ok: true })
    if (what === 'orders' && (step === 'label' || step === 'invoice')) {
      res.writeHead(200, { 'content-type': 'application/pdf' })
      return res.end(pdf(`${step} ${id}`))
    }
    if (what === 'orders' && step && AFTER[step]) {
      const shipment = step === 'ready' ? { packetId: `PKT-${id}`, trackingNumber: `DX${id}`, courier: 'Demo Express' } : null
      return send(200, { status: AFTER[step], shipment })
    }
    if (what === 'manifests') return send(200, { manifestId: `MAN-${body.packets.join('-')}` })
    if (what === 'listings' && !id) {
      const taskId = `T-${++n}`
      tasks.set(taskId, body.rows)
      return send(200, { taskId })
    }
    if (what === 'listings' && id === 'tasks') return send(200, { status: 'done', rows: (tasks.get(step) ?? []).map(r => ({ sku: r.sku, ok: true, listingRef: `L-${r.sku}` })) })
    if (what === 'inventory' || what === 'prices') return send(200, { results: body.items.map((i: { sku: string }) => ({ sku: i.sku, ok: true })) })
    if (what === 'returns' && step) return send(200, { ok: true })
    if (what === 'payouts') return send(200, { lines: state.payouts })
    return send(404, { error: 'not found' })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return { ...state, url: `http://127.0.0.1:${port}`, close: () => new Promise(resolve => server.close(() => resolve())) }
}

const STATUS: Record<DemoOrder['status'], MarketStatus> = {
  NEW: 'created',
  ACCEPTED: 'accepted',
  PACKED: 'packed',
  READY: 'ready_to_dispatch',
  SHIPPED: 'shipped',
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
  RETURNED: 'returned',
}

const shipmentOf = (s: DemoOrder['shipment'] | null | undefined): ShipmentInfo | null =>
  s ? { packetId: s.packetId ?? null, trackingNumber: s.trackingNumber ?? null, courier: s.courier ?? null } : null

const orderEvent = (o: DemoOrder, key = `${o.id}:${o.status}:${o.updatedAt}`): PushEvent => ({ key, type: 'order', externalOrderId: o.id, occurredAt: o.updatedAt, payload: o })

/** The demo channel's adapter, as its kit would build it from the store's saved details. */
export function demoAdapter(creds: AdapterCreds, base: string): MarketplaceAdapter {
  let session: Record<string, string> | null = creds.session?.access_token ? { ...creds.session } : null
  async function token(): Promise<string> {
    if (session?.access_token && Number(session.expires_at) > Date.now() + 5000) return session.access_token
    const grant = session?.refresh_token ? { grant_type: 'refresh_token', refresh_token: session.refresh_token } : { grant_type: 'client_credentials' }
    const t = await call<{ access_token: string; refresh_token: string; expires_in: number }>('POST', '/oauth/token', { ...grant, client_id: creds.fields.app_id, client_secret: creds.fields.app_secret }, false)
    session = { access_token: t.access_token, refresh_token: t.refresh_token, expires_at: String(Date.now() + t.expires_in * 1000) }
    return t.access_token
  }
  async function call<T>(method: string, path: string, body?: unknown, auth = true): Promise<T> {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${await token()}` } : {}) },
      body: body == null ? undefined : JSON.stringify(body),
    })
    if (!res.ok) throw new Error(`Demo Market answered ${res.status}`)
    return (res.headers.get('content-type') ?? '').includes('application/pdf') ? ((Buffer.from(await res.arrayBuffer()) as unknown) as T) : ((await res.json()) as T)
  }
  const moved = async (path: string, body?: unknown): Promise<OrderActionResult> => {
    const r = await call<{ status: DemoOrder['status']; shipment: DemoOrder['shipment'] | null }>('POST', path, body ?? {})
    return { ok: true, status: STATUS[r.status], shipment: shipmentOf(r.shipment), raw: r }
  }
  return {
    channel: 'demo' as never,
    mode: creds.mode,
    async test() {
      const me = await call<{ name: string }>('GET', '/v1/seller')
      return { ok: true, message: `Connected as ${me.name}` }
    },
    session: () => session,
    parsePush(body) {
      const events = (body as { events?: unknown })?.events
      if (!Array.isArray(events)) throw new Error('Not a Demo Market notice')
      return events.map((e: { id: string; type: string; order?: DemoOrder }) =>
        e.order ? orderEvent(e.order, e.id) : { key: e.id, type: e.type, externalOrderId: null, occurredAt: null, payload: e }
      )
    },
    async handleEvent(event) {
      return event.type === 'ping'
    },
    normalize(event): NormalizedOrder | null {
      const o = event.payload as DemoOrder
      if (!o?.id || !STATUS[o.status]) return null
      return {
        channel: 'demo' as never,
        externalOrderId: o.id,
        status: STATUS[o.status],
        rawStatus: o.status,
        eventAt: o.updatedAt,
        placedAt: o.placedAt ?? null,
        logistics: o.shipBy === 'seller' ? 'self' : 'marketplace',
        currency: o.currency ?? null,
        total: o.items.reduce((s, i) => s + i.price * i.qty, 0),
        shipping: o.buyer ? { city: o.buyer.city ?? null, state: o.buyer.region ?? null, postalCode: o.buyer.postcode ?? null, country: o.buyer.country ?? null } : null,
        shipment: shipmentOf(o.shipment),
        returnInfo: o.return
          ? { externalReturnId: o.return.id, type: o.return.type ?? 'customer', status: o.return.status ?? 'initiated', reason: o.return.reason ?? null, lineIds: o.return.lineIds, refundAmount: o.return.refund ?? null }
          : null,
        lines: o.items.map(i => ({ lineId: i.lineId, sku: i.sku, quantity: i.qty, unitPrice: i.price })),
        raw: o,
      }
    },
    async pollOrders(since) {
      return (await call<{ orders: DemoOrder[] }>('GET', `/v1/orders?since=${encodeURIComponent(since.toISOString())}`)).orders.map(o => orderEvent(o))
    },
    async ack(ids) {
      await call('POST', '/v1/orders/ack', { ids })
    },
    async pushInventory(updates) {
      return (await call<{ results: { sku: string; ok: boolean }[] }>('POST', '/v1/inventory', { items: updates })).results
    },
    async pushPrices(updates) {
      return (await call<{ results: { sku: string; ok: boolean }[] }>('POST', '/v1/prices', { items: updates })).results
    },
    orderAction: input => moved(`/v1/orders/${input.externalOrderId}/${ACTION_PATH[input.action]}`, { reason: input.reason, lines: input.lineIds }),
    shipOrder: input => moved(`/v1/orders/${input.externalOrderId}/ship`, { courier: input.tracking.courier, trackingNumber: input.tracking.trackingNumber }),
    markDelivered: input => moved(`/v1/orders/${input.externalOrderId}/deliver`, { at: input.deliveredAt }),
    async document(kind, externalOrderId) {
      return { contentType: 'application/pdf', filename: `demo-${kind}-${externalOrderId}.pdf`, body: await call<Buffer>('GET', `/v1/orders/${externalOrderId}/${kind}`) }
    },
    async createManifest(packetIds) {
      return call<{ manifestId: string }>('POST', '/v1/manifests', { packets: packetIds })
    },
    submitListings: rows => call<{ taskId: string }>('POST', '/v1/listings', { rows }),
    listingTask: async taskId => ({ taskId, ...(await call<{ status: 'done'; rows: { sku: string; ok: boolean; listingRef: string }[] }>('GET', `/v1/listings/tasks/${taskId}`)) }),
    async returnAction(input) {
      return call<{ ok: boolean }>('POST', `/v1/returns/${input.externalReturnId}/${input.action}`, { note: input.note })
    },
    async settlements(range) {
      const { lines } = await call<{ lines: DemoPayoutLine[] }>('GET', `/v1/payouts?from=${range.from}&to=${range.to}`)
      return lines.map(l => ({ settlementRef: l.ref, externalOrderId: l.orderId, lineType: l.type, gross: l.gross, commission: l.commission, fees: l.fees, taxWithheld: l.tax, net: l.net, postedOn: l.postedOn, raw: l }))
    },
  }
}

/** The demo channel's kit: the fields its connect panel asks for, and its adapter against `server`. */
export function registerDemoKit(server: Pick<DemoServer, 'url'>): void {
  registerMarketplaceKit('demo', {
    fields: [
      { key: 'app_id', label: 'App ID' },
      { key: 'app_secret', label: 'App secret', secret: true },
    ],
    adapter: creds => demoAdapter(creds, server.url),
  })
}
