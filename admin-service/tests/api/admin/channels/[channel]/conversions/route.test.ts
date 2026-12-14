import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

// The real route and change log; auth, the DB and the standard's loaders are faked.
const m = vi.hoisted(() => ({
  requireAdminScope: vi.fn(),
  planGate: vi.fn(),
  saveRule: vi.fn(),
  deleteRule: vi.fn(),
  previewProduct: vi.fn(),
  channelReadiness: vi.fn(),
  conversionsPayload: vi.fn(),
  searchProducts: vi.fn(),
  searchAmazonProductTypes: vi.fn(),
  sql: [] as { sql: string; params: unknown[] }[],
}))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: m.planGate }))
vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(async (sql: string, params: unknown[] = []) => (m.sql.push({ sql, params }), { rows: [] })),
  queryOne: vi.fn(async (sql: string, params: unknown[] = []) => (m.sql.push({ sql, params }), { id: 'log1' })),
  queryMany: vi.fn(async () => []),
}))
vi.mock('@/lib/channel-standard/load', () => ({ saveRule: m.saveRule, deleteRule: m.deleteRule }))
vi.mock('@/lib/channel-standard/report', () => ({
  previewProduct: m.previewProduct,
  channelReadiness: m.channelReadiness,
  conversionsPayload: m.conversionsPayload,
  searchProducts: m.searchProducts,
  searchAmazonProductTypes: m.searchAmazonProductTypes,
}))

import { GET, PUT, DELETE } from '@admin/app/api/(admin)/admin/channels/[channel]/conversions/route'

const ID = '11111111-1111-4111-8111-111111111111'
const WRITER = { adminId: 'a1', email: 'owner@crm.test', role: 'staff', scopes: ['amazon:read', 'amazon:write', 'myntra:read', 'myntra:write', 'merchant_sync:read'] }
const READER = { ...WRITER, scopes: ['amazon:read', 'myntra:read', 'merchant_sync:read'] }
const URL_BASE = 'https://acme.jeffistores.in/api/admin/channels'
const ctx = (channel: string) => ({ params: Promise.resolve({ channel }) })
const get = (channel: string, qs = '') => GET(new NextRequest(`${URL_BASE}/${channel}/conversions${qs}`), ctx(channel))
const put = (channel: string, body: unknown) =>
  PUT(new NextRequest(`${URL_BASE}/${channel}/conversions`, { method: 'PUT', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), ctx(channel))
const del = (channel: string, id: string) => DELETE(new NextRequest(`${URL_BASE}/${channel}/conversions?id=${id}`, { method: 'DELETE' }), ctx(channel))
const logged = () => m.sql.find(s => s.sql.includes('INSERT INTO channel_change_log'))

beforeEach(() => {
  vi.clearAllMocks()
  m.sql = []
  m.requireAdminScope.mockResolvedValue(WRITER)
  m.planGate.mockResolvedValue({ allowed: true, plan: 'pro', upgradeRequired: null })
  m.conversionsPayload.mockResolvedValue({ channel: 'myntra', rules: [] })
  m.saveRule.mockResolvedValue({ id: 'r1' })
  m.deleteRule.mockResolvedValue(true)
})

describe('channels conversions route', () => {
  it('answers 404 for a channel without the standard', async () => {
    expect((await get('gmc')).status).toBe(404)
    expect((await put('gmc', { scope: 'channel' })).status).toBe(404)
    expect((await del('gmc', ID)).status).toBe(404)
    expect(m.requireAdminScope).not.toHaveBeenCalled()
  })

  it("GET needs the channel's read scope", async () => {
    m.requireAdminScope.mockResolvedValue(NextResponse.json({ error: 'nope' }, { status: 403 }))
    expect((await get('myntra')).status).toBe(403)
    expect(m.requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'myntra:read')
  })

  it('GET returns the rules, a preview, readiness or a search by query', async () => {
    expect(await (await get('myntra')).json()).toEqual({ channel: 'myntra', rules: [] })
    m.previewProduct.mockResolvedValue({ productId: ID, groups: [] })
    expect(await (await get('myntra', `?productId=${ID}`)).json()).toEqual({ preview: { productId: ID, groups: [] } })
    expect(m.previewProduct).toHaveBeenCalledWith('myntra', ID)
    m.channelReadiness.mockResolvedValue({ products: 3 })
    expect(await (await get('myntra', '?readiness=1')).json()).toEqual({ readiness: { products: 3 } })
    m.searchProducts.mockResolvedValue([{ id: ID }])
    expect(await (await get('myntra', '?search=span')).json()).toEqual({ products: [{ id: ID }] })
    expect(m.searchProducts).toHaveBeenCalledWith('span')
  })

  it('GET rejects a bad product id and answers 404 for a missing product', async () => {
    expect((await get('myntra', '?productId=nope')).status).toBe(400)
    m.previewProduct.mockResolvedValue(null)
    expect((await get('myntra', `?productId=${ID}`)).status).toBe(404)
  })

  it('GET searches product types on Amazon only', async () => {
    m.searchAmazonProductTypes.mockResolvedValue([{ name: 'WRENCH', displayName: 'Wrench' }])
    expect(await (await get('amazon', '?productTypes=wrench')).json()).toEqual({ productTypes: [{ name: 'WRENCH', displayName: 'Wrench' }] })
    expect(await (await get('myntra', '?productTypes=wrench')).json()).toEqual({ productTypes: [] })
    expect(m.searchAmazonProductTypes).toHaveBeenCalledTimes(1)
  })

  it('PUT and DELETE need the write scope', async () => {
    m.requireAdminScope.mockResolvedValue(READER)
    expect((await put('myntra', { scope: 'channel', mode: 'family' })).status).toBe(403)
    expect((await del('myntra', ID)).status).toBe(403)
    expect(m.saveRule).not.toHaveBeenCalled()
    expect(m.deleteRule).not.toHaveBeenCalled()
  })

  it('PUT rejects a bad scope or id', async () => {
    for (const body of [{}, { scope: 'brand' }, { scope: 'category', categoryId: 'x' }, { scope: 'product', productId: 7 }]) {
      expect((await put('myntra', body)).status).toBe(400)
    }
    expect(m.saveRule).not.toHaveBeenCalled()
  })

  it('PUT saves the rule and logs the change', async () => {
    const body = { scope: 'category', categoryId: ID, mode: 'standalone', settings: { overflow: 'merge' } }
    const res = await put('myntra', body)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, rule: { id: 'r1' } })
    expect(m.saveRule).toHaveBeenCalledWith('myntra', expect.objectContaining(body), 'owner@crm.test')
    expect(logged()?.params).toEqual(expect.arrayContaining(['myntra', 'conversion_rule', 'category', ID, 'applied']))
  })

  it('PUT answers 400 with the reason when saving fails', async () => {
    m.saveRule.mockRejectedValue(new Error('A whole-catalogue rule cannot exclude.'))
    const res = await put('myntra', { scope: 'channel', mode: 'exclude' })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('A whole-catalogue rule cannot exclude.')
  })

  it('DELETE removes a rule, and says so when it is already gone', async () => {
    expect((await del('myntra', 'nope')).status).toBe(400)
    expect((await del('myntra', ID)).status).toBe(200)
    expect(m.deleteRule).toHaveBeenCalledWith('myntra', ID)
    m.deleteRule.mockResolvedValue(false)
    const res = await del('myntra', ID)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('That rule is already gone.')
  })
})
