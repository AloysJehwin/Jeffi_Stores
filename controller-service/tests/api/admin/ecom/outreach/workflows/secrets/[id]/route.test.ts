import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
const m = vi.hoisted(() => ({ remove: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/secrets', () => ({ deleteSecret: m.remove }))

import { DELETE } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/secrets/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const del = (id = ID) => DELETE(new NextRequest('http://localhost/x', { method: 'DELETE' }), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.remove.mockResolvedValue(true)
})

describe('DELETE /workflows/secrets/[id]', () => {
  it('gates on the write scope', async () => {
    vi.mocked(isPlatformAdmin).mockReturnValueOnce(false)
    expect((await del()).status).toBe(403)
    await del()
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
  })

  it('removes the secret', async () => {
    const res = await del()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(m.remove).toHaveBeenCalledWith(ID, { id: 'a1', label: 'admin:a1' })
  })

  it('404 when missing, 400 on a bad id', async () => {
    m.remove.mockResolvedValueOnce(false)
    expect((await del()).status).toBe(404)
    expect((await del('nope')).status).toBe(400)
  })
})
