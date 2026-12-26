import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({
  requireAdminScope: vi.fn(),
  planGate: vi.fn(),
  save: vi.fn(),
  status: vi.fn(),
  test: vi.fn(),
  address: vi.fn(),
  disconnect: vi.fn(),
  audit: vi.fn(),
}))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: m.planGate }))
vi.mock('@/lib/enquiries/connection', () => ({ saveSource: m.save, sourceStatus: m.status, testSource: m.test, newAddress: m.address, disconnectSource: m.disconnect }))
vi.mock('@/lib/shared/admin-audit', () => ({ logAdminAudit: m.audit }))
vi.mock('@/lib/i18n/api-text', () => ({ adminApi: async (key: string) => key }))

import { DELETE, POST, PUT } from '@admin/app/api/(admin)/admin/enquiries/sources/[source]/route'

const ctx = (source: string) => ({ params: Promise.resolve({ source }) })
const req = (method: string, body?: unknown) => new NextRequest('https://admin.jeffistores.in/api/admin/enquiries/sources/x', { method, body: body === undefined ? undefined : JSON.stringify(body) })
const put = (source: string, fields: Record<string, string>) => PUT(req('PUT', { fields }), ctx(source))
const post = (source: string, body: unknown) => POST(req('POST', body), ctx(source))

beforeEach(() => {
  vi.clearAllMocks()
  m.requireAdminScope.mockResolvedValue({ adminId: 'a1', role: 'admin', scopes: [] })
  m.planGate.mockResolvedValue({ allowed: true })
  m.status.mockImplementation(async (id: string) => ({ id, connected: true }))
})

describe('/api/admin/enquiries/sources/[source]', () => {
  it('needs the writing scope and the plan for every change', async () => {
    m.requireAdminScope.mockResolvedValue(NextResponse.json({}, { status: 403 }))
    for (const res of [await put('indiamart', {}), await post('indiamart', { action: 'test' }), await DELETE(req('DELETE'), ctx('indiamart'))]) expect(res.status).toBe(403)
    for (const call of m.requireAdminScope.mock.calls) expect(call[1]).toBe('enquiries:write')
    m.requireAdminScope.mockResolvedValue({ adminId: 'a1', role: 'admin', scopes: [] })
    m.planGate.mockResolvedValue({ allowed: false, upgradeRequired: 'growth' })
    expect(await (await put('indiamart', {})).json()).toMatchObject({ upgradeRequired: 'growth' })
    expect(m.save).not.toHaveBeenCalled()
    expect(m.disconnect).not.toHaveBeenCalled()
  })

  it('knows only the three sources', async () => {
    expect((await put('exportersindia', {})).status).toBe(404)
    expect((await post('exportersindia', { action: 'test' })).status).toBe(404)
    expect((await DELETE(req('DELETE'), ctx('exportersindia'))).status).toBe(404)
  })

  it('saves, answers how the first reading went, and writes no key into the audit log', async () => {
    const test = { state: 'failed', read: 0, added: 0, problem: 'key', said: null, nextAt: null }
    m.save.mockResolvedValue({ ok: true, created: true, test })
    const res = await put('indiamart', { crm_key: 'not-a-real-key' })
    expect(await res.json()).toEqual({ status: { id: 'indiamart', connected: true }, test })
    expect(m.save).toHaveBeenCalledWith('indiamart', { crm_key: 'not-a-real-key' })
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'create', entityType: 'enquiry_source', entityId: 'indiamart' }))
    expect(JSON.stringify(m.audit.mock.calls.map(c => ({ ...c[0], request: undefined })))).not.toContain('not-a-real-key')
  })

  it('names the values that are missing', async () => {
    m.save.mockResolvedValue({ ok: false, missing: ['key'] })
    const res = await put('tradeindia', { userid: '1' })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'enquiryKeysMissing', missing: ['key'] })
    expect(m.audit).not.toHaveBeenCalled()
  })

  it('tries the connection, or says there is nothing to try with', async () => {
    m.test.mockResolvedValueOnce({ state: 'waiting' }).mockResolvedValueOnce(null)
    expect(await (await post('indiamart', { action: 'test' })).json()).toMatchObject({ test: { state: 'waiting' } })
    expect((await post('justdial', { action: 'test' })).status).toBe(409)
    expect((await post('justdial', { action: 'other' })).status).toBe(400)
  })

  it('makes a new address and keeps the old one unless told otherwise', async () => {
    m.address.mockResolvedValue(true)
    await post('justdial', { action: 'new-address' })
    expect(m.address).toHaveBeenLastCalledWith('justdial', true)
    await post('justdial', { action: 'new-address', keepOld: false })
    expect(m.address).toHaveBeenLastCalledWith('justdial', false)
    m.address.mockResolvedValue(false)
    expect((await post('justdial', { action: 'new-address' })).status).toBe(409)
  })

  it('disconnects', async () => {
    expect((await DELETE(req('DELETE'), ctx('justdial'))).status).toBe(200)
    expect(m.disconnect).toHaveBeenCalledWith('justdial')
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'delete', entityId: 'justdial' }))
  })
})
