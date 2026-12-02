import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: vi.fn() }))
vi.mock('@/lib/social/accounts', () => ({ authFor: vi.fn() }))
vi.mock('@/lib/social/posts', () => ({ getScopedPost: vi.fn() }))
vi.mock('@/lib/social/product-tags', () => ({
  tagStatus: vi.fn(),
  searchCatalogProducts: vi.fn(),
  getMediaTags: vi.fn(),
  setMediaTags: vi.fn(),
  deleteMediaTags: vi.fn(),
}))

import { GET, POST, DELETE } from '@admin/app/api/(admin)/admin/social/product-tags/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { authFor } from '@/lib/social/accounts'
import { getScopedPost } from '@/lib/social/posts'
import * as tags from '@/lib/social/product-tags'

const POST_ID = '11111111-1111-4111-8111-111111111111'
const req = (qs = '', method = 'GET', body?: unknown) =>
  new NextRequest(`https://admin-acme.jeffistores.in/api/admin/social/product-tags${qs}`, {
    method,
    ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
  })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
  vi.mocked(resolveTenantId).mockResolvedValue('t1')
  vi.mocked(authFor).mockResolvedValue({ accessToken: 'tok', targetId: 'ig1' })
})

describe('product-tags route', () => {
  it('requires the scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({}, { status: 403 }))
    expect((await GET(req())).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'social:read')
    await POST(req('', 'POST', {}))
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'social:write')
  })
  it('returns eligibility and catalogs by default', async () => {
    vi.mocked(tags.tagStatus).mockResolvedValue({ connected: true, eligible: true, reason: null, catalogs: [] })
    const res = await GET(req())
    expect(await res.json()).toMatchObject({ eligible: true })
    expect(tags.tagStatus).toHaveBeenCalledWith('t1')
  })
  it('searches a catalog', async () => {
    vi.mocked(tags.searchCatalogProducts).mockResolvedValue({ products: [], next: null })
    const res = await GET(req('?catalogId=c1&q=drill'))
    expect(res.status).toBe(200)
    expect(tags.searchCatalogProducts).toHaveBeenCalledWith(expect.anything(), 'c1', 'drill', undefined)
  })
  it('409 when Instagram is not connected', async () => {
    vi.mocked(authFor).mockResolvedValue(null)
    expect((await GET(req('?catalogId=c1'))).status).toBe(409)
  })
  it('reads the tags of a post through its posted id', async () => {
    vi.mocked(getScopedPost).mockResolvedValue({ platform: 'ig', posted_id: '12345678' } as any)
    vi.mocked(tags.getMediaTags).mockResolvedValue([{ productId: '5' }] as any)
    const res = await GET(req(`?postId=${POST_ID}`))
    expect(await res.json()).toEqual({ tags: [{ productId: '5' }] })
    expect(tags.getMediaTags).toHaveBeenCalledWith(expect.anything(), '12345678')
  })
  it('404 for an unpublished or Facebook post', async () => {
    vi.mocked(getScopedPost).mockResolvedValue({ platform: 'ig', posted_id: null } as any)
    expect((await GET(req(`?postId=${POST_ID}`))).status).toBe(404)
  })
  it('adds tags to published media and validates input', async () => {
    vi.mocked(tags.setMediaTags).mockResolvedValue(true)
    expect((await POST(req('', 'POST', { mediaId: '12345678', tags: [] }))).status).toBe(400)
    const res = await POST(req('', 'POST', { mediaId: '12345678', tags: [{ productId: '5', x: 0.2, y: 0.3 }] }))
    expect(await res.json()).toEqual({ ok: true })
    expect(tags.setMediaTags).toHaveBeenCalledWith(expect.anything(), '12345678', [{ productId: '5', x: 0.2, y: 0.3 }])
  })
  it('removes tags', async () => {
    vi.mocked(tags.deleteMediaTags).mockResolvedValue(true)
    const res = await DELETE(req('', 'DELETE', { mediaId: '12345678', productIds: ['5'] }))
    expect(await res.json()).toEqual({ ok: true })
    expect(tags.deleteMediaTags).toHaveBeenCalledWith(expect.anything(), '12345678', ['5'])
  })
  it('turns a Graph failure into 502', async () => {
    vi.mocked(tags.setMediaTags).mockRejectedValue(new Error('Instagram: nope'))
    const res = await POST(req('', 'POST', { mediaId: '12345678', tags: [{ productId: '5' }] }))
    expect(res.status).toBe(502)
  })
})
