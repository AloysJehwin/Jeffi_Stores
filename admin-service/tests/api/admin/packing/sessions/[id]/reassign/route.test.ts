import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/packing/flow', () => ({ reassignSession: vi.fn() }))
vi.mock('@/lib/packing/session-core', () => ({ orderRef: vi.fn() }))
vi.mock('@/lib/shared/admin-audit', () => ({ logAdminAudit: vi.fn() }))
import { POST } from '@admin/app/api/(admin)/admin/packing/sessions/[id]/reassign/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { PackingError } from '@/lib/packing/types'
import { reassignSession } from '@/lib/packing/flow'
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

describe('POST /api/admin/packing/sessions/[id]/reassign', () => {
  it('is refused without a session (401) or the packing:write scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await POST(req('POST', { warehouseId: 'w2' }), ctx())).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await POST(req('POST', { warehouseId: 'w2' }), ctx())).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:write')
  })

  it('requires a warehouse', async () => {
    expect((await POST(req('POST', {}), ctx())).status).toBe(400)
  })

  it('moves the order and audits it', async () => {
    vi.mocked(reassignSession).mockResolvedValue({ id: 's1', orderId: 'o1' } as any)
    vi.mocked(orderRef).mockResolvedValue({ orderNumber: 'ORD-1', userId: null })
    expect((await POST(req('POST', { warehouseId: 'w2' }), ctx())).status).toBe(200)
    expect(reassignSession).toHaveBeenCalledWith('s1', 'a1', 'w2')
    expect(logAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ metadata: { warehouseId: 'w2' } }))
  })

  it('answers 404 for an unknown warehouse', async () => {
    vi.mocked(reassignSession).mockRejectedValue(new PackingError('Warehouse not found', 404))
    expect((await POST(req('POST', { warehouseId: 'nope' }), ctx())).status).toBe(404)
  })
})
