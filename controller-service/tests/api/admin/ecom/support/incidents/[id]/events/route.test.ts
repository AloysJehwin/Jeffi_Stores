import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/i18n/api-text', () => ({ controllerApi: async (k: string) => k }))
const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const audit = vi.hoisted(() => ({ auditSupport: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/audit', () => audit)
const store = vi.hoisted(() => ({ addEvent: vi.fn<(...a: any[]) => any>(), getIncident: vi.fn<(...a: any[]) => any>(), incidentDetail: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/incidents/store', () => store)

import { POST } from '@controller/app/api/(admin)/admin/ecom/support/incidents/[id]/events/route'
import { detail, IID, incident } from '../../../../../../../components/support/incidents/incident-fixtures'

const admin = { controllerUserId: 'c-1', name: 'Test Member', email: 'member@example.test', role: 'support' }
const post = (body: unknown, id = IID) =>
  POST(new NextRequest('http://localhost/api/admin/ecom/support/incidents/x/events', { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue(admin)
  store.getIncident.mockResolvedValue(incident())
  store.incidentDetail.mockResolvedValue(detail())
  store.addEvent.mockResolvedValue({ id: 'e9' })
})

describe('POST /support/incidents/[id]/events', () => {
  it('passes the gate refusal through (manage)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await post({ body: 'Looking at the logs' })).status).toBe(403)
    expect(gate.supportGate.mock.calls[0][1]).toBe('manage')
  })

  it('404s for an unknown incident and 400s for an empty note', async () => {
    expect((await post({ body: 'x' }, 'nope')).status).toBe(404)
    store.getIncident.mockResolvedValue(null)
    expect((await post({ body: 'x' })).status).toBe(404)
    store.getIncident.mockResolvedValue(incident())
    expect((await post({ body: '   ' })).status).toBe(400)
    expect(store.addEvent).not.toHaveBeenCalled()
  })

  it('adds an internal note and logs it', async () => {
    expect((await post({ body: ' Looking at the logs ' })).status).toBe(201)
    expect(store.addEvent).toHaveBeenCalledWith(IID, { kind: 'note', body: 'Looking at the logs', actor: { id: 'c-1', name: 'Test Member' } })
    expect(audit.auditSupport.mock.calls[0][1]).toMatchObject({ action: 'note', entityId: IID, metadata: { eventId: 'e9' } })
  })
})
