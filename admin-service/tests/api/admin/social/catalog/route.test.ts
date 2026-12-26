import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: vi.fn() }))
vi.mock('@/lib/social/catalog', () => {
  class CatalogError extends Error {
    constructor(m: string, public status = 502, public code?: string) {
      super(m)
    }
  }
  return {
    CatalogError,
    catalogAccess: vi.fn(),
    catalogSummary: vi.fn(),
    deleteCatalogItem: vi.fn(),
    lacksCatalogScope: (a: any) => !!a.scopes && !a.scopes.includes('catalog_management'),
    listCatalogItems: vi.fn(),
    listCatalogs: vi.fn(),
    listSyncableProducts: vi.fn(),
    saveCatalog: vi.fn(),
    savedCatalog: vi.fn(),
    syncProducts: vi.fn(),
  }
})

import { GET, POST } from '@admin/app/api/(admin)/admin/social/catalog/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import * as cat from '@/lib/social/catalog'

const get = (qs = '') => new NextRequest(`http://localhost/api/admin/social/catalog${qs}`)
const post = (body: unknown) => new NextRequest('http://localhost/api/admin/social/catalog', { method: 'POST', body: JSON.stringify(body) })
const ok = { pageId: 'p1', token: 'tok', scopes: ['catalog_management'] }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
  vi.mocked(resolveTenantId).mockResolvedValue('t1')
  vi.mocked(cat.catalogAccess).mockResolvedValue(ok as any)
})

describe('GET', () => {
  it('requires social:read', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({}, { status: 403 }))
    expect((await GET(get())).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'social:read')
  })
  it('reports not connected and reconnect states', async () => {
    vi.mocked(cat.catalogAccess).mockResolvedValueOnce(null)
    expect((await (await GET(get())).json()).state).toBe('not_connected')
    vi.mocked(cat.catalogAccess).mockResolvedValueOnce({ ...ok, scopes: ['x'] } as any)
    expect((await (await GET(get())).json()).state).toBe('reconnect')
  })
  it('returns catalogs, selection, summary and items', async () => {
    vi.mocked(cat.savedCatalog).mockResolvedValue({ id: 'c1', name: 'One' })
    vi.mocked(cat.listCatalogs).mockResolvedValue([{ id: 'c1', name: 'One' }])
    vi.mocked(cat.catalogSummary).mockResolvedValue({ id: 'c1', name: 'One', productCount: 3 })
    vi.mocked(cat.listCatalogItems).mockResolvedValue([])
    const j = await (await GET(get())).json()
    expect(j).toMatchObject({ state: 'ready', selected: { id: 'c1' }, summary: { productCount: 3 }, items: [] })
  })
  it('maps a Meta permission error to reconnect', async () => {
    vi.mocked(cat.savedCatalog).mockResolvedValue(null)
    vi.mocked(cat.listCatalogs).mockRejectedValue(new (cat.CatalogError as any)('perm', 403, 'permission'))
    expect((await (await GET(get())).json()).state).toBe('reconnect')
  })
  it('lists store products for the picker', async () => {
    vi.mocked(cat.listSyncableProducts).mockResolvedValue([{ id: 'p', name: 'P', sku: 'S' }])
    expect((await (await GET(get('?products=1'))).json()).products).toHaveLength(1)
  })
})

describe('POST', () => {
  it('requires social:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({}, { status: 403 }))
    expect((await POST(post({}))).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'social:write')
  })
  it('blocks without catalog scope', async () => {
    vi.mocked(cat.catalogAccess).mockResolvedValue({ ...ok, scopes: [] } as any)
    expect((await POST(post({ action: 'sync' }))).status).toBe(403)
  })
  it('selects a known catalog only', async () => {
    vi.mocked(cat.listCatalogs).mockResolvedValue([{ id: 'c1', name: 'One' }])
    expect((await POST(post({ action: 'select', catalogId: 'zz' }))).status).toBe(400)
    expect((await POST(post({ action: 'select', catalogId: 'c1' }))).status).toBe(200)
    expect(cat.saveCatalog).toHaveBeenCalledWith({ id: 'c1', name: 'One' })
  })
  it('needs a selected catalog for sync and delete', async () => {
    vi.mocked(cat.savedCatalog).mockResolvedValue(null)
    expect((await POST(post({ action: 'sync' }))).status).toBe(400)
  })
  it('syncs and deletes', async () => {
    vi.mocked(cat.savedCatalog).mockResolvedValue({ id: 'c1', name: 'One' })
    vi.mocked(cat.syncProducts).mockResolvedValue({ sent: 2, removed: 0, handles: ['h'] })
    vi.mocked(cat.deleteCatalogItem).mockResolvedValue({ sent: 1, handles: [] })
    expect((await (await POST(post({ action: 'sync', productIds: ['a'] }))).json()).sent).toBe(2)
    expect(cat.syncProducts).toHaveBeenCalledWith('c1', 'tok', ['a'])
    expect((await POST(post({ action: 'delete' }))).status).toBe(400)
    expect((await POST(post({ action: 'delete', retailerId: 'S' }))).status).toBe(200)
    expect(cat.deleteCatalogItem).toHaveBeenCalledWith('c1', 'tok', 'S')
    expect((await POST(post({ action: 'nope' }))).status).toBe(400)
  })
  it('syncs 500 picked products at most in one call', async () => {
    vi.mocked(cat.savedCatalog).mockResolvedValue({ id: 'c1', name: 'One' })
    vi.mocked(cat.syncProducts).mockResolvedValue({ sent: 0, removed: 0, handles: [] })
    await POST(post({ action: 'sync', productIds: Array.from({ length: 501 }, (_, i) => `p${i}`) }))
    expect(vi.mocked(cat.syncProducts).mock.calls[0][2]).toHaveLength(500)
  })
  it('surfaces Graph failures', async () => {
    vi.mocked(cat.savedCatalog).mockResolvedValue({ id: 'c1', name: 'One' })
    vi.mocked(cat.syncProducts).mockRejectedValue(new (cat.CatalogError as any)('Meta: bad', 502))
    expect((await POST(post({ action: 'sync' }))).status).toBe(502)
  })
})
