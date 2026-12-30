import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@jeffi/draft-locks', () => ({
  DRAFT_RESOURCES: {
    product: { label: 'Product', readScope: 'products:read', writeScope: 'products:write' },
    brand: { label: 'Brand', readScope: 'brands:read', writeScope: 'brands:write' },
    invoice: { label: 'Invoice', readScope: 'invoices:read', writeScope: 'invoices:write' },
  },
  DRAFT_RESOURCE_TYPES: ['product', 'brand', 'invoice'],
  isDraftListSort: vi.fn(() => false),
  isDraftResourceType: vi.fn((t: string) => ['product', 'brand', 'invoice'].includes(t)),
  listDrafts: vi.fn(),
  viewerCounts: vi.fn(),
}))
vi.mock('@jeffi/list-filters', () => ({ normalizeDir: vi.fn((d: string | null) => d ?? 'desc') }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn(), isPlatformOwner: vi.fn() }))
vi.mock('@/lib/admin/draft-requests', () => ({ draftRequestsByKey: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/draft-locks/route'
import { isDraftListSort, listDrafts, viewerCounts } from '@jeffi/draft-locks'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope, isPlatformOwner } from '@/lib/auth/scopes'
import { draftRequestsByKey } from '@/lib/admin/draft-requests'

const req = (qs = '') => new NextRequest(`http://localhost/api/admin/draft-locks${qs}`)
const row = (over: any = {}) => ({ resourceType: 'product', resourceId: 'p1', lock: null, ...over })

describe('GET /api/admin/draft-locks', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: [] } as any)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(isPlatformOwner).mockReturnValue(false)
    vi.mocked(listDrafts).mockResolvedValue({ rows: [row()], total: 1 } as any)
    vi.mocked(viewerCounts).mockResolvedValue({ 'product:p1': 2 } as any)
    vi.mocked(draftRequestsByKey).mockResolvedValue({} as any)
  })

  it('401s without a session (passive)', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null as any)
    expect((await GET(req())).status).toBe(401)
    expect(authenticateAdmin).toHaveBeenCalledWith(expect.anything(), { passive: true })
  })

  it('400s on an unknown type', async () => {
    expect((await GET(req('?type=product,nope'))).status).toBe(400)
    expect(listDrafts).not.toHaveBeenCalled()
  })

  it('limits the types to those the caller can read', async () => {
    vi.mocked(hasScope).mockImplementation(((_r: string, _s: string[], scope: string) => scope === 'brands:read') as any)
    const j = await (await GET(req())).json()
    expect(j.types).toEqual(['brand'])
    expect(j.typeOptions).toEqual([{ value: 'brand', label: 'Brand' }])
    expect(vi.mocked(listDrafts).mock.calls[0][1]).toMatchObject({ scope: 'mine', adminId: 'a1', types: ['brand'], limit: 50, offset: 0 })
  })

  it('passes scope, page and sort through', async () => {
    vi.mocked(isDraftListSort).mockReturnValue(true as any)
    await GET(req('?scope=all&page=3&sort=updated&dir=asc&type=product'))
    expect(vi.mocked(listDrafts).mock.calls[0][1]).toMatchObject({ scope: 'all', offset: 100, types: ['product'], sort: { key: 'updated', dir: 'asc' } })
    await GET(req('?scope=unclaimed&page=zzz'))
    expect(vi.mocked(listDrafts).mock.calls[1][1]).toMatchObject({ scope: 'unclaimed', offset: 0 })
  })

  it('computes the per-row permissions for an unclaimed draft', async () => {
    const j = await (await GET(req())).json()
    expect(j.items[0]).toMatchObject({ typeLabel: 'Product', viewers: 2, isMine: false, canEdit: true, canClaim: true, canTakeOver: false, canDiscard: true })
  })

  it('blocks edit and claim on a draft held by someone else, but lets an owner take over', async () => {
    vi.mocked(listDrafts).mockResolvedValue({ rows: [row({ lock: { ownerId: 'a2', ownerCanEdit: true } })], total: 1 } as any)
    let it0 = (await (await GET(req())).json()).items[0]
    expect(it0).toMatchObject({ canEdit: false, canClaim: false, canTakeOver: false, canDiscard: false })
    vi.mocked(isPlatformOwner).mockReturnValue(true)
    it0 = (await (await GET(req())).json()).items[0]
    expect(it0).toMatchObject({ canTakeOver: true, canDiscard: true })
  })

  it('lets the holder edit and discard their own draft', async () => {
    vi.mocked(listDrafts).mockResolvedValue({ rows: [row({ lock: { ownerId: 'a1', ownerCanEdit: true } })], total: 1 } as any)
    expect((await (await GET(req())).json()).items[0]).toMatchObject({ isMine: true, canEdit: true, canClaim: false, canDiscard: true })
  })

  it('reads the every scope and says how each row is published', async () => {
    vi.mocked(listDrafts).mockResolvedValue({
      rows: [row({ ref: 'ent-1' }), row({ resourceId: 'p2', ref: 'ent-2', lock: { ownerId: 'a2', ownerCanEdit: true } }), row({ resourceType: 'brand', resourceId: 'b1', ref: 'b1' })],
      total: 3,
    } as any)
    const j = await (await GET(req('?scope=every'))).json()
    expect(vi.mocked(listDrafts).mock.calls[0][1]).toMatchObject({ scope: 'every' })
    expect(j.items[0]).toMatchObject({ publish: { path: '/api/admin/products/ent-1/publish?draft=p1', method: 'POST' }, canPublish: true })
    // Held by someone else: the target is known, publishing is not allowed.
    expect(j.items[1]).toMatchObject({ canPublish: false })
    expect(j.items[2].publish).toMatchObject({ path: '/api/admin/brands/b1', method: 'PATCH' })
    vi.mocked(hasScope).mockImplementation(((_r: string, _s: string[], scope: string) => scope.endsWith(':read')) as any)
    expect((await (await GET(req('?scope=every'))).json()).items[0].canPublish).toBe(false)
  })

  it('an order waiting for its invoice is listed with nothing to claim, take over, discard or publish, even for an owner', async () => {
    vi.mocked(isPlatformOwner).mockReturnValue(true)
    vi.mocked(listDrafts).mockResolvedValue({ rows: [row({ resourceType: 'invoice', resourceId: 'o1', ref: 'finalise' }), row({ resourceType: 'invoice', resourceId: 'o2', ref: null })], total: 2 } as any)
    const j = await (await GET(req('?scope=every&type=invoice'))).json()
    expect(j.items[0]).toMatchObject({ typeLabel: 'Invoice', isMine: false, canEdit: false, canClaim: false, canTakeOver: false, canDiscard: false, publish: null, canPublish: false })
    // A real invoice draft keeps its lock actions.
    expect(j.items[1]).toMatchObject({ canClaim: true, canDiscard: true })
  })

  it('carries each drafts requests, defaulting to none', async () => {
    vi.mocked(listDrafts).mockResolvedValue({ rows: [row(), row({ resourceId: 'p2' })], total: 2 } as any)
    const requests = { incoming: [{ id: 'r1' }], mine: null }
    vi.mocked(draftRequestsByKey).mockResolvedValue({ 'product:p1': requests } as any)
    const j = await (await GET(req())).json()
    expect(j.items[0].requests).toEqual(requests)
    expect(j.items[1].requests).toEqual({ incoming: [], mine: null })
    expect(draftRequestsByKey).toHaveBeenCalledWith('a1', [{ type: 'product', id: 'p1' }, { type: 'product', id: 'p2' }])
  })

  it('propagates a store failure', async () => {
    vi.mocked(listDrafts).mockRejectedValue(new Error('db'))
    await expect(GET(req())).rejects.toThrow('db')
  })
})
