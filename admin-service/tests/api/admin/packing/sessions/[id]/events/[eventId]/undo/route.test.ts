import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/packing/events', () => ({ undoEvent: vi.fn() }))
import { POST } from '@admin/app/api/(admin)/admin/packing/sessions/[id]/events/[eventId]/undo/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { PackingError } from '@/lib/packing/types'
import { undoEvent } from '@/lib/packing/events'
const auth = vi.mocked(requireAdminScope)
const admin = { adminId: 'a1', role: 'admin', scopes: [], first_name: 'Pat', last_name: 'Packer' } as any
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })
const req = (method: string, body?: unknown, url = 'http://localhost/api/admin/packing/x') =>
  new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
const ctx = (p: { id: string; eventId: string } = { id: 's1', eventId: 'e1' }) => ({ params: Promise.resolve(p) })

beforeEach(() => {
  vi.clearAllMocks()
  auth.mockResolvedValue(admin)
})

describe('POST /api/admin/packing/sessions/[id]/events/[eventId]/undo', () => {
  it('is refused without a session (401) or the packing:write scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await POST(req('POST'), ctx({ id: 's1', eventId: 'e1' }))).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await POST(req('POST'), ctx({ id: 's1', eventId: 'e1' }))).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:write')
  })

  it('undoes the event', async () => {
    vi.mocked(undoEvent).mockResolvedValue({ id: 'e1' } as any)
    const res = await POST(req('POST'), ctx({ id: 's1', eventId: 'e1' }))
    expect(res.status).toBe(200)
    expect(undoEvent).toHaveBeenCalledWith('s1', 'e1')
  })

  it('answers 404 when there is nothing to undo', async () => {
    vi.mocked(undoEvent).mockRejectedValue(new PackingError('Nothing to undo', 404))
    expect((await POST(req('POST'), ctx({ id: 's1', eventId: 'e1' }))).status).toBe(404)
  })
})
