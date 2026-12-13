import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/packing/flow', () => ({ stageSession: vi.fn() }))
vi.mock('@/lib/packing/session-core', () => ({ orderRef: vi.fn() }))
vi.mock('@/lib/shared/admin-audit', () => ({ logAdminAudit: vi.fn() }))
import { POST } from '@admin/app/api/(admin)/admin/packing/sessions/[id]/stage/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { PackingError } from '@/lib/packing/types'
import { stageSession } from '@/lib/packing/flow'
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

describe('POST /api/admin/packing/sessions/[id]/stage', () => {
  it('is refused without a session (401) or the packing:write scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await POST(req('POST', { stage: 'labelled' }), ctx())).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await POST(req('POST', { stage: 'labelled' }), ctx())).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:write')
  })

  it('rejects an unknown stage', async () => {
    expect((await POST(req('POST', { stage: 'packed' }), ctx())).status).toBe(400)
  })

  it('marks labelled without an audit entry', async () => {
    vi.mocked(stageSession).mockResolvedValue({ id: 's1', orderId: 'o1' } as any)
    expect((await POST(req('POST', { stage: 'labelled' }), ctx())).status).toBe(200)
    expect(stageSession).toHaveBeenCalledWith('s1', 'a1', 'labelled')
    expect(logAdminAudit).not.toHaveBeenCalled()
  })

  it('audits a handover', async () => {
    vi.mocked(stageSession).mockResolvedValue({ id: 's1', orderId: 'o1' } as any)
    vi.mocked(orderRef).mockResolvedValue({ orderNumber: 'ORD-1', userId: null })
    await POST(req('POST', { stage: 'handed_over' }), ctx())
    expect(logAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ entityId: 'o1' }))
  })

  it('refuses a handover before the shipment is booked', async () => {
    vi.mocked(stageSession).mockRejectedValue(new PackingError('Book the shipment first', 422))
    expect((await POST(req('POST', { stage: 'handed_over' }), ctx())).status).toBe(422)
  })
})
