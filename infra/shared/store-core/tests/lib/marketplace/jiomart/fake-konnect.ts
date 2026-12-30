import { vi } from 'vitest'

// A fake Fynd Konnect answering in the documented form (konnect.yaml 1.0.0), stubbed into fetch.

export interface FakeOrder {
  id: string
  marketplaceOrderId: string
  orderingChannel: string
  orderStatus: string
  orderDate: string
  updatedAt?: string
  is_self_ship?: boolean
  shippingAddress: Record<string, string>
  orderPrice: { currency: string; orderTotalAmount: number; codAmount: number }
  orderItems: { orderItemId: string; sku: string; quantity: number; orderItemPrice: { totalMarkedPrice: number; discount: number; transferPrice: number; totalItemPrice: number } }[]
  awbNumber?: string[]
  courierName?: string
  invoiceNumber?: string
  invoiceType?: string
}

export interface Call {
  method: string
  path: string
  query: URLSearchParams
  body: any
  token: string | null
}

export function fakeKonnect(opts: { username?: string; password?: string } = {}) {
  const user = opts.username ?? 'store-user'
  const pass = opts.password ?? 'store-pass'
  const calls: Call[] = []
  const orders = new Map<string, FakeOrder>()
  const listings: Record<string, unknown>[] = []
  let issued = 0
  const live = new Set<string>()
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

  const fetchImpl = vi.fn(async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input))
    const method = (init.method ?? 'GET').toUpperCase()
    const headers = new Headers(init.headers)
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null
    const token = headers.get('x-access-token')
    calls.push({ method, path: url.pathname, query: url.searchParams, body, token })

    if (url.pathname === '/aggregator/v1/token') {
      if (url.searchParams.get('username') !== user || url.searchParams.get('password') !== pass) return json({ message: 'Invalid credentials' }, 401)
      const t = `tok-${++issued}`
      live.add(t)
      return json({ access_token: t, expires_in: 86400 })
    }
    if (url.hostname === 'cdn.konnect.test') return new Response(Buffer.from('%PDF-label'), { headers: { 'content-type': 'application/pdf' } })
    if (!token || !live.has(token)) return json({ message: 'Token expired' }, 401)

    const set = (ids: string[], status: string, patch: Partial<FakeOrder> = {}) => {
      for (const id of ids) {
        const o = orders.get(id)
        if (o) Object.assign(o, { orderStatus: status, updatedAt: new Date(Date.parse(o.updatedAt ?? o.orderDate) + 60_000).toISOString() }, patch)
      }
    }
    const ids = Array.isArray(body) ? body.map((b: any) => String(b.orderId)) : []
    const tooMany = (n: number) => Array.isArray(body) && body.length > n

    switch (`${method} ${url.pathname}`) {
      case 'GET /ims/v3/listings': {
        const skus = (url.searchParams.get('skus') ?? '').split(',').filter(Boolean)
        return json({ data: listings.filter(l => !skus.length || skus.includes(String(l.sku))), page: { has_next: false } })
      }
      case 'PUT /ims/v3/inventory':
      case 'PUT /ims/v3/price':
        if (tooMany(500)) return json({ message: 'At most 500 rows' }, 400)
        return json({ success: true, failed: (body as any[]).filter(r => String(r.sku).startsWith('BAD')).map(r => ({ sku: r.sku, message: 'SKU not mapped' })) })
      case 'GET /oms/v3/shipment': {
        const st = url.searchParams.get('orderStatus')
        const id = url.searchParams.get('orderId')
        const ch = url.searchParams.get('orderingChannel')
        const list = [...orders.values()].filter(o => o.orderStatus === st && (!id || o.id === id) && (!ch || o.orderingChannel === ch))
        return json({ data: structuredClone(list), page: { has_next: false } })
      }
      case 'GET /oms/v3/shipment/info': {
        const o = orders.get(url.searchParams.get('orderId') ?? '')
        return json({ data: o ? [{ orderId: o.id, orderStatus: o.orderStatus }] : [] })
      }
      case 'POST /oms/v3/shipment/confirm':
        if (tooMany(20)) return json({ message: 'At most 20 orders' }, 400)
        set(ids, 'CONFIRMED')
        return json({ success: true })
      case 'POST /oms/v3/shipment/invoiceUpdate':
        for (const b of body) set([String(b.orderId)], 'PROCESSING', { invoiceNumber: b.invoiceNumber, invoiceType: b.invoiceType })
        return json({ success: true })
      case 'POST /oms/v3/shipment/courierDetails':
        set(ids, orders.get(ids[0])?.orderStatus ?? 'PROCESSING', { awbNumber: ['AWB123'], courierName: 'Shadowfax' })
        return json({ data: ids.map(orderId => ({ orderId, courierName: 'Shadowfax', courierCode: 'SFX', awbNumber: ['AWB123'] })) })
      case 'POST /oms/v3/shipment/pack':
        set(ids, 'COMPLETED')
        return json({ success: true })
      case 'POST /oms/v3/shipment/labels':
        return json({ data: [{ orderId: ids[0], url: 'https://cdn.konnect.test/label.pdf' }] })
      case 'POST /oms/v3/shipment/invoice':
        return new Response(Buffer.from('%PDF-invoice'), { headers: { 'content-type': 'application/pdf' } })
      case 'POST /oms/v3/shipment/dispatch':
        set(ids, 'TRANSIT')
        return json({ success: true })
      case 'PUT /oms/v3/shipment/awb':
        for (const b of body) set([String(b.orderId)], 'TRANSIT', { awbNumber: [b.awbNumber], courierName: b.courierName, is_self_ship: true })
        return json({ success: true })
      case 'PUT /oms/v3/shipment/status':
        for (const b of body) set([String(b.orderId)], b.orderStatus)
        return json({ success: true })
      case 'POST /oms/v3/shipment/cancel': {
        const late = ids.filter(id => !['CREATED', 'CONFIRMED'].includes(orders.get(id)?.orderStatus ?? ''))
        if (late.length) return json({ message: 'Order already invoiced' }, 422)
        set(ids, 'CANCELLED')
        return json({ success: true })
      }
      case 'POST /oms/v3/shipment/return':
        set(ids, 'CREDIT_NOTE_GENERATED')
        return json({ success: true })
    }
    return json({ message: 'Not found' }, 404)
  })

  vi.stubGlobal('fetch', fetchImpl)
  return {
    calls,
    orders,
    listings,
    /** Ends every token issued so far, as 24 hours would. */
    expireTokens: () => live.clear(),
    add(o: Partial<FakeOrder> & { id: string }) {
      const order: FakeOrder = {
        marketplaceOrderId: `JM-${o.id}`,
        orderingChannel: 'JIOMART',
        orderStatus: 'CREATED',
        orderDate: '2026-12-20T10:00:00Z',
        shippingAddress: { name: 'A Buyer', phone: '9000000000', address1: '1 Main Road', city: 'Chennai', state: 'Tamil Nadu', pincode: '600001' },
        orderPrice: { currency: 'INR', orderTotalAmount: 999.99, codAmount: 0 },
        orderItems: [{ orderItemId: `${o.id}-1`, sku: 'DRILL-500', quantity: 3, orderItemPrice: { totalMarkedPrice: 1200, discount: 200.01, transferPrice: 850, totalItemPrice: 999.99 } }],
        ...o,
      }
      orders.set(order.id, order)
      return order
    },
    path: (p: string) => calls.filter(c => c.path === p),
  }
}
