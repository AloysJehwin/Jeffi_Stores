import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('server-only', () => ({}))
const { mockQueryOne, mockCp, mockDelhivery, mockShiprocket, mockCreds } = vi.hoisted(() => ({
  mockQueryOne: vi.fn(), mockCp: vi.fn(), mockDelhivery: vi.fn(), mockShiprocket: vi.fn(), mockCreds: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryMany: vi.fn(), queryOne: mockQueryOne }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: async () => 't1' }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: mockCp }) }))
vi.mock('@/lib/integrations/resolve', () => ({
  resolveDelhiveryToken: mockDelhivery,
  resolveShiprocketAuth: mockShiprocket,
  hasOwnDelhiveryToken: vi.fn(async () => false),
  hasOwnShiprocketAuth: vi.fn(async () => false),
  resolveRegistryCourierCreds: mockCreds,
}))
vi.mock('@/lib/shipping/providers/delhivery', () => ({ delhiveryProvider: { id: 'delhivery', label: 'Delhivery' } }))
vi.mock('@/lib/shipping/providers/shiprocket', () => ({ shiprocketProvider: { id: 'shiprocket', label: 'Shiprocket' } }))

import { carrierForBooking, defaultProvider, enabledProviders, getProvider, invalidateDefaultProvider } from '@/lib/shipping/providers'
import { invalidateCourierRegistry } from '@/lib/shipping/providers/registry'
import { COURIER_TEMPLATE, mapStatus, parseCourierConfig, pick, render } from '@/lib/shipping/providers/generic/config'
import { TrackingError } from '@/lib/shipping/tracking-types'

const config = {
  auth: { type: 'header', name: 'X-Key', prefix: 'K ' },
  headers: { 'X-Client': 'jeffi' },
  operations: {
    create: { method: 'POST', path: '/orders', body: { ref: '{{order.invoiceRef}}', cod: '{{payment.cod}}', to: '{{consignee.name}} ({{consignee.pin}})', grams: '{{package.weightGrams}}' }, ok: 'success', error: 'message', map: { awb: 'data.awb', courierName: 'data.partner' } },
    track: { method: 'GET', path: '/track/{{awb}}', map: { status: 'status', statusTime: 'at', edd: 'eta', scans: 'events', 'scan.status': 's', 'scan.time': 't', 'scan.location': 'l' } },
    cancel: { method: 'POST', path: '/orders/{{awb}}/cancel', bodyType: 'form', body: { reason: 'store' } },
    rate: { method: 'GET', path: '/rate', query: { from: '{{origin.pin}}', to: '{{destination.pin}}', g: '{{weightGrams}}' }, map: { charge: 'price', etaDays: 'days', zone: 'zone' } },
    serviceability: { method: 'GET', path: '/pin/{{pin}}', map: { serviceable: 'ok', cod: 'cod' } },
    label: { method: 'GET', path: '/label/{{awb}}', map: { url: 'url', base64: 'pdf' } },
    test: { method: 'GET', path: '/me' },
  },
  statusMap: { Booked: 'created', 'In Transit': 'in_transit', Delivered: 'delivered', NDR: 'delivery_attempted' },
  webhook: { awb: 'awb', status: 'status' },
}
const row = (over: Record<string, unknown> = {}) => ({
  slug: 'swift', label: 'Swift', builtin: false, enabled: true, priority: 5, base_url: 'https://api.swift.test/v2', config, credentials: { api_key: 'PROVIDER_SWIFT_API_KEY' }, ...over,
})
const coded = (slug: string, priority: number, enabled = true) => ({ slug, label: slug, builtin: true, enabled, priority, base_url: null, config: {}, credentials: {} })

const fetchMock = vi.fn()
const reply = (status: number, body: unknown) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
const shipment = {
  tenantId: 't1', orderRef: 'ORD-1', invoiceRef: 'INV-1-a', orderDate: '2026-12-17',
  consignee: { name: 'Asha', phone: '9000000000', address: 'A street', city: 'Chennai', state: 'TN', pin: '600001' },
  payment: { mode: 'cod' as const, codAmount: 500, totalAmount: 500 },
  packages: [{ weightGrams: 400, lengthCm: 10, breadthCm: 10, heightCm: 5 }, { weightGrams: 600, lengthCm: 10, breadthCm: 10, heightCm: 5 }],
  pickupLocation: 'Main', origin: { pin: '600002', address: 'W', phone: '9', sellerName: 'S', city: 'Chennai', state: 'TN' },
  items: [{ name: 'Drill', units: 1, price: 500 }], productDesc: 'Drill',
}

