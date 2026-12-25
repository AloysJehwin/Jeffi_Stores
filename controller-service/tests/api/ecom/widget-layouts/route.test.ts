// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// The owner portal's card layouts: the signed-in owner's own, one set across their stores; no team default.

const { resolveOwnerSession } = vi.hoisted(() => ({ resolveOwnerSession: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: (n: string) => (n === 'owner_sid' ? { value: 'sid' } : undefined) }) }))
vi.mock('@/lib/auth/owner-session', () => ({ OWNER_COOKIE: 'owner_sid', resolveOwnerSession }))
vi.mock('@/lib/auth/session-signals-request', () => ({ extractSessionSignals: () => ({}) }))
const store = vi.hoisted(() => ({
  getLayouts: vi.fn<(...a: any[]) => any>(),
  saveLayout: vi.fn<(...a: any[]) => any>(),
  deleteLayout: vi.fn<(...a: any[]) => any>(),
  publishLayout: vi.fn<(...a: any[]) => any>(),
}))
vi.mock('@controller/lib/widget-layouts/store', () => store)

import { GET, PUT, DELETE } from '@controller/app/api/(ecom)/ecom/widget-layouts/route'

const url = 'https://ecom.jeffistores.in/api/ecom/widget-layouts'
const layout = { v: 1, widgets: [{ id: 'balance', builtin: 'balance', type: 'tile', w: 1, h: 2 }] }
const put = (body: unknown) => PUT(new NextRequest(url, { method: 'PUT', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }))
const del = (q: string) => DELETE(new NextRequest(`${url}?${q}`, { method: 'DELETE' }))

beforeEach(() => {
  vi.clearAllMocks()
  resolveOwnerSession.mockResolvedValue({ id: 'owner-1', email: 'o@example.test', name: 'O' })
  store.getLayouts.mockResolvedValue({ mine: {}, store: { 'portal.wallet.kpis': layout } })
})

describe('/api/ecom/widget-layouts', () => {
  it('401s without an owner session', async () => {
    resolveOwnerSession.mockResolvedValue(null)
    expect((await GET(new NextRequest(url))).status).toBe(401)
    expect((await put({ area: 'portal.wallet.kpis', layout })).status).toBe(401)
    expect((await del('area=portal.wallet.kpis')).status).toBe(401)
    expect(store.saveLayout).not.toHaveBeenCalled()
  })

  it("reads the owner's layouts; owners never publish", async () => {
    expect(await (await GET(new NextRequest(url))).json()).toEqual({ mine: {}, store: { 'portal.wallet.kpis': layout }, canPublish: false })
    expect(store.getLayouts).toHaveBeenCalledWith('owner', 'owner-1')
  })

  it('saves and resets their own layout', async () => {
    expect((await put({ area: 'portal.wallet.kpis', layout })).status).toBe(200)
    expect(store.saveLayout).toHaveBeenCalledWith('owner', 'owner-1', 'portal.wallet.kpis', layout)
    expect((await del('area=portal.wallet.kpis')).status).toBe(200)
    expect(store.deleteLayout).toHaveBeenCalledWith('owner', 'owner-1', 'portal.wallet.kpis')
  })

  it('refuses a bad body and any default for everyone', async () => {
    expect((await put({ area: 'portal', layout })).status).toBe(400)
    expect((await put({ area: 'portal.wallet.kpis', layout: null })).status).toBe(400)
    expect((await put({ area: 'portal.wallet.kpis', layout, store: true })).status).toBe(403)
    expect((await del('area=portal.wallet.kpis&store=1')).status).toBe(403)
    expect(store.saveLayout).not.toHaveBeenCalled()
    expect(store.publishLayout).not.toHaveBeenCalled()
  })
})
