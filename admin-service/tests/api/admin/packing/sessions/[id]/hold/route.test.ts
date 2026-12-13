import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/packing/flow', () => ({ holdSession: vi.fn(), releaseSession: vi.fn() }))
vi.mock('@/lib/packing/session-core', () => ({ orderRef: vi.fn() }))
vi.mock('@/lib/shared/admin-audit', () => ({ logAdminAudit: vi.fn() }))
import { POST, DELETE } from '@admin/app/api/(admin)/admin/packing/sessions/[id]/hold/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { PackingError } from '@/lib/packing/types'
import { holdSession, releaseSession } from '@/lib/packing/flow'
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

describe('POST /api/admin/packing/sessions/[id]/hold', () => {
  it('is refused without a session (401) or the packing:write scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await POST(req('POST', { reason: 'short' }), ctx())).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await POST(req('POST', { reason: 'short' }), ctx())).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:write')
  })

  it('puts the session on hold and audits it', async () => {
    vi.mocked(holdSession).mockResolvedValue({ id: 's1', orderId: 'o1', holdReason: 'short' } as any)
    vi.mocked(orderRef).mockResolvedValue({ orderNumber: 'ORD-1', userId: 'u1' })
    const res = await POST(req('POST', { reason: 'short', note: 'one missing' }), ctx())
    expect(res.status).toBe(200)
    expect(holdSession).toHaveBeenCalledWith('s1', 'a1', 'short', 'one missing')
    expect(logAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'order', entityId: 'o1' }))
  })

  it('rejects a missing reason via the library (400)', async () => {
    vi.mocked(holdSession).mockRejectedValue(new PackingError('Pick a reason', 400))
    expect((await POST(req('POST', {}), ctx())).status).toBe(400)
  })
})

describe('DELETE /api/admin/packing/sessions/[id]/hold', () => {
  it('is refused without a session (401) or the packing:write scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await DELETE(req('DELETE'), ctx())).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await DELETE(req('DELETE'), ctx())).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:write')
  })

  it('releases the hold and audits it', async () => {
    vi.mocked(releaseSession).mockResolvedValue({ id: 's1', orderId: 'o1' } as any)
    vi.mocked(orderRef).mockResolvedValue({ orderNumber: 'ORD-1', userId: null })
    expect((await DELETE(req('DELETE'), ctx())).status).toBe(200)
    expect(logAdminAudit).toHaveBeenCalledOnce()
  })

  it('refuses a session that is not on hold', async () => {
    vi.mocked(releaseSession).mockRejectedValue(new PackingError('Not allowed', 409))
    expect((await DELETE(req('DELETE'), ctx())).status).toBe(409)
  })
})
