import { describe, it, expect, vi, beforeEach } from 'vitest'

// A Showcase joins its owner's workspace only when it is the same business; another business gets its own (its own
// name, tax details, wallet and invoices). A site that has one keeps it.

const m = vi.hoisted(() => ({ query: vi.fn(), createTenant: vi.fn(), linkOwnerTenant: vi.fn() }))
vi.mock('@/lib/tenant-registry/shared', () => ({ controlPlanePool: () => ({ query: m.query }) }))
vi.mock('@/lib/tenant-registry/tenants', () => ({ createTenant: m.createTenant, slugFromName: (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') }))
vi.mock('@/lib/tenant-registry/owners', () => ({ linkOwnerTenant: m.linkOwnerTenant }))

import { businessWorkspace, ensureShowcaseWorkspace } from '@/lib/showcase/workspace'

const site = (name: string, tenantId: string | null = null) => ({ id: 'site-1', ownerId: 'owner-1', slug: 'sweet', tenantId, business: { name } })
const lookups = () => m.query.mock.calls.filter(c => /FROM owner_tenants/.test(c[0]))

beforeEach(() => {
  vi.clearAllMocks()
  m.query.mockResolvedValue({ rows: [], rowCount: 1 })
  m.createTenant.mockResolvedValue({ ok: true, tenantId: 'new-1' })
})

describe('the workspace of a Showcase', () => {
  it('is the owner’s workspace of the same business, by its legal, trade or display name', async () => {
    m.query.mockResolvedValueOnce({ rows: [{ id: 'store-1' }] })
    expect(await ensureShowcaseWorkspace(site('  Lens & Light '))).toBe('store-1')
    const [sql, args] = lookups()[0]
    expect(args).toEqual(['owner-1', 'lens & light'])
    expect(sql).toMatch(/t\.status = 'active'/)
    expect(sql).toMatch(/\$2 IN \(lower\(btrim\(k\.business_name\)\), lower\(btrim\(k\.trade_name\)\), lower\(btrim\(t\.display_name\)\)\)/)
    expect(m.createTenant).not.toHaveBeenCalled()
  })

  it('is a new one of its own for another business', async () => {
    expect(await ensureShowcaseWorkspace(site('Sweet Spot'))).toBe('new-1')
    expect(m.createTenant).toHaveBeenCalledWith({ slug: 'sweet-spot', displayName: 'Sweet Spot', planSlug: 'services', status: 'active', serviceTypes: ['showcase'] })
    expect(m.linkOwnerTenant).toHaveBeenCalledWith('owner-1', 'new-1')
    expect(m.query.mock.calls.some(c => /UPDATE showcase_sites SET tenant_id/.test(c[0]) && c[1][1] === 'new-1')).toBe(true)
  })

  it('stays the one a site has, and is none for a site without a name', async () => {
    expect(await ensureShowcaseWorkspace(site('Sweet Spot', 'store-9'))).toBe('store-9')
    expect(m.query).not.toHaveBeenCalled()
    expect(await businessWorkspace('owner-1', '  ')).toBeNull()
    expect(m.query).not.toHaveBeenCalled()
  })
})
