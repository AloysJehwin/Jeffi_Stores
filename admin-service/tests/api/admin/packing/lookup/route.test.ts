import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/packing/sessions', () => ({ lookupOrderCode: vi.fn() }))
import { POST } from '@admin/app/api/(admin)/admin/packing/lookup/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { lookupOrderCode } from '@/lib/packing/sessions'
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

describe('POST /api/admin/packing/lookup', () => {
  it('is refused without a session (401) or the packing:write scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await POST(req('POST', { code: 'ORD-1' }))).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await POST(req('POST', { code: 'ORD-1' }))).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:write')
  })

  it('requires a code', async () => {
    expect((await POST(req('POST', { code: '  ' }))).status).toBe(400)
  })

  it('finds an order by number, invoice or AWB', async () => {
    vi.mocked(lookupOrderCode).mockResolvedValue({ orderId: 'o1', orderNumber: 'ORD-1', sessionId: null, status: 'confirmed' })
    expect((await (await POST(req('POST', { code: ' ORD-1 ' }))).json()).orderId).toBe('o1')
    expect(lookupOrderCode).toHaveBeenCalledWith('ORD-1')
  })

  it('answers 404 when nothing matches', async () => {
    vi.mocked(lookupOrderCode).mockResolvedValue(null)
    expect((await POST(req('POST', { code: 'zzz' }))).status).toBe(404)
  })
})
