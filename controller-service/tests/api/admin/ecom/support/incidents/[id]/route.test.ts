import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/i18n/api-text', () => ({ controllerApi: async (k: string) => k }))
const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const audit = vi.hoisted(() => ({ auditSupport: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/audit', () => audit)
const store = vi.hoisted(() => ({ incidentDetail: vi.fn<(...a: any[]) => any>(), memberExists: vi.fn<(...a: any[]) => any>(), updateIncident: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/incidents/store', () => store)

import { GET, PATCH } from '@controller/app/api/(admin)/admin/ecom/support/incidents/[id]/route'
import { detail, IID, incident } from '../../../../../../components/support/incidents/incident-fixtures'

const U1 = '44444444-4444-4444-8444-444444444444'
const admin = { controllerUserId: 'c-1', name: 'Test Member', email: 'member@example.test', role: 'support' }
const url = 'http://localhost/api/admin/ecom/support/incidents/x'
const ctx = (id = IID) => ({ params: Promise.resolve({ id }) })
const patch = (body: unknown, id = IID) => PATCH(new NextRequest(url, { method: 'PATCH', body: typeof body === 'string' ? body : JSON.stringify(body) }), ctx(id))

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue(admin)
  store.incidentDetail.mockResolvedValue(detail())
  store.memberExists.mockResolvedValue(true)
  store.updateIncident.mockResolvedValue({ incident: incident({ status: 'fixed' }), diff: { status: { from: 'investigating', to: 'fixed' } } })
})

describe('GET /support/incidents/[id]', () => {
  it('shows one incident to readers', async () => {
    const res = await GET(new NextRequest(url), ctx())
    expect(res.status).toBe(200)
    expect(gate.supportGate.mock.calls[0][1]).toBe('read')
    expect(store.incidentDetail).toHaveBeenCalledWith(IID)
  })

  it('404s for a bad id or an unknown incident', async () => {
    expect((await GET(new NextRequest(url), ctx('nope'))).status).toBe(404)
    expect(store.incidentDetail).not.toHaveBeenCalled()
    store.incidentDetail.mockResolvedValue(null)
    expect((await GET(new NextRequest(url), ctx())).status).toBe(404)
  })
})

describe('PATCH /support/incidents/[id]', () => {
  it('passes the gate refusal through (manage)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await patch({ status: 'fixed' })).status).toBe(403)
    expect(gate.supportGate.mock.calls[0][1]).toBe('manage')
  })

  it.each([[{}], [{ status: 'done' }], [{ title: '' }], [{ ownerId: 'nope' }], ['not json']])('400s for a bad change %#', async body => {
    expect((await patch(body)).status).toBe(400)
    expect(store.updateIncident).not.toHaveBeenCalled()
  })

  it('changes it and writes the change to the audit log', async () => {
    const res = await patch({ status: 'fixed', detail: '' })
    expect(res.status).toBe(200)
    expect(store.updateIncident).toHaveBeenCalledWith(IID, { status: 'fixed', detail: null }, { id: 'c-1', name: 'Test Member' })
    expect(audit.auditSupport.mock.calls[0][1]).toMatchObject({ action: 'update', entityId: IID, summary: 'Incident #7: status', diff: { status: { from: 'investigating', to: 'fixed' } } })
  })

  it('logs nothing when nothing moved', async () => {
    store.updateIncident.mockResolvedValue({ incident: incident(), diff: {} })
    expect((await patch({ title: 'Checkout fails' })).status).toBe(200)
    expect(audit.auditSupport).not.toHaveBeenCalled()
  })

  it('refuses an unknown owner and an unknown incident', async () => {
    store.memberExists.mockResolvedValue(false)
    expect((await patch({ ownerId: U1 })).status).toBe(400)
    store.memberExists.mockResolvedValue(true)
    store.updateIncident.mockResolvedValue(null)
    expect((await patch({ ownerId: U1 })).status).toBe(404)
    expect((await patch({ ownerId: null }, 'nope')).status).toBe(404)
  })
})
