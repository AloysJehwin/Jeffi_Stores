import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ importWorkflow: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/portable', () => ({ importWorkflow: m.importWorkflow }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/import/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const post = (body?: unknown) => POST(new NextRequest('http://localhost/x', { method: 'POST', ...(body === undefined ? {} : { body: JSON.stringify(body) }) }))
const file = (over: Record<string, unknown> = {}) => ({
  format: 'jeffi-workflow',
  v: 1,
  workflow: { name: 'Showcase offer', description: null, audience: 'lead', settings: {}, graph: { nodes: [{ id: 't', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } }], edges: [] } },
  ...over,
})
const actor = { id: 'a1', label: 'admin:a1' }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.importWorkflow.mockResolvedValue({ workflow: { id: 'w3' }, validation: { ok: true, errors: [], warnings: [] }, unresolved: [] })
})

describe('POST /workflows/import', () => {
  it('gates on the write scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await post(file())).status).toBe(401)
    await post(file())
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
  })

  it('refuses a body that is not a Jeffi workflow file', async () => {
    expect((await post()).status).toBe(400)
    expect((await post({ hello: 'world' })).status).toBe(400)
    expect((await post(file({ format: 'n8n' }))).status).toBe(400)
    expect((await post(file({ v: 2 }))).status).toBe(400)
    expect((await post(file({ workflow: { name: '', graph: { nodes: [], edges: [] } } }))).status).toBe(400)
    expect((await post(file({ workflow: { name: 'x', graph: { nodes: [{ id: 'a' }], edges: [] } } }))).status).toBe(400)
    expect(m.importWorkflow).not.toHaveBeenCalled()
  })

  it('creates the draft and returns what did not resolve', async () => {
    m.importWorkflow.mockResolvedValueOnce({ workflow: { id: 'w3' }, validation: { ok: false, errors: [], warnings: [] }, unresolved: [{ kind: 'agent', name: 'showcase-offer', nodeId: 'a', field: 'skillId' }] })
    const r = await post(file())
    expect(r.status).toBe(201)
    expect((await r.json()).unresolved).toEqual([{ kind: 'agent', name: 'showcase-offer', nodeId: 'a', field: 'skillId' }])
    expect(m.importWorkflow).toHaveBeenCalledWith(expect.objectContaining({ format: 'jeffi-workflow', v: 1 }), actor)
  })

  it('returns the engine refusal with its status', async () => {
    m.importWorkflow.mockRejectedValueOnce(Object.assign(new Error('Step id used twice: a'), { status: 422 }))
    expect((await post(file())).status).toBe(422)
  })
})
