import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn(), archive: vi.fn(), publish: vi.fn(), status: vi.fn(), rotate: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@/lib/tenant-registry/shared', () => ({ ROOT_DOMAIN: 'jeffistores.in' }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({
  getWorkflow: m.get, updateDraft: m.update, archiveWorkflow: m.archive, publishWorkflow: m.publish, setWorkflowStatus: m.status, rotateWebhookToken: m.rotate,
}))

import { GET, PATCH, DELETE } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/[id]/route'
import { POST as PUBLISH } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/[id]/publish/route'
import { POST as STATUS } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/[id]/status/route'
import { POST as WEBHOOK } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/[id]/webhook/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const req = (method: string, body?: unknown) => new NextRequest('http://localhost/x', { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const actor = { id: 'a1', label: 'admin:a1' }
const graph = { nodes: [{ id: 't', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } }], edges: [] }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.get.mockResolvedValue({ workflow: { id: ID }, versions: [], validation: { ok: true, errors: [], warnings: [] } })
  m.update.mockResolvedValue({ workflow: { id: ID } })
  m.publish.mockResolvedValue({ version: { version: 1 } })
  m.status.mockResolvedValue({ id: ID, status: 'active' })
  m.rotate.mockResolvedValue({ token: 'secret' })
})

describe('GET/PATCH/DELETE /workflows/[id]', () => {
  it('gates reads on :read and mutations on :write', async () => {
    await GET(req('GET'), ctx())
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
    await PATCH(req('PATCH', { name: 'x' }), ctx())
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
    await DELETE(req('DELETE'), ctx())
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(req('GET'), ctx())).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await PATCH(req('PATCH', { name: 'x' }), ctx())).status).toBe(403)
  })

  it('400 on a malformed id, 404 when missing', async () => {
    expect((await GET(req('GET'), ctx('nope'))).status).toBe(400)
    m.get.mockResolvedValueOnce(null)
    expect((await GET(req('GET'), ctx())).status).toBe(404)
  })

  it('PATCH validates the body and the graph shape', async () => {
    expect((await PATCH(req('PATCH'), ctx())).status).toBe(400)
    expect((await PATCH(req('PATCH', {}), ctx())).status).toBe(400)
    expect((await PATCH(req('PATCH', { graph: { nodes: [{ id: 'a' }], edges: [] } }), ctx())).status).toBe(400)
    expect((await PATCH(req('PATCH', { audience: 'x' }), ctx())).status).toBe(400)
    expect(m.update).not.toHaveBeenCalled()
    const r = await PATCH(req('PATCH', { name: 'New', graph }), ctx())
    expect(r.status).toBe(200)
    expect(m.update).toHaveBeenCalledWith(ID, { name: 'New', graph }, actor, { rev: undefined, force: undefined })
  })

  it('PATCH keeps sub-node edge kinds, onError and sticky notes', async () => {
    const full = {
      nodes: [
        { id: 'c', type: 'call.place', config: {}, position: { x: 0, y: 0 }, settings: { onError: 'continue' } },
        { id: 'a', type: 'agent.voice', config: {}, position: { x: 0, y: 0 } },
      ],
      edges: [{ id: 'a.agent>c', from: 'a', fromPort: 'agent', to: 'c', kind: 'agent' }],
      notes: [{ id: 'n1', text: 'hi', position: { x: 0, y: 0 } }],
    }
    expect((await PATCH(req('PATCH', { graph: full }), ctx())).status).toBe(200)
    expect(m.update).toHaveBeenLastCalledWith(ID, { graph: full }, actor, { rev: undefined, force: undefined })
  })

  it('PATCH passes settings through and refuses a bad one', async () => {
    expect((await PATCH(req('PATCH', { settings: { retentionDays: 0 } }), ctx())).status).toBe(400)
    expect((await PATCH(req('PATCH', { settings: { variables: { 'bad name': 'x' } } }), ctx())).status).toBe(400)
    expect(m.update).not.toHaveBeenCalled()
    expect((await PATCH(req('PATCH', { settings: { retentionDays: 7, alertOnFailure: null } }), ctx())).status).toBe(200)
    expect(m.update).toHaveBeenCalledWith(ID, { settings: { retentionDays: 7, alertOnFailure: null } }, actor, { rev: undefined, force: undefined })
    expect((await PATCH(req('PATCH', { settings: { testNumbers: ['+919876543210'] } }), ctx())).status).toBe(200)
    expect(m.update).toHaveBeenLastCalledWith(ID, { settings: { testNumbers: ['+919876543210'] } }, actor, { rev: undefined, force: undefined })
    expect((await PATCH(req('PATCH', { settings: { testNumbers: Array(21).fill('+919876543210') } }), ctx())).status).toBe(400)
  })

  it('PATCH passes the edited revision and the force flag, which alone are not an update', async () => {
    expect((await PATCH(req('PATCH', { rev: 3 }), ctx())).status).toBe(400)
    expect((await PATCH(req('PATCH', { graph, rev: -1 }), ctx())).status).toBe(400)
    expect((await PATCH(req('PATCH', { graph, rev: 3 }), ctx())).status).toBe(200)
    expect(m.update).toHaveBeenLastCalledWith(ID, { graph }, actor, { rev: 3, force: undefined })
    await PATCH(req('PATCH', { graph, rev: 3, force: true }), ctx())
    expect(m.update).toHaveBeenLastCalledWith(ID, { graph }, actor, { rev: 3, force: true })
  })

  it('PATCH answers a stale revision with 409 and who saved when', async () => {
    const conflict = { rev: 8, saved_by: 'admin:b', saved_at: '2026-12-04T10:00:00.000Z' }
    m.update.mockRejectedValueOnce(Object.assign(new Error('Someone else saved this draft while you were editing'), { status: 409, conflict }))
    const r = await PATCH(req('PATCH', { graph, rev: 7 }), ctx())
    expect(r.status).toBe(409)
    expect(await r.json()).toEqual({ error: 'Someone else saved this draft while you were editing', conflict })
  })

  it('DELETE archives', async () => {
    expect((await DELETE(req('DELETE'), ctx())).status).toBe(200)
    expect(m.archive).toHaveBeenCalledWith(ID, actor)
  })
})

