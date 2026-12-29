import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/i18n/api-text', () => ({ controllerApi: async (k: string) => k }))
const owner = vi.hoisted(() => ({ ownerApi: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/ecom/owner-api', () => owner)
const inbound = vi.hoisted(() => ({ handleOwnerChat: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/inbound', () => inbound)
const mine = vi.hoisted(() => ({ ownerIncidents: vi.fn<(...a: any[]) => any>(), ownerReported: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/incidents/owner-store', () => mine)
const store = vi.hoisted(() => ({ addEvent: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/incidents/store', () => store)

import { GET, POST } from '@controller/app/api/(ecom)/ecom/support/incidents/route'
import { IID, ownerIncident } from '../../../../components/support/incidents/incident-fixtures'

const SESSION = { owner: { id: 'o1', email: 'owner@example.test', name: '' }, tenant: { id: 't1' }, tenants: [] }
const url = 'http://localhost/api/ecom/support/incidents'
const post = (body: unknown) => POST(new NextRequest(url, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }))

beforeEach(() => {
  vi.clearAllMocks()
  owner.ownerApi.mockResolvedValue(SESSION)
  mine.ownerIncidents.mockResolvedValue([ownerIncident()])
  mine.ownerReported.mockResolvedValue({ number: 7, status: 'investigating' })
})

describe('GET /api/ecom/support/incidents', () => {
  it('needs a signed-in owner', async () => {
    owner.ownerApi.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(new NextRequest(url))).status).toBe(401)
    expect(mine.ownerIncidents).not.toHaveBeenCalled()
  })

  it('lists only their own reports', async () => {
    expect(await (await GET(new NextRequest(url))).json()).toEqual({ incidents: [ownerIncident()] })
    expect(mine.ownerIncidents).toHaveBeenCalledWith('o1')
  })
})

describe('POST /api/ecom/support/incidents', () => {
  it.each([[{}], [{ incidentId: 'nope', text: 'x' }], [{ incidentId: IID, text: '  ' }], [{ incidentId: IID, text: 'x'.repeat(2001) }], ['not json']])('400s for a bad body %#', async body => {
    expect((await post(body)).status).toBe(400)
    expect(store.addEvent).not.toHaveBeenCalled()
  })

  it('adds only to their own report, and not once it is closed', async () => {
    mine.ownerReported.mockResolvedValue(null)
    expect((await post({ incidentId: IID, text: 'Still broken' })).status).toBe(404)
    expect(mine.ownerReported).toHaveBeenCalledWith('o1', IID)
    mine.ownerReported.mockResolvedValue({ number: 7, status: 'closed' })
    const res = await post({ incidentId: IID, text: 'Still broken' })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'incidents.closed', code: 'closed' })
    expect(store.addEvent).not.toHaveBeenCalled()
    expect(inbound.handleOwnerChat).not.toHaveBeenCalled()
  })

  it('puts it on the timeline and in their Help chat', async () => {
    const res = await post({ incidentId: IID, text: ' Still broken on mobile ' })
    expect(res.status).toBe(201)
    expect(store.addEvent).toHaveBeenCalledWith(IID, { kind: 'owner_note', body: 'Still broken on mobile', actor: { id: null, name: 'owner@example.test' }, ownerId: 'o1' })
    expect(inbound.handleOwnerChat).toHaveBeenCalledWith({ id: 'o1', email: 'owner@example.test', name: '' }, 't1', '#7: Still broken on mobile')
  })

  it('writes to the Help chat of the store the report was for, not the one open', async () => {
    mine.ownerReported.mockResolvedValue({ number: 7, status: 'investigating', tenantId: 't2' })
    expect((await post({ incidentId: IID, text: 'Still broken' })).status).toBe(201)
    expect(inbound.handleOwnerChat).toHaveBeenCalledWith({ id: 'o1', email: 'owner@example.test', name: '' }, 't2', '#7: Still broken')
  })
})
