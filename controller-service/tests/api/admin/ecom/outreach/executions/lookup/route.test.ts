import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ search: vi.fn(), resolve: vi.fn(), owners: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/owner-support/store', () => ({ searchTenants: m.search }))
vi.mock('@controller/lib/outreach/owners/contacts', () => ({
  resolveTenantRef: m.resolve,
  listStoreOwners: m.owners,
  OWNER_REFUSAL_TEXT: { tenant_not_found: 'No store matches that name, slug or id', tenant_ambiguous: 'More than one store has that name; pick it from the list or give its id' },
}))

import { GET } from '@controller/app/api/(admin)/admin/ecom/outreach/executions/lookup/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const req = (qs: string) => new NextRequest(`http://localhost/x?${qs}`)
const T = { id: '11111111-1111-4111-8111-111111111111', slug: 'nova', name: 'Nova Store' }
const OWNERS = [{ id: 'o1', name: 'Asha', email: 'a@x.in', phoneLast4: '3210', phoneVerified: true }]

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.search.mockResolvedValue([{ id: T.id, slug: 'nova', name: 'Nova Store', status: 'active', ownerEmail: 'a@x.in' }])
  m.resolve.mockResolvedValue({ ok: true, tenant: T })
  m.owners.mockResolvedValue(OWNERS)
})

describe('GET /executions/lookup', () => {
  it('searches stores with the trimmed, capped query under :read', async () => {
    const r = await GET(req('kind=store&q=%20nova%20'))
    expect(r.status).toBe(200)
    expect((await r.json()).stores).toHaveLength(1)
    expect(m.search).toHaveBeenLastCalledWith('nova', 8)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
    await GET(req(`kind=store&q=${'x'.repeat(200)}`))
    expect(m.search).toHaveBeenLastCalledWith('x'.repeat(80), 8)
    await GET(req('kind=store'))
    expect(m.search).toHaveBeenLastCalledWith('', 8)
  })

  it('lists the owners of a store resolved by id, slug or name', async () => {
    const r = await GET(req('kind=owner&tenant=Nova%20Store'))
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ store: T, owners: OWNERS })
    expect(m.resolve).toHaveBeenCalledWith('Nova Store')
    expect(m.owners).toHaveBeenCalledWith(T.id)
  })

  it('404s with the refusal text for an unknown or ambiguous store', async () => {
    m.resolve.mockResolvedValueOnce({ ok: false, reason: 'tenant_not_found' })
    const a = await GET(req('kind=owner&tenant=zzz'))
    expect(a.status).toBe(404)
    expect((await a.json()).error).toBe('No store matches that name, slug or id')
    m.resolve.mockResolvedValueOnce({ ok: false, reason: 'tenant_ambiguous' })
    const b = await GET(req('kind=owner&tenant=Nova'))
    expect(b.status).toBe(404)
    expect((await b.json()).error).toContain('More than one store')
    expect(m.owners).not.toHaveBeenCalled()
  })

  it('400s without a store, and for an unknown kind', async () => {
    expect((await GET(req('kind=owner'))).status).toBe(400)
    expect((await GET(req('kind=owner&tenant=%20%20'))).status).toBe(400)
    const r = await GET(req('kind=nope'))
    expect(r.status).toBe(400)
    expect((await r.json()).error).toBe('Unknown lookup')
    expect((await GET(req(''))).status).toBe(400)
  })

  it('passes the guard refusal through, and 500s on a failure', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(req('kind=store'))).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await GET(req('kind=store'))).status).toBe(403)
    vi.mocked(isPlatformAdmin).mockReturnValue(true)
    m.search.mockRejectedValueOnce(new Error('boom'))
    expect((await GET(req('kind=store'))).status).toBe(500)
  })
})
