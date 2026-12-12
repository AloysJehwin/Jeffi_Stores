import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/packing/boxes', () => ({ listBoxes: vi.fn(), createBox: vi.fn() }))
import { GET, POST } from '@admin/app/api/(admin)/admin/packing/boxes/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { PackingError } from '@/lib/packing/types'
import { listBoxes, createBox } from '@/lib/packing/boxes'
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

describe('GET /api/admin/packing/boxes', () => {
  it('is refused without a session (401) or the packing:read scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await GET(req('GET'))).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await GET(req('GET'))).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:read')
  })

  it('lists the catalogue', async () => {
    vi.mocked(listBoxes).mockResolvedValue([{ id: 'b1' }] as any)
    expect((await (await GET(req('GET'))).json()).boxes).toHaveLength(1)
  })
})

describe('POST /api/admin/packing/boxes', () => {
  it('is refused without a session (401) or the packing:write scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await POST(req('POST', { name: 'M' }))).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await POST(req('POST', { name: 'M' }))).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:write')
  })

  it('creates a box (201)', async () => {
    vi.mocked(createBox).mockResolvedValue({ id: 'b1' } as any)
    expect((await POST(req('POST', { name: 'M', lengthCm: 30, breadthCm: 20, heightCm: 10 }))).status).toBe(201)
  })

  it('answers 400 for a box without sizes', async () => {
    vi.mocked(createBox).mockRejectedValue(new PackingError('Length, breadth and height must be greater than 0', 400))
    expect((await POST(req('POST', { name: 'M' }))).status).toBe(400)
  })
})
