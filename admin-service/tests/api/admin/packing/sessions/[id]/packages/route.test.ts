import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/packing/packages', () => ({ savePackages: vi.fn() }))
import { PUT } from '@admin/app/api/(admin)/admin/packing/sessions/[id]/packages/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { PackingError } from '@/lib/packing/types'
import { savePackages } from '@/lib/packing/packages'
const auth = vi.mocked(requireAdminScope)
const admin = { adminId: 'a1', role: 'admin', scopes: [], first_name: 'Pat', last_name: 'Packer' } as any
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })
const req = (method: string, body?: unknown, url = 'http://localhost/api/admin/packing/x') =>
  new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
const ctx = (p: { id: string } = { id: 's1' }) => ({ params: Promise.resolve(p) })

beforeEach(() => {
  vi.clearAllMocks()
  auth.mockResolvedValue(admin)
})

describe('PUT /api/admin/packing/sessions/[id]/packages', () => {
  it('is refused without a session (401) or the packing:write scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await PUT(req('PUT', { packages: [] }), ctx())).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await PUT(req('PUT', { packages: [] }), ctx())).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:write')
  })

  it('requires a packages array', async () => {
    expect((await PUT(req('PUT', { packages: 'x' }), ctx())).status).toBe(400)
  })

  it('saves the packages', async () => {
    vi.mocked(savePackages).mockResolvedValue([{ id: 'p1' }] as any)
    const res = await PUT(req('PUT', { packages: [{ boxId: 'b1', weightGrams: 900 }] }), ctx())
    expect(savePackages).toHaveBeenCalledWith('s1', [{ boxId: 'b1', weightGrams: 900 }])
    expect((await res.json()).packages).toHaveLength(1)
  })

  it('maps a packing error', async () => {
    vi.mocked(savePackages).mockRejectedValue(new PackingError('Too many boxes', 400))
    expect((await PUT(req('PUT', { packages: [] }), ctx())).status).toBe(400)
  })
})
