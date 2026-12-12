import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/packing/booking', () => ({ bookPackedSession: vi.fn() }))
vi.mock('@/lib/packing/session-core', () => ({ getSession: vi.fn(), orderRef: vi.fn() }))
vi.mock('@/lib/shared/admin-audit', () => ({ logAdminAudit: vi.fn() }))
import { POST } from '@admin/app/api/(admin)/admin/packing/sessions/[id]/book/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { PackingError } from '@/lib/packing/types'
import { bookPackedSession } from '@/lib/packing/booking'
import { getSession, orderRef } from '@/lib/packing/session-core'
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

describe('POST /api/admin/packing/sessions/[id]/book', () => {
  it('is refused without a session (401) or the packing:write scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await POST(req('POST'), ctx())).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await POST(req('POST'), ctx())).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:write')
  })

  it('books the shipment and audits it', async () => {
    vi.mocked(bookPackedSession).mockResolvedValue({ awb: '123456789012', awbs: ['123456789012'] })
    vi.mocked(getSession).mockResolvedValue({ id: 's1', orderId: 'o1' } as any)
    vi.mocked(orderRef).mockResolvedValue({ orderNumber: 'ORD-1', userId: null })
    const res = await POST(req('POST'), ctx())
    expect((await res.json()).awb).toBe('123456789012')
    expect(bookPackedSession).toHaveBeenCalledWith('s1', 'a1')
    expect(logAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ entityId: 'o1' }))
  })

  it('refuses a split order with a clear message', async () => {
    vi.mocked(bookPackedSession).mockRejectedValue(new PackingError('This order ships in parts', 409))
    const res = await POST(req('POST'), ctx())
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/in parts/)
  })
})
