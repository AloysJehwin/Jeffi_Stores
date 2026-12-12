import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ previewExpression: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/items/manual', () => ({ previewExpression: m.previewExpression }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/[id]/items/expression/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const post = (raw: string, id = ID) => POST(new NextRequest('http://localhost/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw }), { params: Promise.resolve({ id }) })
const graph = { engine: 'items', nodes: [{ id: 's', type: 'core.set', config: {} }], edges: [] }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.previewExpression.mockResolvedValue({ ok: true, value: 'PUNE' })
})

describe('POST /workflows/[id]/items/expression', () => {
  it('gates on the read scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await post(JSON.stringify({ graph, nodeId: 's', expression: '{{ 1 }}' }))).status).toBe(401)
    await post(JSON.stringify({ graph, nodeId: 's', expression: '{{ 1 }}' }))
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
  })

  it('previews one expression against the node input', async () => {
    const r = await post(JSON.stringify({ graph, nodeId: 's', expression: '={{ $json.city.toUpperCase() }}', itemIndex: 0 }))
    expect(await r.json()).toEqual({ ok: true, value: 'PUNE' })
    expect(m.previewExpression).toHaveBeenCalledWith(ID, expect.objectContaining({ nodeId: 's', itemIndex: 0, runData: null }))
  })

  it('400s a bad id, bad JSON or a missing node; 500s an unexpected failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await post('{}', 'nope')).status).toBe(400)
    expect((await post('{')).status).toBe(400)
    expect((await post(JSON.stringify({ graph, expression: '{{ 1 }}' }))).status).toBe(400)
    m.previewExpression.mockRejectedValueOnce(new Error('db down'))
    expect((await post(JSON.stringify({ graph, nodeId: 's', expression: '{{ 1 }}' }))).status).toBe(500)
  })
})
