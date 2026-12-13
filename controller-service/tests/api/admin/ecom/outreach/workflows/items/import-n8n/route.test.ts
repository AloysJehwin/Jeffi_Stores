import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/items/import-n8n/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const post = (raw: string) => POST(new NextRequest('http://localhost/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw }))
const n8n = {
  name: 'Sample',
  nodes: [
    { parameters: {}, id: 'a1', name: 'When clicking Execute workflow', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0] },
    { parameters: { assignments: { assignments: [{ id: 'x', name: 'city', value: 'Pune', type: 'string' }] } }, id: 'a2', name: 'Edit Fields', type: 'n8n-nodes-base.set', typeVersion: 3.4, position: [220, 0] },
  ],
  connections: { 'When clicking Execute workflow': { main: [[{ node: 'Edit Fields', type: 'main', index: 0 }]] } },
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
})

describe('POST /workflows/items/import-n8n', () => {
  it('gates on the write scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await post(JSON.stringify({ json: n8n }))).status).toBe(401)
    await post(JSON.stringify({ json: n8n }))
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
  })

  it('turns an n8n export into an items graph with the connection kept', async () => {
    const r = await post(JSON.stringify({ json: n8n }))
    expect(r.status).toBe(200)
    const d = await r.json()
    expect(d.graph.engine).toBe('items')
    expect(d.graph.nodes.map((n: { type: string }) => n.type)).toEqual(['core.manualTrigger', 'core.set'])
    expect(d.graph.edges).toHaveLength(1)
  })

  it('400s bad JSON, a missing json field and something that is not a workflow; 413 over 2 MB', async () => {
    expect((await post('{')).status).toBe(400)
    expect((await post('{}')).status).toBe(400)
    expect((await post(JSON.stringify({ json: { hello: 1 } }))).status).toBe(400)
    expect((await post(JSON.stringify({ json: 'x'.repeat(2 * 1024 * 1024) }))).status).toBe(413)
  })
})
