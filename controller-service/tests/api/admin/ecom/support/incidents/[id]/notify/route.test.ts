import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/i18n/api-text', () => ({ controllerApi: async (k: string) => k }))
const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const audit = vi.hoisted(() => ({ auditSupport: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/audit', () => audit)
const store = vi.hoisted(() => ({ getIncident: vi.fn<(...a: any[]) => any>(), incidentDetail: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/incidents/store', () => store)
const notify = vi.hoisted(() => ({
  planNotice: vi.fn<(...a: any[]) => any>(),
  sendNotice: vi.fn<(...a: any[]) => any>(),
  publicTarget: ({ person: _p, reportIds: _r, ...t }: any) => t,
}))
vi.mock('@controller/lib/owner-support/incidents/notify', () => notify)

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/support/incidents/[id]/notify/route'
import { detail, IID, incident, NOW } from '../../../../../../../components/support/incidents/incident-fixtures'

const admin = { controllerUserId: 'c-1', name: 'Test Member', email: 'member@example.test', role: 'support' }
const url = 'http://localhost/api/admin/ecom/support/incidents/x/notify'
const ctx = (id = IID) => ({ params: Promise.resolve({ id }) })
const post = (body: unknown, id = IID) => POST(new NextRequest(url, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), ctx(id))
const target = { conversationId: 'c1', name: 'Test Owner', channel: 'whatsapp', via: 'template', refusal: null, reports: 2, told: false }

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue(admin)
  store.getIncident.mockResolvedValue(incident({ status: 'fixed' }))
  store.incidentDetail.mockResolvedValue(detail())
  notify.planNotice.mockResolvedValue([{ ...target, person: { key: 'owner:o1' }, reportIds: ['r1', 'r2'] }])
  notify.sendNotice.mockResolvedValue({ sent: 1, failed: 0, refused: 0 })
})

describe('GET /support/incidents/[id]/notify', () => {
  it('shows who would be told and how, without the inner details', async () => {
    const res = await GET(new NextRequest(url), ctx())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ targets: [target] })
    expect(gate.supportGate.mock.calls[0][1]).toBe('read')
  })

  it('404s for an unknown incident', async () => {
    store.getIncident.mockResolvedValue(null)
    expect((await GET(new NextRequest(url), ctx())).status).toBe(404)
    expect((await GET(new NextRequest(url), ctx('nope'))).status).toBe(404)
  })
})

describe('POST /support/incidents/[id]/notify', () => {
  it('passes the gate refusal through (reply)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await post({ body: 'Fixed' })).status).toBe(403)
    expect(gate.supportGate.mock.calls[0][1]).toBe('reply')
  })

  it('sends only once it is fixed', async () => {
    store.getIncident.mockResolvedValue(incident({ status: 'fixing' }))
    const res = await post({ body: 'Fixed' })
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe('incidents.notFixed')
    store.getIncident.mockResolvedValue(incident({ status: 'closed', closedAt: NOW }))
    expect((await post({ body: 'Fixed' })).status).toBe(409)
    expect(notify.sendNotice).not.toHaveBeenCalled()
  })

  it('a closed incident that was fixed can still tell its reporters', async () => {
    store.getIncident.mockResolvedValue(incident({ status: 'closed', fixedAt: NOW, closedAt: NOW }))
    expect((await post({ body: 'Fixed' })).status).toBe(200)
    expect(notify.sendNotice).toHaveBeenCalledWith(IID, 'Fixed', { id: 'c-1', name: 'Test Member' }, false)
  })

  it.each([[{}], [{ body: '  ' }], [{ body: 'x'.repeat(1001) }], [{ body: 'ok', again: 'yes' }], ['not json']])('400s for a bad notice %#', async body => {
    expect((await post(body)).status).toBe(400)
    expect(notify.sendNotice).not.toHaveBeenCalled()
  })

  it('tells the reporters and logs the outcome', async () => {
    const res = await post({ body: ' It works again ', again: true })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ sent: 1, failed: 0, refused: 0, detail: JSON.parse(JSON.stringify(detail())) })
    expect(notify.sendNotice).toHaveBeenCalledWith(IID, 'It works again', { id: 'c-1', name: 'Test Member' }, true)
    expect(audit.auditSupport.mock.calls[0][1]).toMatchObject({ action: 'send', entityId: IID, metadata: { sent: 1, failed: 0, refused: 0, again: true } })
  })
})
