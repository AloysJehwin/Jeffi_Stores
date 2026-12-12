import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ executeInEditor: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/items/manual', async importOriginal => {
  const real = await importOriginal<typeof import('@controller/lib/outreach/workflows/items/manual')>()
  return { ...real, executeInEditor: m.executeInEditor }
})

import { POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/[id]/items/execute/route'
import { ManualRunError } from '@controller/lib/outreach/workflows/items/manual'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const post = (raw: string, id = ID) => POST(new NextRequest('http://localhost/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw }), { params: Promise.resolve({ id }) })
const graph = { engine: 'items', nodes: [{ id: 't', type: 'core.manualTrigger', config: {} }], edges: [] }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.executeInEditor.mockResolvedValue({ runData: { t: [{ output: [[{ json: { a: 1 } }]] }] }, lastNode: 't' })
})

describe('POST /workflows/[id]/items/execute', () => {
  it('gates on the write scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await post(JSON.stringify({ graph, mode: 'workflow' }))).status).toBe(401)
    await post(JSON.stringify({ graph, mode: 'workflow' }))
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
  })

  it('runs the editor graph, dry unless asked, and returns the run data', async () => {
    const r = await post(JSON.stringify({ graph, mode: 'step', nodeId: 't' }))
    expect(r.status).toBe(200)
    expect((await r.json()).lastNode).toBe('t')
    expect(m.executeInEditor).toHaveBeenCalledWith(ID, expect.objectContaining({ mode: 'step', nodeId: 't', runData: null, dry: undefined }))
  })

  it('400s a bad id, bad JSON or a bad mode; passes a run error status through', async () => {
    expect((await post('{}', 'nope')).status).toBe(400)
    expect((await post('{')).status).toBe(400)
    expect((await post(JSON.stringify({ graph, mode: 'all' }))).status).toBe(400)
    m.executeInEditor.mockRejectedValueOnce(new ManualRunError('Workflow not found', 404))
    expect((await post(JSON.stringify({ graph, mode: 'workflow' }))).status).toBe(404)
  })
})
