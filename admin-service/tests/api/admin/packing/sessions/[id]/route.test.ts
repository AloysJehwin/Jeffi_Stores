import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/packing/sessions', () => ({ loadBench: vi.fn() }))
vi.mock('@/lib/packing/flow', () => ({ cancelSession: vi.fn() }))
vi.mock('@/lib/packing/session-core', () => ({ orderRef: vi.fn() }))
vi.mock('@/lib/shared/admin-audit', () => ({ logAdminAudit: vi.fn() }))
import { GET, DELETE } from '@admin/app/api/(admin)/admin/packing/sessions/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { PackingError } from '@/lib/packing/types'
import { loadBench } from '@/lib/packing/sessions'
import { cancelSession } from '@/lib/packing/flow'
import { orderRef } from '@/lib/packing/session-core'
import { logAdminAudit } from '@/lib/shared/admin-audit'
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

describe('GET /api/admin/packing/sessions/[id]', () => {
  it('is refused without a session (401) or the packing:read scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await GET(req('GET'), ctx())).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await GET(req('GET'), ctx())).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:read')
  })

  it('returns the bench payload', async () => {
    vi.mocked(loadBench).mockResolvedValue({ session: { id: 's1' } } as any)
    expect((await (await GET(req('GET'), ctx())).json()).session.id).toBe('s1')
    expect(loadBench).toHaveBeenCalledWith('s1')
  })

  it('answers 404 for an unknown session', async () => {
    vi.mocked(loadBench).mockRejectedValue(new PackingError('Packing session not found', 404))
    expect((await GET(req('GET'), ctx())).status).toBe(404)
  })
})

describe('DELETE /api/admin/packing/sessions/[id]', () => {
  it('is refused without a session (401) or the packing:write scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await DELETE(req('DELETE'), ctx())).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await DELETE(req('DELETE'), ctx())).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:write')
  })

  it('cancels the session and audits it', async () => {
    vi.mocked(cancelSession).mockResolvedValue({ id: 's1', orderId: 'o1' } as any)
    vi.mocked(orderRef).mockResolvedValue({ orderNumber: 'ORD-1', userId: null })
    const res = await DELETE(req('DELETE'), ctx())
    expect(res.status).toBe(200)
    expect(cancelSession).toHaveBeenCalledWith('s1', 'a1')
    expect(logAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ adminId: 'a1', action: 'update', entityType: 'order', entityId: 'o1' }))
  })

  it('refuses a session already handed over', async () => {
    vi.mocked(cancelSession).mockRejectedValue(new PackingError('Already handed over', 409))
    expect((await DELETE(req('DELETE'), ctx())).status).toBe(409)
    expect(logAdminAudit).not.toHaveBeenCalled()
  })
})
