import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const h = vi.hoisted(() => ({ keptFile: vi.fn(), keptBytes: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/reply-files', () => ({ keptFile: h.keptFile, keptBytes: h.keptBytes }))

import { GET } from '@controller/app/api/(admin)/admin/ecom/outreach/contacts/[id]/media/[fileId]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-1111-1111-111111111111'
const FILE = '33333333-3333-3333-3333-333333333333'
const BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
const kept = (o: Record<string, unknown> = {}) => ({ id: FILE, folder_id: 'folder-1', name: 'photo-12345678.jpg', mime_type: 'image/jpeg', kind: 'image', size_bytes: String(BYTES.length), ...o })
const get = (id = ID, fileId = FILE) =>
  GET(new NextRequest(`http://localhost/api/admin/ecom/outreach/contacts/${id}/media/${fileId}`), { params: Promise.resolve({ id, fileId }) })
const disposition = async (o: Record<string, unknown>) => {
  h.keptFile.mockResolvedValue(kept(o))
  return (await get()).headers.get('content-disposition')
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'super_admin', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  h.keptFile.mockResolvedValue(kept())
  h.keptBytes.mockResolvedValue(BYTES)
})

describe('GET /api/admin/ecom/outreach/contacts/[id]/media/[fileId]', () => {
  it("streams the contact's kept file to the team, shown in place", async () => {
    const res = await get()
    expect(res.status).toBe(200)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'ecom_outreach:read')
    expect(h.keptFile).toHaveBeenCalledWith(ID, FILE)
    expect(h.keptBytes).toHaveBeenCalledWith(kept())
    expect(res.headers.get('content-type')).toBe('image/jpeg')
    expect(res.headers.get('content-length')).toBe(String(BYTES.length))
    expect(res.headers.get('content-disposition')).toBe('inline; filename="photo-12345678.jpg"')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('cache-control')).toBe('private, max-age=3600')
    expect(Buffer.from(await res.arrayBuffer())).toEqual(BYTES)
  })

  it('only plain media opens in place; anything else downloads, under a header-safe name', async () => {
    expect(await disposition({ name: 'price "list".zip', mime_type: 'application/zip' })).toBe('attachment; filename="price _list_.zip"')
    for (const mime_type of ['image/svg+xml', 'text/html', 'application/octet-stream']) expect(await disposition({ mime_type })).toMatch(/^attachment;/)
    for (const mime_type of ['image/png', 'image/webp', 'image/gif', 'video/mp4', 'audio/ogg', 'application/pdf']) expect(await disposition({ mime_type })).toMatch(/^inline;/)
    expect(await disposition({ name: 'menü.pdf', mime_type: 'application/pdf' })).toBe('inline; filename="men_.pdf"')
    expect(await disposition({ name: '' })).toBe('inline; filename="file"')
  })

  it('400 for a bad contact id; 404 for a file id that is not one, or a file that is not theirs', async () => {
    expect((await get('nope')).status).toBe(400)
    expect((await get(ID, 'not-a-file-id')).status).toBe(404)
    expect(h.keptFile).not.toHaveBeenCalled()
    h.keptFile.mockResolvedValue(null)
    const res = await get()
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: expect.any(String) })
    expect(h.keptBytes).not.toHaveBeenCalled()
  })

  it('502 when the file cannot be read', async () => {
    h.keptBytes.mockRejectedValue(new Error('NoSuchKey'))
    const res = await get()
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: expect.any(String) })
    expect(console.error).toHaveBeenCalled()
    h.keptFile.mockRejectedValue(new Error('db down'))
    expect((await get()).status).toBe(502)
  })

  it('passes a guard refusal through and reads nothing', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) as any)
    expect((await get()).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await get()).status).toBe(403)
    expect(h.keptFile).not.toHaveBeenCalled()
    expect(h.keptBytes).not.toHaveBeenCalled()
  })
})
