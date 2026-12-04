import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ exportWorkflow: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/portable', () => ({ exportWorkflow: m.exportWorkflow }))

import { GET } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/[id]/export/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const get = (id = ID, qs = '') => GET(new NextRequest(`http://localhost/x${qs}`), { params: Promise.resolve({ id }) })
const file = { format: 'jeffi-workflow', v: 1, workflow: { name: 'Showcase offer!', description: null, audience: 'lead', settings: {}, graph: { nodes: [], edges: [] } }, requires: { agents: [], lists: [], templates: [], workflows: [], secrets: [] } }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.exportWorkflow.mockResolvedValue(file)
})

describe('GET /workflows/[id]/export', () => {
  it('gates on the read scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    await get()
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
  })

  it('400 on a malformed id, 404 when missing', async () => {
    expect((await get('nope')).status).toBe(400)
    m.exportWorkflow.mockRejectedValueOnce(Object.assign(new Error('Workflow not found'), { status: 404 }))
    expect((await get()).status).toBe(404)
  })

  it('downloads the file, without pinned outputs unless asked', async () => {
    const r = await get()
    expect(r.status).toBe(200)
    expect(r.headers.get('content-disposition')).toBe('attachment; filename="showcase-offer.jeffi-workflow.json"')
    expect(JSON.parse(await r.text())).toEqual(file)
    expect(m.exportWorkflow).toHaveBeenLastCalledWith(ID, { includePinned: false })
    await get(ID, '?pinned=1')
    expect(m.exportWorkflow).toHaveBeenLastCalledWith(ID, { includePinned: true })
  })
})
