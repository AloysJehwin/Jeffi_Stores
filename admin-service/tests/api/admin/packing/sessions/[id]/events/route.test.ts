import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/packing/events', () => ({ recordEvent: vi.fn() }))
import { POST } from '@admin/app/api/(admin)/admin/packing/sessions/[id]/events/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { PackingError } from '@/lib/packing/types'
import { recordEvent } from '@/lib/packing/events'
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

describe('POST /api/admin/packing/sessions/[id]/events', () => {
  it('is refused without a session (401) or the packing:write scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await POST(req('POST', { kind: 'pack' }), ctx())).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await POST(req('POST', { kind: 'pack' }), ctx())).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:write')
  })

  it('requires a kind', async () => {
    expect((await POST(req('POST', {}), ctx())).status).toBe(400)
  })

  it('records the event for the signed-in packer', async () => {
    vi.mocked(recordEvent).mockResolvedValue({ id: 'e1' } as any)
    const res = await POST(req('POST', { kind: 'pack', orderItemId: 'i1', quantity: 2, code: 'X', payload: { serial: 'S1' } }), ctx())
    expect(res.status).toBe(201)
    expect(recordEvent).toHaveBeenCalledWith('s1', 'a1', { kind: 'pack', orderItemId: 'i1', quantity: 2, code: 'X', payload: { serial: 'S1' } })
  })

  it('refuses a line that is already fully packed', async () => {
    vi.mocked(recordEvent).mockRejectedValue(new PackingError('This line is already fully packed', 409))
    expect((await POST(req('POST', { kind: 'pack', orderItemId: 'i1' }), ctx())).status).toBe(409)
  })
})
