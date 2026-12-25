import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const owner = vi.hoisted(() => ({ ownerApi: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/ecom/owner-api', () => owner)
const compute = vi.hoisted(() => ({ computeSpecEnabled: vi.fn(() => false) }))
vi.mock('@controller/lib/compute/catalog', () => compute)
const partners = vi.hoisted(() => ({ partnerForOwner: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/partners/queries', () => partners)
const search = vi.hoisted(() => ({ ecomComponentEntries: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/search/components', () => search)
const region = vi.hoisted(() => ({ readTenantRegion: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/region/tenant-region', () => region)

import { GET } from '@controller/app/api/(ecom)/ecom/search/anchors/route'

const get = () => GET(new NextRequest('http://localhost/api/ecom/search/anchors?tenant=acme&l=en'))

beforeEach(() => {
  vi.clearAllMocks()
  owner.ownerApi.mockResolvedValue({ owner: { id: 'o-1' }, tenant: { id: 't-1', slug: 'acme', service_types: ['store', 'messaging'] } })
  compute.computeSpecEnabled.mockReturnValue(false)
  partners.partnerForOwner.mockResolvedValue(null)
  region.readTenantRegion.mockResolvedValue({ isIndia: true })
  search.ecomComponentEntries.mockResolvedValue([{ id: 'component:/dashboard#c=a', kind: 'component', label: 'A', href: '/dashboard#c=a' }])
})

describe('GET /api/ecom/search/anchors', () => {
  it('passes the ownerApi refusal through', async () => {
    owner.ownerApi.mockResolvedValue(NextResponse.json({ error: 'Not signed in' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    expect(search.ecomComponentEntries).not.toHaveBeenCalled()
  })

  it("builds the store's entries from its services and the console's flags", async () => {
    compute.computeSpecEnabled.mockReturnValue(true)
    partners.partnerForOwner.mockResolvedValue({ id: 'p-1' })
    const res = await get()
    expect(res.status).toBe(200)
    expect((await res.json()).entries).toHaveLength(1)
    expect(search.ecomComponentEntries).toHaveBeenCalledWith(['store', 'messaging'], ['compute', 'partner'], true)
  })

  it('defaults a store without service types to the store service', async () => {
    owner.ownerApi.mockResolvedValue({ owner: { id: 'o-1' }, tenant: { id: 't-1', slug: 'acme' } })
    await get()
    expect(search.ecomComponentEntries).toHaveBeenCalledWith(['store'], [], true)
  })

  it("leaves out what only India's console shows for a store abroad", async () => {
    region.readTenantRegion.mockResolvedValue({ isIndia: false })
    await get()
    expect(region.readTenantRegion).toHaveBeenCalledWith('t-1')
    expect(search.ecomComponentEntries).toHaveBeenCalledWith(['store', 'messaging'], [], false)
  })

  it('answers an empty list when building fails', async () => {
    search.ecomComponentEntries.mockRejectedValue(new Error('boom'))
    const res = await get()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ entries: [] })
  })
})
