import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/documents/addons', () => ({ updateDocumentAddon: vi.fn(), deleteDocumentAddon: vi.fn() }))
import { PATCH, DELETE } from '@admin/app/api/(admin)/admin/invoices/addons/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { deleteDocumentAddon, updateDocumentAddon } from '@/lib/documents/addons'

const ID = '11111111-2222-4333-8444-555555555555'
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const patch = (body: unknown) =>
  new NextRequest('http://localhost/api/admin/invoices/addons/x', { method: 'PATCH', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })
const del = () => new NextRequest('http://localhost/api/admin/invoices/addons/x', { method: 'DELETE' })
const as = (scopes: string[]) => vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'member', scopes } as any)

beforeEach(() => {
  vi.clearAllMocks()
  as(['invoices:write'])
})

describe('PATCH /api/admin/invoices/addons/[id]', () => {
  it('passes a 401 through and refuses a member without a write scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'no' }, { status: 401 }))
    expect((await PATCH(patch({ name: 'A' }), ctx())).status).toBe(401)
    as(['invoices:read'])
    expect((await PATCH(patch({ name: 'A' }), ctx())).status).toBe(403)
  })

  it('400 for a bad id or body, 404 when missing, 200 with the row', async () => {
    expect((await PATCH(patch({ name: 'A' }), ctx('nope'))).status).toBe(400)
    const bad = await PATCH(patch({ name: '' }), ctx())
    expect(bad.status).toBe(400)
    expect(await bad.json()).toEqual({ error: 'nameRequired' })
    vi.mocked(updateDocumentAddon).mockResolvedValueOnce(null)
    expect((await PATCH(patch({ name: 'A' }), ctx())).status).toBe(404)
    as(['quotations:write'])
    vi.mocked(updateDocumentAddon).mockResolvedValueOnce({ id: ID, name: 'A' } as any)
    const ok = await PATCH(patch({ name: 'A' }), ctx())
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ addon: { id: ID, name: 'A' } })
    expect(updateDocumentAddon).toHaveBeenLastCalledWith(ID, expect.objectContaining({ name: 'A' }))
  })
})

describe('DELETE /api/admin/invoices/addons/[id]', () => {
  it('refuses without a write scope', async () => {
    as(['quotations:read'])
    expect((await DELETE(del(), ctx())).status).toBe(403)
    expect(deleteDocumentAddon).not.toHaveBeenCalled()
  })

  it('404 when missing, 400 for a bad id, ok when deleted', async () => {
    expect((await DELETE(del(), ctx('nope'))).status).toBe(400)
    vi.mocked(deleteDocumentAddon).mockResolvedValueOnce(false)
    expect((await DELETE(del(), ctx())).status).toBe(404)
    vi.mocked(deleteDocumentAddon).mockResolvedValueOnce(true)
    const res = await DELETE(del(), ctx())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })
})