beforeEach(() => {
  vi.clearAllMocks()
  invalidateCourierRegistry()
  invalidateDefaultProvider()
  vi.stubGlobal('fetch', fetchMock)
  mockCp.mockResolvedValue({ rows: [row()] })
  mockCreds.mockResolvedValue({ values: { api_key: 'secret-key', webhook_token: 'hook' }, isOwn: false })
  mockDelhivery.mockResolvedValue('tok')
  mockShiprocket.mockResolvedValue(null)
  mockQueryOne.mockResolvedValue(null)
})
afterEach(() => vi.unstubAllGlobals())

describe('generic courier settings', () => {
  it('accepts the template and a full config, normalising the status map', () => {
    expect(parseCourierConfig(COURIER_TEMPLATE).ok).toBe(true)
    const r = parseCourierConfig(config)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.config.statusMap['in transit']).toBe('in_transit')
  })

  it('names the first bad field', () => {
    const bad = (patch: Record<string, unknown>) => {
      const r = parseCourierConfig({ ...config, ...patch })
      return r.ok ? null : r.error
    }
    expect(parseCourierConfig([])).toEqual({ ok: false, error: 'Settings must be a JSON object' })
    expect(bad({ operations: { track: config.operations.track } })).toMatch(/create is required/)
    expect(bad({ operations: { create: { path: 'orders' } } })).toMatch(/path must start with/)
    expect(bad({ operations: { create: { path: '/a/../b', map: { awb: 'x' } } } })).toMatch(/path/)
    expect(bad({ operations: { create: { path: '/o', map: {} } } })).toMatch(/map.awb is required/)
    expect(bad({ operations: { create: { path: '/o', map: { awb: 'x', price: 'y' } } } })).toMatch(/unknown field price/)
    expect(bad({ operations: { ...config.operations, ship: { path: '/x' } } })).toMatch(/unknown operation ship/)
    expect(bad({ auth: { type: 'header' } })).toMatch(/auth.name/)
    expect(bad({ auth: { type: 'magic' } })).toMatch(/auth.type/)
    expect(bad({ headers: { Authorization: 'x' } })).toMatch(/key env var/)
    expect(bad({ statusMap: { Booked: 'lost' } })).toMatch(/statusMap.Booked/)
    expect(bad({ statusMap: {} })).toMatch(/statusMap is required/)
    expect(bad({ webhook: { awb: 'awb' } })).toMatch(/webhook.status/)
    expect(bad({ timeoutMs: 5 })).toMatch(/timeoutMs/)
    expect(bad({ labelFormat: 'a5' })).toMatch(/labelFormat/)
  })

  it('renders templates keeping whole-value types and picks dotted paths', () => {
    const ctx = { a: { n: 5, s: 'x y' }, list: [1, 2] }
    expect(render({ n: '{{a.n}}', t: 'n={{a.n}}', l: '{{list}}', m: '{{missing}}' }, ctx)).toEqual({ n: 5, t: 'n=5', l: [1, 2], m: null })
    expect(render('/p/{{a.s}}', ctx, true)).toBe('/p/x%20y')
    expect(pick({ a: [{ b: 1 }] }, 'a.0.b')).toBe(1)
    expect(pick(null, 'a')).toBeUndefined()
    const r = parseCourierConfig(config)
    if (r.ok) {
      expect(mapStatus(r.config, ' delivered ')).toBe('delivered')
      expect(mapStatus(r.config, 'unknown')).toBeNull()
    }
  })
})

