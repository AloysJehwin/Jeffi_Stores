import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/packing/sessions', () => ({ openSession: vi.fn() }))
import { POST } from '@admin/app/api/(admin)/admin/packing/sessions/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { PackingError } from '@/lib/packing/types'
import { openSession } from '@/lib/packing/sessions'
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

describe('POST /api/admin/packing/sessions', () => {
  it('is refused without a session (401) or the packing:write scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await POST(req('POST', { orderId: 'o1' }))).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await POST(req('POST', { orderId: 'o1' }))).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:write')
  })

  it('requires an orderId', async () => {
    expect((await POST(req('POST', {}))).status).toBe(400)
  })

  it('opens a new session (201) or resumes one (200)', async () => {
    vi.mocked(openSession).mockResolvedValueOnce({ session: { id: 's1' }, created: true } as any)
    const res = await POST(req('POST', { orderId: 'o1', warehouseId: 'w1' }))
    expect(res.status).toBe(201)
    expect(openSession).toHaveBeenCalledWith('o1', 'a1', 'w1')
    vi.mocked(openSession).mockResolvedValueOnce({ session: { id: 's1' }, created: false } as any)
    expect((await POST(req('POST', { orderId: 'o1' }))).status).toBe(200)
  })

  it('passes a packing error through with its status', async () => {
    vi.mocked(openSession).mockRejectedValue(new PackingError('Order is shipped', 409))
    const res = await POST(req('POST', { orderId: 'o1' }))
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe('Order is shipped')
  })
})
