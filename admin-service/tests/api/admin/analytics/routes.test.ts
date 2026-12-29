import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'
import { hasScope } from '@/lib/auth/scopes'
import { INDIA_REGION, defaultsForCountry, type StoreRegion } from '@/lib/region/store-region'

const auth = vi.hoisted(() => ({ admin: { adminId: 'a1', role: 'admin', scopes: ['dashboard:read', 'orders:read'] } }))
const tx = vi.hoisted(() => ({ calls: [] as { text: string; values: unknown[] }[], rows: (_text: string): Record<string, unknown>[] => [] }))
vi.mock('@/lib/auth/jwt', () => ({
  requireAdminScope: vi.fn(async (_req: unknown, scope: string | null) =>
    scope && !hasScope(auth.admin.role, auth.admin.scopes, scope)
      ? NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
      : auth.admin
  ),
}))
vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(async () => ({ rows: [] })),
  queryOne: vi.fn(),
  queryMany: vi.fn(async () => []),
  withTransaction: vi.fn(async (fn: (c: unknown) => unknown) =>
    fn({
      query: vi.fn(async (text: string, values: unknown[] = []) => {
        tx.calls.push({ text, values })
        return { rows: tx.rows(text) }
      }),
    })
  ),
}))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn() }))

import { getStoreRegion } from '@/lib/region/store-region-server'
import { GET as catalogGET } from '@admin/app/api/(admin)/admin/analytics/catalog/route'
import { POST as queryPOST } from '@admin/app/api/(admin)/admin/analytics/query/route'
import { GET as layoutsGET, PUT as layoutsPUT, DELETE as layoutsDELETE } from '@admin/app/api/(admin)/admin/analytics/layouts/route'
import { GET as listGET, POST as createPOST } from '@admin/app/api/(admin)/admin/analytics/dashboards/route'
import { GET as oneGET, PATCH as onePATCH, DELETE as oneDELETE } from '@admin/app/api/(admin)/admin/analytics/dashboards/[id]/route'
import { GET as sharesGET, PUT as sharesPUT } from '@admin/app/api/(admin)/admin/analytics/dashboards/[id]/shares/route'
import { query, queryMany, queryOne } from '@/lib/shared/db'