describe('generic courier adapter', () => {
  it('books a shipment with the key header, filled body and mapped AWB', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, { success: true, data: { awb: 'SW1', partner: 'Swift Air' } }))
    const out = await getProvider('swift').createShipment(shipment)
    expect(out).toMatchObject({ ok: true, awb: 'SW1', courierName: 'Swift Air' })
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe('https://api.swift.test/v2/orders')
    expect(init.headers['X-Key']).toBe('K secret-key')
    expect(init.headers['X-Client']).toBe('jeffi')
    expect(init.redirect).toBe('error')
    expect(JSON.parse(init.body)).toEqual({ ref: 'INV-1-a', cod: true, to: 'Asha (600001)', grams: 1000 })
    expect(mockCreds).toHaveBeenCalledWith('swift', { api_key: 'PROVIDER_SWIFT_API_KEY' }, 't1')
  })

  it('reports the carrier message when it refuses, and a missing AWB', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, { success: false, message: 'Pincode not served' }))
    expect(await getProvider('swift').createShipment(shipment)).toMatchObject({ ok: false, status: 422, error: 'Swift: Pincode not served' })
    fetchMock.mockResolvedValueOnce(reply(500, { message: 'down' }))
    expect(await getProvider('swift').createShipment(shipment)).toMatchObject({ ok: false, status: 502 })
    fetchMock.mockResolvedValueOnce(reply(200, { success: true, data: {} }))
    expect(await getProvider('swift').createShipment(shipment)).toMatchObject({ ok: false, error: 'Swift sent no AWB' })
  })

  it('refuses to call without a key, when switched off or unknown', async () => {
    mockCreds.mockResolvedValueOnce({ values: {}, isOwn: false })
    expect(await getProvider('swift').createShipment(shipment)).toMatchObject({ ok: false, error: 'Swift has no key for this store' })
    invalidateCourierRegistry()
    mockCp.mockResolvedValue({ rows: [row({ enabled: false })] })
    expect(await getProvider('swift').createShipment(shipment)).toMatchObject({ ok: false, error: 'Swift is switched off' })
    expect(await getProvider('nobody').createShipment(shipment)).toMatchObject({ ok: false, status: 404 })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('tracks with the status map and scans; a 404 is no record', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, { status: 'In Transit', at: '2026-12-17T10:00:00Z', eta: '2026-12-19', events: [{ s: 'Picked', t: 't1', l: 'Chennai' }] }))
    const t = await getProvider('swift').track('SW 1', 't1')
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://api.swift.test/v2/track/SW%201')
    expect(t).toMatchObject({ awb: 'SW 1', status: 'In Transit', shipmentStatus: 'in_transit', expectedDelivery: '2026-12-19', scans: [{ activity: 'Picked', date: 't1', location: 'Chennai' }] })
    fetchMock.mockResolvedValueOnce(reply(200, { status: 'NDR' }))
    expect((await getProvider('swift').track('SW1'))?.isNdr).toBe(true)
    fetchMock.mockResolvedValueOnce(reply(404, {}))
    expect(await getProvider('swift').track('SW1')).toBeNull()
    fetchMock.mockResolvedValueOnce(reply(503, {}))
    await expect(getProvider('swift').track('SW1')).rejects.toBeInstanceOf(TrackingError)
  })

  it('quotes rates from query params, serviceability and transit days', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, { price: '84.5', days: 3, zone: 'B' }))
    const q = await getProvider('swift').quoteRate({ originPin: '600002', destinationPin: '110001', cod: false, chargedWeightGrams: 500 })
    expect(q).toMatchObject({ charge: 84.5, etaDays: 3, zone: 'B', chargedWeightGrams: 500 })
    const u = new URL(String(fetchMock.mock.calls[0][0]))
    expect(Object.fromEntries(u.searchParams)).toEqual({ from: '600002', to: '110001', g: '500' })
    fetchMock.mockResolvedValueOnce(reply(200, { ok: 'yes', cod: false }))
    expect(await getProvider('swift').serviceability('110001', { originPin: '600002', cod: true, weightKg: 1 })).toMatchObject({ serviceable: true, cod: false })
    fetchMock.mockResolvedValueOnce(reply(200, { price: 10, days: 4 }))
    expect(await getProvider('swift').transitDays({ originPin: '600002', destPin: '110001', cod: false, weightKg: 1 })).toBe(4)
    fetchMock.mockRejectedValueOnce(new Error('offline'))
    expect(await getProvider('swift').transitDays({ originPin: '600002', destPin: '110001', cod: false, weightKg: 1 })).toBeNull()
  })

  it('cancels with a form body, prints labels and verifies keys', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, { done: true }))
    expect(await getProvider('swift').cancelShipment({ awb: 'SW1' }, 't1')).toMatchObject({ ok: true })
    expect(fetchMock.mock.calls[0][1].body).toBe('reason=store')
    fetchMock.mockResolvedValueOnce(reply(200, { url: 'https://cdn.swift.test/l.pdf' }))
    expect(await getProvider('swift').printLabels(['SW1'], '4x6')).toEqual({ ok: true, kind: 'url', url: 'https://cdn.swift.test/l.pdf' })
    fetchMock.mockResolvedValueOnce(reply(200, { pdf: Buffer.from('%PDF').toString('base64') }))
    const l = await getProvider('swift').printLabels(['SW1'], '4x6')
    expect(l.ok && l.kind === 'pdf' && Buffer.from(l.pdf).toString()).toBe('%PDF')
    fetchMock.mockResolvedValueOnce(reply(401, {}))
    expect(await getProvider('swift').verifyCredentials({ api_key: 'bad' })).toBe('invalid')
    fetchMock.mockResolvedValueOnce(reply(200, {}))
    expect(await getProvider('swift').verifyCredentials({ api_key: 'good' })).toBe('valid')
  })

  it('keeps pickups inline and has no shipment edits or return pickups', async () => {
    const p = getProvider('swift')
    expect(await p.pickupLocations.upsert({ name: 'Main', phone: '9', pin: '600002', address: 'W' })).toEqual({ ok: true, remoteName: 'Main' })
    expect(await p.pickupLocations.list()).toEqual([])
    expect(await p.schedulePickup({ pickupDate: '2026-12-18', pickupLocation: 'Main', awbs: ['SW1'] })).toEqual({ ok: true, pickupId: null, raw: null })
    expect((await p.updateShipment({ awb: 'SW1' }, {})).ok).toBe(false)
    await expect(p.createReverseShipment({} as any)).rejects.toThrow(/not set up/)
  })
})

