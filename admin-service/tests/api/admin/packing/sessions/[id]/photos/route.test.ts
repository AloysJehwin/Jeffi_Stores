import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/packing/sessions', () => ({ sessionPhotos: vi.fn() }))
vi.mock('@/lib/packing/photos', () => ({ storePhoto: vi.fn() }))
import { GET, POST } from '@admin/app/api/(admin)/admin/packing/sessions/[id]/photos/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { PackingError } from '@/lib/packing/types'
import { sessionPhotos } from '@/lib/packing/sessions'
import { storePhoto } from '@/lib/packing/photos'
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

const upload = (file?: File, extra: Record<string, string> = {}) => {
  const form = new FormData()
  if (file) form.set('file', file)
  for (const [k, v] of Object.entries(extra)) form.set(k, v)
  return new NextRequest('http://localhost/api/admin/packing/sessions/s1/photos', { method: 'POST', body: form })
}

describe('GET /api/admin/packing/sessions/[id]/photos', () => {
  it('is refused without a session (401) or the packing:read scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await GET(req('GET'), ctx())).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await GET(req('GET'), ctx())).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:read')
  })

  it('returns presigned photos', async () => {
    vi.mocked(sessionPhotos).mockResolvedValue([{ id: 'p1', url: 'https://s3/x' }] as any)
    expect((await (await GET(req('GET'), ctx())).json()).photos).toHaveLength(1)
  })
})

describe('POST /api/admin/packing/sessions/[id]/photos', () => {
  it('is refused without a session (401) or the packing:write scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await POST(upload(new File(['x'], 'a.jpg', { type: 'image/jpeg' })), ctx())).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await POST(upload(new File(['x'], 'a.jpg', { type: 'image/jpeg' })), ctx())).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:write')
  })

  it('requires a file', async () => {
    expect((await POST(upload(), ctx())).status).toBe(400)
  })

  it('stores the photo under the packer name', async () => {
    vi.mocked(storePhoto).mockResolvedValue({ id: 'p1' } as any)
    const res = await POST(upload(new File(['x'], 'a.jpg', { type: 'image/jpeg' }), { kind: 'sealed', packageId: 'pk1' }), ctx())
    expect(res.status).toBe(201)
    expect(storePhoto).toHaveBeenCalledWith('s1', { adminId: 'a1', name: 'Pat Packer' }, expect.objectContaining({ type: 'image/jpeg' }), { kind: 'sealed', packageId: 'pk1' })
  })

  it('passes a too-large photo through as 413', async () => {
    vi.mocked(storePhoto).mockRejectedValue(new PackingError('Photo is over 8 MB', 413))
    expect((await POST(upload(new File(['x'], 'a.jpg', { type: 'image/jpeg' })), ctx())).status).toBe(413)
  })
})
