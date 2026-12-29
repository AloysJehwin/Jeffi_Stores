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
  createIncident: vi.fn<(...a: any[]) => any>(),
  incidentDetail: vi.fn<(...a: any[]) => any>(),
  listIncidents: vi.fn<(...a: any[]) => any>(),
  memberExists: vi.fn<(...a: any[]) => any>(),
}))
vi.mock('@controller/lib/owner-support/incidents/store', () => store)
const suggest = vi.hoisted(() => ({ reportFor: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/incidents/suggest', () => suggest)

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/support/incidents/route'
import { detail, incident, report } from '../../../../../components/support/incidents/incident-fixtures'

const C1 = '22222222-2222-4222-8222-222222222222'
const C2 = '33333333-3333-4333-8333-333333333333'
const admin = { controllerUserId: 'c-1', name: 'Test Member', email: 'member@example.test', role: 'support' }
const url = 'http://localhost/api/admin/ecom/support/incidents'
const get = (qs = '') => GET(new NextRequest(`${url}${qs}`))
const post = (body: unknown) => POST(new NextRequest(url, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }))

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue(admin)
  store.listIncidents.mockResolvedValue({ incidents: [], counts: {}, cards: {}, nextCursor: null })
  store.createIncident.mockResolvedValue(incident())
  store.incidentDetail.mockResolvedValue(detail())
  store.memberExists.mockResolvedValue(true)
  store.addReport.mockResolvedValue(report())
  inbox.getPerson.mockImplementation(async (id: string) => (id === C1 ? { key: 'owner:o1', id: C1 } : null))
  suggest.reportFor.mockResolvedValue({ source: 'owner', conversationId: C1 })
})

describe('GET /support/incidents', () => {
  it('passes the gate refusal through (read)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    expect(gate.supportGate.mock.calls[0][1]).toBe('read')
    expect(store.listIncidents).not.toHaveBeenCalled()
  })

  it('reads the filters, ignoring unknown values', async () => {
    expect((await get(`?status=bogus&severity=critical&area=nope&q=${'a'.repeat(250)}&cursor=abc`)).status).toBe(200)
    expect(store.listIncidents).toHaveBeenCalledWith({ status: 'open', severity: 'critical', area: null, q: 'a'.repeat(200), cursor: 'abc' })
    await get('?status=all&area=checkout')
    expect(store.listIncidents).toHaveBeenLastCalledWith({ status: 'all', severity: null, area: 'checkout', q: null, cursor: null })
  })
})

describe('POST /support/incidents', () => {
  it('passes the gate refusal through (manage)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await post({ title: 'Checkout fails' })).status).toBe(403)
    expect(gate.supportGate.mock.calls[0][1]).toBe('manage')
  })

  it.each([[{}], [{ title: '   ' }], [{ title: 'x', severity: 'bad' }], [{ title: 'x', reports: [{ conversationId: 'nope' }] }], ['not json']])('400s for a bad body %#', async body => {
    expect((await post(body)).status).toBe(400)
    expect(store.createIncident).not.toHaveBeenCalled()
  })

  it('400s for an owner who is not a member', async () => {
    store.memberExists.mockResolvedValue(false)
    const res = await post({ title: 'Checkout fails', ownerId: C2 })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('memberNotFound')
  })

  it('opens it with the conversations that reported it', async () => {
    const res = await post({ title: ' Checkout fails ', severity: 'major', area: 'checkout', reports: [{ conversationId: C1, excerpt: 'Card payments fail', media: false }, { conversationId: C2 }] })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual(JSON.parse(JSON.stringify(detail())))
    expect(store.createIncident).toHaveBeenCalledWith({ title: 'Checkout fails', area: 'checkout', detail: null, severity: 'major', ownerId: null }, { id: 'c-1', name: 'Test Member' })
    expect(suggest.reportFor).toHaveBeenCalledTimes(1)
    expect(suggest.reportFor.mock.calls[0].slice(1)).toEqual(['Card payments fail', false])
    expect(store.addEvent).toHaveBeenCalledWith(incident().id, { kind: 'report', body: 'Test Owner', to: 'chat', actor: { id: 'c-1', name: 'Test Member' } })
    expect(audit.auditSupport.mock.calls[0][1]).toMatchObject({ action: 'create', entityType: 'support_incident', metadata: { severity: 'major', area: 'checkout', reports: 1 } })
  })

  it('counts only the reports that were added', async () => {
    store.addReport.mockResolvedValue(null)
    expect((await post({ title: 'Checkout fails', reports: [{ conversationId: C1 }] })).status).toBe(201)
    expect(suggest.reportFor.mock.calls[0].slice(1)).toEqual([undefined, true])
    expect(store.addEvent).not.toHaveBeenCalled()
    expect(audit.auditSupport.mock.calls[0][1].metadata.reports).toBe(0)
  })
})
