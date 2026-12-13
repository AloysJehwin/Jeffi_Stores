import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/packing/settings', () => ({ getPackingSettings: vi.fn(), savePackingSettings: vi.fn() }))
import { GET, PUT } from '@admin/app/api/(admin)/admin/packing/settings/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getPackingSettings, savePackingSettings } from '@/lib/packing/settings'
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

describe('GET /api/admin/packing/settings', () => {
  it('is refused without a session (401) or the packing:read scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await GET(req('GET'))).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await GET(req('GET'))).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:read')
  })

  it('returns the station settings', async () => {
    vi.mocked(getPackingSettings).mockResolvedValue({ requireBox: true } as any)
    expect((await (await GET(req('GET'))).json()).settings.requireBox).toBe(true)
  })
})

describe('PUT /api/admin/packing/settings', () => {
  it('is refused without a session (401) or the packing:write scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await PUT(req('PUT', {}))).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await PUT(req('PUT', {}))).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:write')
  })

  it('saves what was posted', async () => {
    vi.mocked(savePackingSettings).mockResolvedValue({ requireBox: false } as any)
    const res = await PUT(req('PUT', { requireBox: false }))
    expect(savePackingSettings).toHaveBeenCalledWith({ requireBox: false })
    expect((await res.json()).settings.requireBox).toBe(false)
  })

  it('maps a failure to 500', async () => {
    vi.mocked(savePackingSettings).mockRejectedValue(new Error('db'))
    expect((await PUT(req('PUT', {}))).status).toBe(500)
  })
})
