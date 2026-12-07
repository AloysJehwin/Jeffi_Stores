import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ propose: vi.fn(), getWorkflow: vi.fn(), errors: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/assistant', () => ({ proposeEdit: m.propose, recentStepErrors: m.errors }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({ getWorkflow: m.getWorkflow, listWorkflows: vi.fn(async () => [{ id: 'w9', name: 'Other' }]) }))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ listSkills: vi.fn(async () => [{ id: 's1', slug: 'a', title: 'A', archived_at: null }]) }))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({ SHOWCASE_PROGRAM: 'showcase', contactProgram: (k: string) => k }))
vi.mock('@controller/lib/outreach/lists', () => ({ listLists: vi.fn(async () => []) }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: vi.fn(async () => ({ rows: [] })) }) }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/[id]/assistant/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const graph = { nodes: [{ id: 'start', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } }], edges: [] }
const post = (body: unknown, id = ID) => POST(new NextRequest('http://localhost/x', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.getWorkflow.mockResolvedValue({ workflow: { id: ID } })
  m.propose.mockResolvedValue({ summary: 'ok', ops: [] })
  m.errors.mockResolvedValue(['e'])
})

describe('POST /workflows/[id]/assistant', () => {
  it('gates on the write scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await post({ request: 'x', graph })).status).toBe(401)
    await post({ request: 'x', graph })
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
  })

  it('400 on a bad id or body, 404 when the workflow is missing', async () => {
    expect((await post({ request: 'x', graph }, 'nope')).status).toBe(400)
    expect((await post({ graph })).status).toBe(400)
    expect((await post({ request: 'x'.repeat(2001), graph })).status).toBe(400)
    expect((await post({ request: 'x' })).status).toBe(400)
    m.getWorkflow.mockResolvedValueOnce(null)
    expect((await post({ request: 'x', graph })).status).toBe(404)
  })

  it('passes the graph, request and selected node through and returns the proposal', async () => {
    const r = await post({ request: 'Add a wait', graph, selectedNodeId: 'start', history: [{ request: 'a', summary: 'b' }] })
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ proposal: { summary: 'ok', ops: [] } })
    const arg = m.propose.mock.calls[0][0]
    expect(arg).toMatchObject({ request: 'Add a wait', selectedNodeId: 'start', history: [{ request: 'a', summary: 'b' }] })
    expect(arg.graph.nodes[0].id).toBe('start')
    expect(arg.options.agents[0].id).toBe('s1')
    expect(arg.recentErrors).toBeUndefined()
    expect(m.errors).not.toHaveBeenCalled()
  })

  it('reads recent errors only when asked, and maps an engine error to its status', async () => {
    await post({ request: 'x', graph, includeErrors: true })
    expect(m.propose.mock.calls[0][0].recentErrors).toEqual(['e'])
    m.propose.mockRejectedValueOnce(Object.assign(new Error('gateway'), { status: 502 }))
    expect((await post({ request: 'x', graph })).status).toBe(502)
  })
})
