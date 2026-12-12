import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/packing/packages', () => ({ sealSession: vi.fn() }))
vi.mock('@/lib/packing/session-core', () => ({ orderRef: vi.fn() }))
vi.mock('@/lib/shared/admin-audit', () => ({ logAdminAudit: vi.fn() }))
import { POST } from '@admin/app/api/(admin)/admin/packing/sessions/[id]/seal/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { PackingError } from '@/lib/packing/types'
import { sealSession } from '@/lib/packing/packages'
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

describe('POST /api/admin/packing/sessions/[id]/seal', () => {
  it('is refused without a session (401) or the packing:write scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await POST(req('POST'), ctx())).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await POST(req('POST'), ctx())).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:write')
  })

  it('seals, audits and returns the warnings', async () => {
    vi.mocked(sealSession).mockResolvedValue({ session: { id: 's1', orderId: 'o1' }, problems: [{ code: 'weightOff', severity: 'warn' }] } as any)
    vi.mocked(orderRef).mockResolvedValue({ orderNumber: 'ORD-1', userId: null })
    const body = await (await POST(req('POST'), ctx())).json()
    expect(body.problems).toHaveLength(1)
    expect(logAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ adminId: 'a1', entityId: 'o1' }))
  })

  it('answers 422 with the blocking problems', async () => {
    vi.mocked(sealSession).mockRejectedValue(new PackingError('The box is not ready to seal', 422, { problems: ['noWeight'] }))
    const res = await POST(req('POST'), ctx())
    expect(res.status).toBe(422)
    expect((await res.json()).problems).toEqual(['noWeight'])
    expect(logAdminAudit).not.toHaveBeenCalled()
  })
})
