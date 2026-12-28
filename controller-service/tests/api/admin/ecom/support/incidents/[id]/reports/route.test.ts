import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/i18n/api-text', () => ({ controllerApi: async (k: string) => k }))
const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const audit = vi.hoisted(() => ({ auditSupport: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/audit', () => audit)
const inbox = vi.hoisted(() => ({ getPerson: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/inbox', () => inbox)
const store = vi.hoisted(() => ({
  addEvent: vi.fn<(...a: any[]) => any>(),
  addReport: vi.fn<(...a: any[]) => any>(),
  getIncident: vi.fn<(...a: any[]) => any>(),
  incidentDetail: vi.fn<(...a: any[]) => any>(),
  removeReport: vi.fn<(...a: any[]) => any>(),
}))
vi.mock('@controller/lib/owner-support/incidents/store', () => store)
const suggest = vi.hoisted(() => ({ reportFor: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/incidents/suggest', () => suggest)

import { DELETE, POST } from '@controller/app/api/(admin)/admin/ecom/support/incidents/[id]/reports/route'
import { detail, IID, incident, media, report } from '../../../../../../../components/support/incidents/incident-fixtures'

const C1 = '22222222-2222-4222-8222-222222222222'
const R1 = '66666666-6666-4666-8666-666666666666'
const admin = { controllerUserId: 'c-1', name: 'Test Member', email: 'member@example.test', role: 'support' }
const url = 'http://localhost/api/admin/ecom/support/incidents/x/reports'
const ctx = (id = IID) => ({ params: Promise.resolve({ id }) })
const post = (body: unknown, id = IID) => POST(new NextRequest(url, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), ctx(id))
const del = (qs: string, id = IID) => DELETE(new NextRequest(`${url}${qs}`, { method: 'DELETE' }), ctx(id))
const PERSON = { key: 'owner:o1', id: C1 }

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue(admin)
  store.getIncident.mockResolvedValue(incident())
  store.incidentDetail.mockResolvedValue(detail())
  store.addReport.mockResolvedValue(report({ id: R1, media: [media(), media({ messageId: 'tm2' })] }))
  store.removeReport.mockResolvedValue(report({ id: R1 }))
  inbox.getPerson.mockResolvedValue(PERSON)
  suggest.reportFor.mockResolvedValue({ source: 'owner', conversationId: C1 })
})

describe('POST /support/incidents/[id]/reports', () => {
  it('passes the gate refusal through (manage)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await post({ conversationId: C1 })).status).toBe(403)
    expect(gate.supportGate.mock.calls[0][1]).toBe('manage')
  })

  it('404s for an unknown incident or conversation, 400s for a bad body', async () => {
    store.getIncident.mockResolvedValue(null)
    expect((await post({ conversationId: C1 })).status).toBe(404)
    store.getIncident.mockResolvedValue(incident())
    expect((await post({ conversationId: 'nope' })).status).toBe(400)
    expect((await post({ conversationId: C1, media: 'no' })).status).toBe(400)
    inbox.getPerson.mockResolvedValue(null)
    const res = await post({ conversationId: C1 })
    expect(res.status).toBe(404)
    expect((await res.json()).error).toBe('conversationNotFound')
    expect(store.addReport).not.toHaveBeenCalled()
  })

  it('adds the report with the files they sent, and logs how many', async () => {
    const res = await post({ conversationId: C1, excerpt: 'Card payments fail' })
    expect(res.status).toBe(201)
    expect((await res.json()).added).toBe(true)
    expect(suggest.reportFor).toHaveBeenCalledWith(PERSON, 'Card payments fail', true)
    expect(store.addEvent).toHaveBeenCalledWith(IID, { kind: 'report', body: 'Test Owner', to: 'chat', actor: { id: 'c-1', name: 'Test Member' } })
    expect(audit.auditSupport.mock.calls[0][1].metadata).toEqual({ reportId: R1, source: 'owner', conversationId: 'c1', channel: 'chat', media: 2 })
  })

  it('can leave the files out, and says when the conversation was there already', async () => {
    store.addReport.mockResolvedValue(null)
    const res = await post({ conversationId: C1, media: false })
    expect(res.status).toBe(200)
    expect((await res.json()).added).toBe(false)
    expect(suggest.reportFor).toHaveBeenCalledWith(PERSON, undefined, false)
    expect(store.addEvent).not.toHaveBeenCalled()
    expect(audit.auditSupport).not.toHaveBeenCalled()
  })
})

describe('DELETE /support/incidents/[id]/reports', () => {
  it('takes a report off with a timeline entry', async () => {
    expect((await del(`?report=${R1}`)).status).toBe(200)
    expect(store.removeReport).toHaveBeenCalledWith(IID, R1)
    expect(store.addEvent).toHaveBeenCalledWith(IID, { kind: 'unreport', body: 'Test Owner', to: 'chat', actor: { id: 'c-1', name: 'Test Member' } })
    expect(audit.auditSupport.mock.calls[0][1]).toMatchObject({ action: 'update', summary: 'Incident #7: report removed', metadata: { reportId: R1, conversationId: 'c1' } })
  })

  it('404s for a bad or unknown report', async () => {
    expect((await del('?report=nope')).status).toBe(404)
    expect((await del('')).status).toBe(404)
    expect(store.removeReport).not.toHaveBeenCalled()
    store.removeReport.mockResolvedValue(null)
    expect((await del(`?report=${R1}`)).status).toBe(404)
    expect(store.addEvent).not.toHaveBeenCalled()
  })
})
