import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ getWorkflowRow: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({ getWorkflowRow: m.getWorkflowRow }))

import { GET } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/[id]/items/export-n8n/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const get = (id = ID) => GET(new NextRequest('http://localhost/x'), { params: Promise.resolve({ id }) })
const graph = {
  engine: 'items',
  nodes: [
    { id: 't', type: 'core.manualTrigger', label: 'Start', config: {}, position: { x: 0, y: 0 } },
    { id: 's', type: 'core.set', label: 'Fields', config: { mode: 'manual', assignments: { assignments: [{ id: 'a', name: 'city', value: 'Pune', type: 'string' }] } }, position: { x: 220, y: 0 } },
  ],
  edges: [{ id: 'e1', from: 't', fromPort: 'out', to: 's' }],
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.getWorkflowRow.mockResolvedValue({ id: ID, name: 'Leads', draft_graph: graph })
})

describe('GET /workflows/[id]/items/export-n8n', () => {
  it('gates on the read scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    await get()
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
  })

  it('400 on a malformed id, 404 when the workflow is missing', async () => {
    expect((await get('nope')).status).toBe(400)
    m.getWorkflowRow.mockResolvedValueOnce(null)
    expect((await get()).status).toBe(404)
  })

  it('returns the draft as n8n workflow JSON, connected by node name', async () => {
    const r = await get()
    expect(r.status).toBe(200)
    const d = await r.json()
    const wf = d.json
    expect(wf.name).toBe('Leads')
    expect(wf.nodes.map((n: { type: string }) => n.type)).toEqual(['n8n-nodes-base.manualTrigger', 'n8n-nodes-base.set'])
    expect(wf.connections.Start.main[0][0].node).toBe('Fields')
  })
})
