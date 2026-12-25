import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

// The console's card layouts: any member reads and saves their own; the team default needs team:write.

const h = vi.hoisted(() => ({ session: null as any }))
vi.mock('@/lib/controller-auth/gate', () => ({
  requireController: vi.fn(async () => h.session ?? NextResponse.json({ error: 'Sign in' }, { status: 401 })),
}))
const store = vi.hoisted(() => ({
  getLayouts: vi.fn<(...a: any[]) => any>(),
  saveLayout: vi.fn<(...a: any[]) => any>(),
  deleteLayout: vi.fn<(...a: any[]) => any>(),
  publishLayout: vi.fn<(...a: any[]) => any>(),
}))
vi.mock('@controller/lib/widget-layouts/store', () => store)

import { GET, PUT, DELETE } from '@controller/app/api/(controller)/controller/widget-layouts/route'

const url = 'http://controller.localhost/api/controller/widget-layouts'
const layout = { v: 1, widgets: [{ id: 'revenue', builtin: 'revenue', type: 'tile', w: 1, h: 2 }] }
const put = (body: unknown) => PUT(new NextRequest(url, { method: 'PUT', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }))
const del = (q: string) => DELETE(new NextRequest(`${url}?${q}`, { method: 'DELETE' }))

beforeEach(() => {
  vi.clearAllMocks()
  h.session = { userId: 'u1', role: 'viewer', scopes: null, preset: null }
  store.getLayouts.mockResolvedValue({ mine: { 'console.overview.kpis': layout }, store: {} })
})

describe('/api/controller/widget-layouts', () => {
  it('needs a controller session', async () => {
    h.session = null
    expect((await GET(new NextRequest(url))).status).toBe(401)
    expect((await put({ area: 'console.overview.kpis', layout })).status).toBe(401)
    expect(store.saveLayout).not.toHaveBeenCalled()
  })

  it("reads the member's own layouts and says whether they may publish", async () => {
    const res = await GET(new NextRequest(url))
    expect(await res.json()).toEqual({ mine: { 'console.overview.kpis': layout }, store: {}, canPublish: false })
    expect(store.getLayouts).toHaveBeenCalledWith('staff', 'u1')
    h.session = { userId: 'a1', role: 'administrator', scopes: null, preset: null }
    expect((await (await GET(new NextRequest(url))).json()).canPublish).toBe(true)
  })

  it('saves and resets a read-only member’s own layout', async () => {
    expect((await put({ area: 'console.overview.kpis', layout })).status).toBe(200)
    expect(store.saveLayout).toHaveBeenCalledWith('staff', 'u1', 'console.overview.kpis', layout)
    expect((await del('area=console.overview.kpis')).status).toBe(200)
    expect(store.deleteLayout).toHaveBeenCalledWith('staff', 'u1', 'console.overview.kpis')
  })

  it('400s for a bad area or layout', async () => {
    expect((await put({ area: 'Bad Key', layout })).status).toBe(400)
    expect((await put({ area: 'console.overview.kpis', layout: 'x' })).status).toBe(400)
    expect((await del('area=..')).status).toBe(400)
    expect(store.saveLayout).not.toHaveBeenCalled()
  })

  it('publishes the team default only with team:write', async () => {
    expect((await put({ area: 'console.overview.kpis', layout, store: true })).status).toBe(403)
    expect((await del('area=console.overview.kpis&store=1')).status).toBe(403)
    expect(store.publishLayout).not.toHaveBeenCalled()
    h.session = { userId: 'a1', role: 'administrator', scopes: null, preset: null }
    expect((await put({ area: 'console.overview.kpis', layout, store: true })).status).toBe(200)
    expect(store.publishLayout).toHaveBeenCalledWith('staff', 'a1', 'console.overview.kpis', layout)
    expect((await del('area=console.overview.kpis&store=1')).status).toBe(200)
    expect(store.publishLayout).toHaveBeenLastCalledWith('staff', 'a1', 'console.overview.kpis', null)
  })

  it('500s when storage fails', async () => {
    store.getLayouts.mockRejectedValue(new Error('down'))
    expect((await GET(new NextRequest(url))).status).toBe(500)
    store.saveLayout.mockRejectedValue(new Error('down'))
    expect((await put({ area: 'console.overview.kpis', layout })).status).toBe(500)
  })
})