describe('carrier selection with the registry', () => {
  it('orders carriers by priority, adds ready registry couriers and drops switched-off ones', async () => {
    mockCp.mockResolvedValue({ rows: [row({ priority: 5 }), coded('delhivery', 10), coded('shiprocket', 20)] })
    mockShiprocket.mockResolvedValue({ email: 'a', password: 'b' })
    expect((await enabledProviders('t1')).map(p => p.id)).toEqual(['swift', 'delhivery', 'shiprocket'])
    invalidateCourierRegistry()
    mockCp.mockResolvedValue({ rows: [row({ priority: 5 }), coded('delhivery', 10, false), coded('shiprocket', 20)] })
    mockCreds.mockResolvedValue({ values: {}, isOwn: false })
    expect((await enabledProviders('t1')).map(p => p.id)).toEqual(['shiprocket'])
  })

  it('the default skips a switched-off choice and walks the priorities', async () => {
    mockCp.mockResolvedValue({ rows: [coded('delhivery', 10, false), row({ priority: 15 }), coded('shiprocket', 20)] })
    mockQueryOne.mockResolvedValue({ value: 'delhivery' })
    expect((await defaultProvider('t1')).id).toBe('swift')
    invalidateDefaultProvider()
    mockCreds.mockResolvedValue({ values: {}, isOwn: false })
    expect((await defaultProvider('t1')).id).toBe('shiprocket')
    invalidateDefaultProvider()
    invalidateCourierRegistry()
    mockCp.mockResolvedValue({ rows: [] })
    mockQueryOne.mockResolvedValue(null)
    expect((await defaultProvider('t1')).id).toBe('delhivery')
  })

  it('refuses a switched-off carrier and allows COD only on the store own registry account', async () => {
    mockCp.mockImplementation(async (sql: string) =>
      /provider_registry/.test(sql) ? { rows: [row(), coded('shiprocket', 20, false)] } : { rows: [{ kind: 'store', own_delhivery: false, own_shiprocket: false }] })
    expect(await carrierForBooking('t1', { cod: false, requested: 'shiprocket' })).toMatchObject({ ok: false })
    expect(await carrierForBooking('t1', { cod: true, requested: 'swift' })).toMatchObject({ ok: false })
    mockCreds.mockResolvedValue({ values: { api_key: 'own' }, isOwn: true })
    expect(await carrierForBooking('t1', { cod: true, requested: 'swift' })).toMatchObject({ ok: true, provider: { id: 'swift' } })
  })
})
