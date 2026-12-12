import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/packing/boxes', () => ({ updateBox: vi.fn(), deleteBox: vi.fn() }))
import { PATCH, DELETE } from '@admin/app/api/(admin)/admin/packing/boxes/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { updateBox, deleteBox } from '@/lib/packing/boxes'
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

describe('PATCH /api/admin/packing/boxes/[id]', () => {
  it('is refused without a session (401) or the packing:write scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await PATCH(req('PATCH', { name: 'L' }), ctx({ id: 'b1' }))).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await PATCH(req('PATCH', { name: 'L' }), ctx({ id: 'b1' }))).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:write')
  })

  it('updates the box', async () => {
    vi.mocked(updateBox).mockResolvedValue({ id: 'b1', name: 'L' } as any)
    expect((await (await PATCH(req('PATCH', { name: 'L' }), ctx({ id: 'b1' }))).json()).box.name).toBe('L')
  })

  it('answers 404 for an unknown box', async () => {
    vi.mocked(updateBox).mockResolvedValue(null)
    expect((await PATCH(req('PATCH', { name: 'L' }), ctx({ id: 'b1' }))).status).toBe(404)
  })
})

describe('DELETE /api/admin/packing/boxes/[id]', () => {
  it('is refused without a session (401) or the packing:write scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await DELETE(req('DELETE'), ctx({ id: 'b1' }))).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await DELETE(req('DELETE'), ctx({ id: 'b1' }))).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:write')
  })

  it('deletes, or switches off a box that was used', async () => {
    vi.mocked(deleteBox).mockResolvedValueOnce('deactivated')
    expect((await (await DELETE(req('DELETE'), ctx({ id: 'b1' }))).json()).result).toBe('deactivated')
  })

  it('answers 404 for an unknown box', async () => {
    vi.mocked(deleteBox).mockResolvedValue('missing')
    expect((await DELETE(req('DELETE'), ctx({ id: 'b1' }))).status).toBe(404)
  })
})