describe('publish, status and webhook', () => {
  it('publishes, and returns the engine refusal with its status and issues', async () => {
    expect((await PUBLISH(req('POST'), ctx())).status).toBe(201)
    m.publish.mockRejectedValueOnce(Object.assign(new Error('The graph is invalid'), { status: 400, issues: [{ nodeId: 'a', message: 'x' }] }))
    const r = await PUBLISH(req('POST'), ctx())
    expect(r.status).toBe(400)
    expect(await r.json()).toEqual({ error: 'The graph is invalid', issues: [{ nodeId: 'a', message: 'x' }] })
  })

  it('passes the version note and answers an unchanged draft with 200', async () => {
    await PUBLISH(req('POST', { note: ' fix wording ' }), ctx())
    expect(m.publish).toHaveBeenLastCalledWith(ID, actor, { note: 'fix wording' })
    expect((await PUBLISH(req('POST', { note: 'x'.repeat(201) }), ctx())).status).toBe(400)
    m.publish.mockResolvedValueOnce({ version: { version: 2 }, unchanged: true })
    const r = await PUBLISH(req('POST'), ctx())
    expect(r.status).toBe(200)
    expect((await r.json()).unchanged).toBe(true)
  })

  it('sets active or paused only', async () => {
    expect((await STATUS(req('POST', { status: 'draft' }), ctx())).status).toBe(400)
    expect((await STATUS(req('POST'), ctx())).status).toBe(400)
    expect((await STATUS(req('POST', { status: 'active' }), ctx())).status).toBe(200)
    expect(m.status).toHaveBeenCalledWith(ID, 'active', actor)
    m.status.mockRejectedValueOnce(Object.assign(new Error('Agent X is not active'), { status: 409 }))
    expect((await STATUS(req('POST', { status: 'active' }), ctx())).status).toBe(409)
  })

  it('rotates the webhook secret and returns { token, url } once', async () => {
    const r = await WEBHOOK(req('POST'), ctx())
    expect(r.status).toBe(200)
    const body = await r.json()
    expect(body.token).toBe('secret')
    expect(body.url).toBe(`https://jeffistores.in/api/webhooks/outreach-workflows/${ID}`)
    expect(m.rotate).toHaveBeenCalledWith(ID, actor)
  })
})
