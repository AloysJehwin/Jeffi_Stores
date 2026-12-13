import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/documents/addons', () => ({ listDocumentAddons: vi.fn(), countDocumentAddons: vi.fn(), createDocumentAddon: vi.fn() }))
import { GET, POST } from '@admin/app/api/(admin)/admin/invoices/addons/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { countDocumentAddons, createDocumentAddon, listDocumentAddons } from '@/lib/documents/addons'
import { DOCUMENT_ADDON_MAX } from '@/lib/documents/addons-shared'

const get = (qs = '') => new NextRequest(`http://localhost/api/admin/invoices/addons${qs}`)
const post = (body: unknown) =>
  new NextRequest('http://localhost/api/admin/invoices/addons', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })
const as = (scopes: string[]) => vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'member', scopes } as any)

beforeEach(() => {
  vi.clearAllMocks()
  as(['invoices:write'])
  vi.mocked(countDocumentAddons).mockResolvedValue(0)
})

describe('GET /api/admin/invoices/addons', () => {
  it('passes a 401 through and refuses a member with neither scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'no' }, { status: 401 }))
    expect((await GET(get())).status).toBe(401)
    as(['products:read'])
    const res = await GET(get())
    expect(res.status).toBe(403)
    expect(listDocumentAddons).not.toHaveBeenCalled()
  })

  it('is allowed with quotations scope alone and honours the active flag', async () => {
    as(['quotations:read'])
    vi.mocked(listDocumentAddons).mockResolvedValue([{ id: 'x' }] as any)
    const res = await GET(get('?active=1'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ addons: [{ id: 'x' }] })
    expect(listDocumentAddons).toHaveBeenCalledWith({ activeOnly: true })
    await GET(get())
    expect(listDocumentAddons).toHaveBeenLastCalledWith({ activeOnly: false })
  })
})

describe('POST /api/admin/invoices/addons', () => {
  it('refuses a read-only member and allows quotations:write alone', async () => {
    as(['invoices:read', 'quotations:read'])
    expect((await POST(post({ name: 'Packing' }))).status).toBe(403)
    as(['quotations:write'])
    vi.mocked(createDocumentAddon).mockResolvedValue({ id: 'n1' } as any)
    expect((await POST(post({ name: 'Packing' }))).status).toBe(201)
  })

  it('rejects an invalid body with the error key', async () => {
    const res = await POST(post({ name: '  ' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'nameRequired' })
    expect(createDocumentAddon).not.toHaveBeenCalled()
  })

  it('stops at the catalogue limit', async () => {
    vi.mocked(countDocumentAddons).mockResolvedValue(DOCUMENT_ADDON_MAX)
    const res = await POST(post({ name: 'Packing' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'tooMany' })
  })

  it('creates the normalised add-on', async () => {
    vi.mocked(createDocumentAddon).mockResolvedValue({ id: 'n1', name: 'Packing' } as any)
    const res = await POST(post({ name: ' Packing ', price: '50', unit: 'job' }))
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ addon: { id: 'n1', name: 'Packing' } })
    expect(createDocumentAddon).toHaveBeenCalledWith(expect.objectContaining({ name: 'Packing', price: 50, unit: 'JOB', tax_mode: 'items' }))
  })
})
