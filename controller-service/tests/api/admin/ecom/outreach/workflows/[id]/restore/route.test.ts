import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ restore: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({ restoreWorkflow: m.restore }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/[id]/restore/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const post = (id = ID) => POST(new NextRequest('http://localhost/x', { method: 'POST' }), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.restore.mockResolvedValue({ id: ID, status: 'paused' })
})

describe('POST /workflows/[id]/restore', () => {
  it('gates on the write scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await post()).status).toBe(401)
    await post()
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
  })

  it('400 on a malformed id, 404 when nothing archived matches', async () => {
    expect((await post('nope')).status).toBe(400)
    m.restore.mockRejectedValueOnce(Object.assign(new Error('Archived workflow not found'), { status: 404 }))
    expect((await post()).status).toBe(404)
  })

  it('restores it and returns the workflow', async () => {
    const r = await post()
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ workflow: { id: ID, status: 'paused' } })
    expect(m.restore).toHaveBeenCalledWith(ID, { id: 'a1', label: 'admin:a1' })
  })
})
