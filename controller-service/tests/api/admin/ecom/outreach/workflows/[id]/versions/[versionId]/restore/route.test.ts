import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
const m = vi.hoisted(() => ({ restore: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({ restoreVersion: m.restore }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/[id]/versions/[versionId]/restore/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const VER = '22222222-2222-4222-8222-222222222222'
const post = (id = ID, versionId = VER) => POST(new NextRequest('http://localhost/x', { method: 'POST' }), { params: Promise.resolve({ id, versionId }) })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.restore.mockResolvedValue({ workflow: { id: ID }, validation: { ok: true, errors: [], warnings: [] } })
})

describe('POST /workflows/[id]/versions/[versionId]/restore', () => {
  it('gates on the write scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await post()).status).toBe(401)
    await post()
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
  })

  it('restores the version into the draft', async () => {
    const res = await post()
    expect(res.status).toBe(200)
    expect((await res.json()).workflow).toEqual({ id: ID })
    expect(m.restore).toHaveBeenCalledWith(ID, VER, { id: 'a1', label: 'admin:a1' })
  })

  it('400 on bad ids, the engine status when it throws', async () => {
    expect((await post('nope')).status).toBe(400)
    expect((await post(ID, 'nope')).status).toBe(400)
    m.restore.mockRejectedValueOnce(Object.assign(new Error('Version not found'), { status: 404 }))
    expect((await post()).status).toBe(404)
  })
})
