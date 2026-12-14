import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

// The real route, row parsing and change log; auth, the DB and the screen loader are faked.
const m = vi.hoisted(() => ({
  requireAdminScope: vi.fn(),
  planGate: vi.fn(),
  fieldMapScreen: vi.fn(),
  saveMapRow: vi.fn(),
  deleteMapRow: vi.fn(),
  sql: [] as { sql: string; params: unknown[] }[],
}))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: m.planGate }))
vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(async (sql: string, params: unknown[] = []) => (m.sql.push({ sql, params }), { rows: [] })),
  queryOne: vi.fn(async (sql: string, params: unknown[] = []) => (m.sql.push({ sql, params }), { id: 'log1' })),
  queryMany: vi.fn(async () => []),
}))
vi.mock('@/lib/channel-standard/field-maps/screen', () => ({ fieldMapScreen: m.fieldMapScreen }))
vi.mock('@/lib/channel-standard/field-maps/store', async orig => ({
  ...(await orig<typeof import('@/lib/channel-standard/field-maps/store')>()),
  saveMapRow: m.saveMapRow,
  deleteMapRow: m.deleteMapRow,
}))

import { GET, PUT, DELETE } from '@admin/app/api/(admin)/admin/channels/[channel]/field-maps/route'

const ID = '11111111-1111-4111-8111-111111111111'
const WRITER = { adminId: 'a1', email: 'owner@crm.test', role: 'staff', scopes: ['amazon:read', 'amazon:write', 'flipkart:read', 'flipkart:write', 'merchant_sync:read'] }
const READER = { ...WRITER, scopes: ['amazon:read', 'flipkart:read', 'merchant_sync:read'] }
const URL_BASE = 'https://acme.jeffistores.in/api/admin/channels'
const ctx = (channel: string) => ({ params: Promise.resolve({ channel }) })
const get = (channel: string, qs = '') => GET(new NextRequest(`${URL_BASE}/${channel}/field-maps${qs}`), ctx(channel))
const put = (channel: string, body: unknown) =>
  PUT(new NextRequest(`${URL_BASE}/${channel}/field-maps`, { method: 'PUT', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), ctx(channel))
const del = (channel: string, qs: string) => DELETE(new NextRequest(`${URL_BASE}/${channel}/field-maps${qs}`, { method: 'DELETE' }), ctx(channel))
const logged = () => m.sql.find(s => s.sql.includes('INSERT INTO channel_change_log'))

beforeEach(() => {
  vi.clearAllMocks()
  m.sql = []
  m.requireAdminScope.mockResolvedValue(WRITER)
  m.planGate.mockResolvedValue({ allowed: true, plan: 'pro', upgradeRequired: null })
  m.fieldMapScreen.mockResolvedValue({ channel: 'amazon', fields: [] })
  m.saveMapRow.mockResolvedValue({ id: 'r1', field: 'color' })
  m.deleteMapRow.mockResolvedValue(true)
})

describe('channels field-maps route', () => {
  it('answers 404 for a channel without the standard', async () => {
    expect((await get('gmc')).status).toBe(404)
    expect((await put('gmc', {})).status).toBe(404)
    expect((await del('gmc', '')).status).toBe(404)
    expect(m.requireAdminScope).not.toHaveBeenCalled()
  })

  it("GET needs the channel's read scope and passes the category and product", async () => {
    m.requireAdminScope.mockResolvedValueOnce(NextResponse.json({ error: 'nope' }, { status: 403 }))
    expect((await get('amazon')).status).toBe(403)
    expect(m.requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'amazon:read')
    expect(await (await get('amazon', `?channelCategory=HARDWARE_HANDLE&productId=${ID}`)).json()).toEqual({ channel: 'amazon', fields: [] })
    expect(m.fieldMapScreen).toHaveBeenCalledWith('amazon', { channelCategory: 'HARDWARE_HANDLE', productId: ID })
    expect((await get('amazon', '?productId=nope')).status).toBe(400)
  })

  it('PUT and DELETE need the write scope', async () => {
    m.requireAdminScope.mockResolvedValue(READER)
    expect((await put('flipkart', { channelCategory: 'Drills', field: 'Brand', sources: ['brand'] })).status).toBe(403)
    expect((await del('flipkart', '?channelCategory=Drills&field=Brand')).status).toBe(403)
    expect(m.saveMapRow).not.toHaveBeenCalled()
    expect(m.deleteMapRow).not.toHaveBeenCalled()
  })

  it('PUT rejects a row with no category, field, source or with an unknown source', async () => {
    for (const body of [
      {},
      { channelCategory: 'HARDWARE_HANDLE' },
      { channelCategory: 'HARDWARE_HANDLE', field: 'color' },
      { channelCategory: 'HARDWARE_HANDLE', field: 'color', sources: ['not a field'] },
      { channelCategory: 'HARDWARE_HANDLE', field: 'color', sources: ['brand'], categoryId: 'x' },
    ]) {
      expect((await put('amazon', body)).status).toBe(400)
    }
    expect(m.saveMapRow).not.toHaveBeenCalled()
  })

  it('PUT saves the row and logs the change', async () => {
    const body = { channelCategory: 'HARDWARE_HANDLE', field: 'color', sources: ['axis:colour', 'spec:Finish'], fixed: 'Silver', translations: { SS: 'Silver' } }
    const res = await put('amazon', body)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, row: { id: 'r1', field: 'color' } })
    expect(m.saveMapRow).toHaveBeenCalledWith('amazon', { ...body, categoryId: null }, 'owner@crm.test')
    expect(logged()?.params).toEqual(expect.arrayContaining(['amazon', 'field_map', 'applied']))
  })

  it('DELETE removes a row, and says so when it is already gone', async () => {
    expect((await del('flipkart', '?field=Brand')).status).toBe(400)
    expect((await del('flipkart', '?channelCategory=Drills&field=Brand&categoryId=x')).status).toBe(400)
    expect((await del('flipkart', `?channelCategory=Drills&field=Brand&categoryId=${ID}`)).status).toBe(200)
    expect(m.deleteMapRow).toHaveBeenCalledWith('flipkart', { channelCategory: 'Drills', categoryId: ID, field: 'Brand' })
    m.deleteMapRow.mockResolvedValue(false)
    const res = await del('flipkart', '?channelCategory=Drills&field=Brand')
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('That mapping is already gone.')
  })
})