const ID = '6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f'
const OTHER = '7a1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f'
const base = 'http://localhost/api/admin/analytics'
const req = (method: string, path: string, body?: unknown) =>
  new NextRequest(`${base}${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }) })
const ctx = { params: Promise.resolve({ id: ID }) }
const GERMANY: StoreRegion = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
const LAYOUT = { v: 1, widgets: [{ id: 'w1', type: 'tile', w: 1, h: 1, series: [{ measure: 'orders.placed' }] }] }
const dashRow = (owner = 'a1', team = 'none', share: string | null = null) => ({
  id: ID,
  owner_id: owner,
  owner_name: 'Asha',
  name: 'Sales',
  description: '',
  layout: LAYOUT,
  settings: {},
  template_key: null,
  team_access: team,
  share_access: share,
  updated_at: '2026-12-22T00:00:00Z',
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
  auth.admin = { adminId: 'a1', role: 'admin', scopes: ['dashboard:read', 'orders:read'] }
  tx.calls = []
  tx.rows = () => []
})

describe('/api/admin/analytics/catalog', () => {
  it('offers only the measures the caller may read', async () => {
    const j = await (await catalogGET(req('GET', '/catalog'))).json()
    const ids = j.catalog.measures.map((m: { id: string }) => m.id)
    expect(ids).toContain('orders.placed')
    expect(ids).not.toContain('payments.collected')
    expect(ids).not.toContain('orders.cod_outstanding')
    expect(j.canShare).toBe(false)
    expect(j.canPublish).toBe(false)
    const orders = j.catalog.cubes.find((c: { id: string }) => c.id === 'orders')
    expect(orders.dims.map((d: { id: string }) => d.id)).not.toContain('customer')
  })

  it('leaves out what only a store in India counts for a store abroad', async () => {
    auth.admin.scopes = ['orders:read', 'financial:read', 'messaging:read', 'delhivery:read']
    const read = async () => (await (await catalogGET(req('GET', '/catalog'))).json()).catalog
    const has = (c: { measures: { id: string }[] }, id: string) => c.measures.some((m) => m.id === id)
    const orders = (c: { cubes: { id: string; dims: { id: string; values?: string[] }[] }[] }) => c.cubes.find((x) => x.id === 'orders')!.dims
    const indian = ['orders.rto', 'orders.rto_rate', 'orders.courier_cost', 'orders.cod_outstanding', 'payments.fee_tax', 'orders.awb_shipments', 'orders.awb_on_time_rate', 'pickups.requests']

    const india = await read()
    expect(indian.filter((id) => !has(india, id))).toEqual([])
    expect(india.groups).toEqual(expect.arrayContaining(['cod', 'settlements']))
    expect(orders(india).map((d) => d.id)).toEqual(expect.arrayContaining(['b2b', 'interstate']))

    vi.mocked(getStoreRegion).mockResolvedValue(GERMANY)
    const abroad = await read()
    expect(indian.filter((id) => has(abroad, id))).toEqual([])
    expect(abroad.groups).not.toEqual(expect.arrayContaining(['cod']))
    expect(abroad.groups).not.toEqual(expect.arrayContaining(['settlements']))
    expect(has(abroad, 'orders.placed') && has(abroad, 'payments.collected')).toBe(true)
    expect(orders(abroad).map((d) => d.id)).not.toEqual(expect.arrayContaining(['b2b']))
    expect(orders(abroad).map((d) => d.id)).not.toEqual(expect.arrayContaining(['interstate']))
    const paid = (c: Parameters<typeof orders>[0]) => orders(c).find((d) => d.id === 'payment_status')?.values ?? []
    expect(paid(abroad).filter((v) => /cod|rto/.test(v))).toEqual([])
    expect(paid(abroad)).toEqual(paid(india).filter((v) => !/cod|rto/.test(v)))
  })
})

describe('/api/admin/analytics/query', () => {
  it('refuses unknown measures and measures outside the caller scopes', async () => {
    expect((await queryPOST(req('POST', '/query', { series: [{ measure: 'orders.nope' }], from: '2026-12-01', to: '2026-12-03' }))).status).toBe(400)
    expect((await queryPOST(req('POST', '/query', { series: [{ measure: 'payments.collected' }], from: '2026-12-01', to: '2026-12-03' }))).status).toBe(403)
    expect(tx.calls).toEqual([])
  })

  it('runs a total read-only with every value bound', async () => {
    tx.rows = (text) => (text.startsWith('SELECT') ? [{ m0: '5' }] : [])
    const res = await queryPOST(req('POST', '/query', { series: [{ measure: 'orders.placed' }], from: '2026-12-01', to: '2026-12-03', filters: [{ dim: 'status', op: 'is', values: ["x'; DROP TABLE orders; --"] }] }))
    expect(res.status).toBe(200)
    const j = await res.json()
    expect(j.result.series[0]).toMatchObject({ measure: 'orders.placed', total: 5, compareTotal: null })
    expect(tx.calls[0].text).toBe('SET TRANSACTION READ ONLY')
    const sel = tx.calls.find((c) => c.text.startsWith('SELECT'))!
    expect(sel.text).toContain('FROM orders o')
    expect(sel.text).not.toContain('DROP TABLE')
    expect(sel.values).toEqual(['2026-12-01', '2026-12-03', ["x'; DROP TABLE orders; --"]])
  })

  it('fills every day bucket and compares with the previous span', async () => {
    tx.rows = (text) =>
      text.startsWith('SELECT')
        ? [
            { g: 1, m0: '3' },
            { g: 0, k: '2026-12-02', m0: '3' },
          ]
        : []
    const j = await (await queryPOST(req('POST', '/query', { series: [{ measure: 'orders.placed' }], grain: 'day', from: '2026-12-01', to: '2026-12-03', compare: 'previous' }))).json()
    expect(j.result.labels).toEqual(['2026-12-01', '2026-12-02', '2026-12-03'])
    expect(j.result.series[0].values).toEqual([null, 3, null])
    expect(j.result.compareFrom).toBe('2026-11-28')
    expect(tx.calls.filter((c) => c.text.startsWith('SELECT'))).toHaveLength(2)
  })

  it("counts a widget's today by the store's own clock", async () => {
    const today = { series: [{ measure: 'orders.placed' }], from: '2026-12-25', to: '2026-12-25' }
    const rangeRun = async () => (await (await queryPOST(req('POST', '/query', today))).json()).result
    vi.useFakeTimers({ now: new Date('2026-12-24T15:00:00Z'), toFake: ['Date'] })
    try {
      // Still the 24th in India, where a day to come falls back to 30 days; the 25th has begun in Sydney.
      expect(await rangeRun()).toMatchObject({ from: '2026-11-25', to: '2026-12-24' })
      vi.mocked(getStoreRegion).mockResolvedValue({ country: 'AU', isIndia: false, ...defaultsForCountry('AU') } as StoreRegion)
      expect(await rangeRun()).toMatchObject({ from: '2026-12-25', to: '2026-12-25' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('names the provider an order starts with as its courier in India only', async () => {
    const byCourier = async () => {
      await queryPOST(req('POST', '/query', { series: [{ measure: 'orders.shipped' }], dim: 'courier', from: '2026-12-01', to: '2026-12-03' }))
      return tx.calls.at(-1)!.text
    }
    expect(await byCourier()).toContain(`COALESCE(NULLIF(o.courier_name, ''), NULLIF(o.shipping_provider, ''), 'Unknown')`)
    vi.mocked(getStoreRegion).mockResolvedValue(GERMANY)
    const abroad = await byCourier()
    expect(abroad).toContain(`o.shipping_provider NOT IN ('', 'delhivery', 'manual') THEN o.shipping_provider END, 'Unknown')`)
    expect(abroad).not.toContain(`NULLIF(o.shipping_provider, '')`)
  })
})

describe('/api/admin/analytics/layouts', () => {
  it('returns my layouts and the store defaults', async () => {
    vi.mocked(queryMany).mockResolvedValueOnce([
      { area_key: 'orders.overview.kpis', admin_id: 'a1', layout: LAYOUT },
      { area_key: 'products.overview.kpis', admin_id: null, layout: LAYOUT },
    ])
    const j = await (await layoutsGET(req('GET', '/layouts'))).json()
    expect(Object.keys(j.mine)).toEqual(['orders.overview.kpis'])
    expect(Object.keys(j.store)).toEqual(['products.overview.kpis'])
    expect(j.canPublish).toBe(false)
  })

  it('saves my own layout; publishing a store default needs page_defaults:write', async () => {
    expect((await layoutsPUT(req('PUT', '/layouts', { area: 'Bad Key', layout: LAYOUT }))).status).toBe(400)
    expect((await layoutsPUT(req('PUT', '/layouts', { area: 'orders.overview.kpis', layout: LAYOUT, store: true }))).status).toBe(403)
    expect(query).not.toHaveBeenCalled()
    expect((await layoutsPUT(req('PUT', '/layouts', { area: 'orders.overview.kpis', layout: LAYOUT }))).status).toBe(200)
    expect(vi.mocked(query).mock.calls[0][1]?.slice(0, 2)).toEqual(['orders.overview.kpis', 'a1'])

    auth.admin = { adminId: 'o1', role: 'super_admin', scopes: ['page_defaults:write'] }
    expect((await layoutsPUT(req('PUT', '/layouts', { area: 'orders.overview.kpis', layout: LAYOUT, store: true }))).status).toBe(200)
    expect(String(vi.mocked(query).mock.calls[1][0])).toContain('WHERE admin_id IS NULL')
  })

  it('resets my layout or the store default', async () => {
    expect((await layoutsDELETE(req('DELETE', '/layouts?area=orders.overview.kpis'))).status).toBe(200)
    expect(vi.mocked(query).mock.calls[0][1]).toEqual(['a1', 'orders.overview.kpis'])
    expect((await layoutsDELETE(req('DELETE', '/layouts?area=orders.overview.kpis&store=1'))).status).toBe(403)
  })
})

describe('/api/admin/analytics/dashboards', () => {
  it('needs dashboard:read', async () => {
    auth.admin.scopes = ['orders:read']
    expect((await listGET(req('GET', '/dashboards'))).status).toBe(403)
  })

  it('creates from a template, keeping only the widgets the caller may see', async () => {
    vi.mocked(queryOne).mockImplementation(async (text: string) => {
      if (text.includes('COUNT(*)')) return { n: '0' }
      if (text.startsWith('INSERT')) return { id: ID }
      return dashRow()
    })
    tx.rows = (text) => (text.startsWith('INSERT') ? [{ id: ID }] : [])
    expect((await createPOST(req('POST', '/dashboards', { name: '  ' }))).status).toBe(400)
    const res = await createPOST(req('POST', '/dashboards', { name: 'Sales', template: 'sales' }))
    expect(res.status).toBe(201)
    const insert = tx.calls.find((c) => c.text.startsWith('INSERT'))!
    const layout = JSON.parse(String(insert.values[3]))
    const measures = layout.widgets.flatMap((w: { series: { measure: string }[] }) => w.series.map((s) => s.measure))
    expect(measures.length).toBeGreaterThan(0)
    expect(measures.every((m: string) => m.startsWith('orders.') || m.startsWith('lines.'))).toBe(true)
  })

  it('starts a store abroad from a template without the courier returns', async () => {
    vi.mocked(queryOne).mockImplementation(async (text: string) => (text.includes('COUNT(*)') ? { n: '0' } : text.startsWith('INSERT') ? { id: ID } : dashRow()))
    tx.rows = (text) => (text.startsWith('INSERT') ? [{ id: ID }] : [])
    const measuresFor = async (region: StoreRegion) => {
      vi.mocked(getStoreRegion).mockResolvedValue(region)
      tx.calls = []
      expect((await createPOST(req('POST', '/dashboards', { name: 'Fulfilment', template: 'fulfilment' }))).status).toBe(201)
      const insert = tx.calls.find((c) => c.text.startsWith('INSERT'))!
      return JSON.parse(String(insert.values[3])).widgets.flatMap((w: { series: { measure: string }[] }) => w.series.map((s) => s.measure)) as string[]
    }
    const india = await measuresFor(INDIA_REGION)
    expect(india).toContain('orders.rto')
    expect(await measuresFor(GERMANY)).toEqual(india.filter((m) => m !== 'orders.rto'))
  })

  it('stops at the dashboard limit', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ n: '50' })
    expect((await createPOST(req('POST', '/dashboards', { name: 'One more' }))).status).toBe(409)
  })

  it("keeps the boards of page sections apart from the Analytics page's dashboards", async () => {
    vi.mocked(queryMany).mockResolvedValue([{ ...dashRow(), area_key: 'orders.overview.kpis' }])
    const res = await listGET(req('GET', '/dashboards?pages=1'))
    expect((await res.json()).dashboards[0].area).toBe('orders.overview.kpis')
    expect(String(vi.mocked(queryMany).mock.calls[0][0])).toContain('d.area_key IS NOT NULL')
    vi.mocked(queryMany).mockClear()
    await listGET(req('GET', '/dashboards'))
    expect(String(vi.mocked(queryMany).mock.calls[0][0])).toContain('d.area_key IS NULL')
  })

  it("makes a section's board from a ready-made set with only the tiles a KPI row shows", async () => {
    vi.mocked(queryOne).mockImplementation(async (text: string) => (text.includes('COUNT(*)') ? { n: '0' } : text.startsWith('INSERT') ? { id: ID } : dashRow()))
    tx.rows = (text) => (text.startsWith('INSERT') ? [{ id: ID }] : [])
    expect((await createPOST(req('POST', '/dashboards', { name: 'Mine', area: 'Not a key!' }))).status).toBe(400)
    expect((await createPOST(req('POST', '/dashboards', { name: 'Owner', area: 'orders.overview.kpis', kind: 'kpis', template: 'sales' }))).status).toBe(201)
    const insert = tx.calls.find((c) => c.text.startsWith('INSERT'))!
    const widgets = JSON.parse(String(insert.values[3])).widgets as { type: string }[]
    expect(widgets.length).toBeGreaterThan(0)
    expect(widgets.every((w) => w.type === 'tile')).toBe(true)
    expect(insert.values[6]).toBe('orders.overview.kpis')
  })
})

describe('/api/admin/analytics/dashboards/[id]', () => {
  it('hides dashboards the caller cannot see', async () => {
    vi.mocked(queryOne).mockResolvedValue(null)
    expect((await oneGET(req('GET', `/dashboards/${ID}`), ctx)).status).toBe(404)
    expect((await oneGET(req('GET', '/dashboards/nope'), { params: Promise.resolve({ id: 'nope' }) })).status).toBe(404)
  })

  it('lets a viewer read but not edit, and only the owner delete', async () => {
    vi.mocked(queryOne).mockResolvedValue(dashRow(OTHER, 'view'))
    expect((await oneGET(req('GET', `/dashboards/${ID}`), ctx)).status).toBe(200)
    expect((await onePATCH(req('PATCH', `/dashboards/${ID}`, { name: 'Mine' }), ctx)).status).toBe(403)
    expect((await oneDELETE(req('DELETE', `/dashboards/${ID}`), ctx)).status).toBe(403)
    expect(query).not.toHaveBeenCalled()
  })

  it("keeps a card's filters and goal from one who may not read it, also when they save the board", async () => {
    const F = { dim: 'device', op: 'is', values: ['mobile'] }
    const secret = { v: 1, widgets: [{ id: 'w9', type: 'tile', w: 1, h: 1, series: [{ measure: 'google_ads.spend' }], filters: [F], target: 5000 }] }
    vi.mocked(queryOne).mockResolvedValue({ ...dashRow(OTHER, 'edit'), layout: secret })
    const w = (await (await oneGET(req('GET', `/dashboards/${ID}`), ctx)).json()).dashboard.layout.widgets[0]
    expect([w.id, w.target, w.filters]).toEqual(['w9', undefined, undefined])
    tx.rows = (text) => (text.startsWith('UPDATE') ? [{ id: ID }] : [])
    expect((await onePATCH(req('PATCH', `/dashboards/${ID}`, { layout: { v: 1, widgets: [{ ...w, w: 2 }] } }), ctx)).status).toBe(200)
    const saved = JSON.parse(String(tx.calls.find((c) => c.text.startsWith('UPDATE'))!.values[2]))
    expect(saved.widgets[0]).toMatchObject({ w: 2, target: 5000, filters: [F] })
  })

  it('sharing with the team needs dashboard:write', async () => {
    vi.mocked(queryOne).mockResolvedValue(dashRow())
    expect((await onePATCH(req('PATCH', `/dashboards/${ID}`, { teamAccess: 'view' }), ctx)).status).toBe(403)
    auth.admin.scopes = ['dashboard:write', 'orders:read']
    tx.rows = (text) => (text.startsWith('UPDATE') ? [{ id: ID }] : [])
    expect((await onePATCH(req('PATCH', `/dashboards/${ID}`, { teamAccess: 'view', name: 'Team sales' }), ctx)).status).toBe(200)
    expect(tx.calls.find((c) => c.text.startsWith('UPDATE'))!.text).toContain('team_access')
  })
})

describe('/api/admin/analytics/dashboards/[id]/shares', () => {
  it('needs dashboard:write and the owner', async () => {
    expect((await sharesGET(req('GET', `/dashboards/${ID}/shares`), ctx)).status).toBe(403)
    auth.admin.scopes = ['dashboard:write']
    vi.mocked(queryOne).mockResolvedValue(dashRow(OTHER, 'edit'))
    expect((await sharesPUT(req('PUT', `/dashboards/${ID}/shares`, { shares: [] }), ctx)).status).toBe(403)
  })

  it('replaces the named shares', async () => {
    auth.admin.scopes = ['dashboard:write']
    vi.mocked(queryOne).mockResolvedValue(dashRow())
    expect((await sharesPUT(req('PUT', `/dashboards/${ID}/shares`, { shares: [{ adminId: 'x', access: 'view' }] }), ctx)).status).toBe(400)
    const res = await sharesPUT(req('PUT', `/dashboards/${ID}/shares`, { shares: [{ adminId: OTHER, access: 'edit' }] }), ctx)
    expect(res.status).toBe(200)
    const insert = tx.calls.find((c) => c.text.includes('INSERT INTO analytics_dashboard_shares'))!
    expect(insert.values).toEqual([ID, [OTHER], ['edit']])
  })
})
