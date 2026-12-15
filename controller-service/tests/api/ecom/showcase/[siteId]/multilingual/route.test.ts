// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

// A Showcase site's Multilingual add-on API: only the site's owner; it goes on the subscription only while autopay runs.

const { getOwnedShowcase, addLine, removeLine, multilingualState, ownerApi } = vi.hoisted(() => ({
  getOwnedShowcase: vi.fn(), addLine: vi.fn(), removeLine: vi.fn(), multilingualState: vi.fn(), ownerApi: vi.fn(),
}))

vi.mock('@controller/lib/ecom/owner-api', () => ({ ownerApi }))
vi.mock('@/lib/showcase/store', () => ({ getOwnedShowcase }))
vi.mock('@controller/lib/billing/subscription', () => ({ addLine, removeLine }))
vi.mock('@controller/lib/showcase/billing', () => ({ showcaseWalletTenant: async () => 't-1' }))
vi.mock('@controller/lib/ecom/multilingual-state', () => ({ multilingualState }))
vi.mock('@/lib/i18n/api-text', () => ({ controllerApi: async (k: string) => k }))

import { GET, POST } from '@controller/app/api/(ecom)/ecom/showcase/[siteId]/multilingual/route'

const SITE_ID = '6f1e2d3c-4b5a-4968-8776-655443322110'
const SITE = { id: SITE_ID, tenantId: 't-1', ownerId: 'o-1', status: 'live' }
const params = (siteId: string) => ({ params: Promise.resolve({ siteId }) })
const url = `https://ecom.jeffistores.in/api/ecom/showcase/${SITE_ID}/multilingual`
const post = (body: unknown, siteId = SITE_ID) => POST(new NextRequest(url, { method: 'POST', body: JSON.stringify(body) }), params(siteId))

describe('/api/ecom/showcase/[siteId]/multilingual', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ownerApi.mockResolvedValue({ owner: { id: 'o-1', email: 'a@b.in', name: 'A' }, tenant: { id: 't-1' }, tenants: [] })
    getOwnedShowcase.mockResolvedValue(SITE)
    multilingualState.mockResolvedValue({ priceInr: 99, canAdd: true, active: false, lineStatus: null })
  })

  it('answers the caller check as is', async () => {
    ownerApi.mockResolvedValueOnce(NextResponse.json({ error: 'Not signed in' }, { status: 401 }))
    expect((await GET(new NextRequest(url), params(SITE_ID))).status).toBe(401)
  })

  it('404s a site that is not the owner\'s, and a malformed id', async () => {
    getOwnedShowcase.mockResolvedValueOnce(null)
    expect((await GET(new NextRequest(url), params(SITE_ID))).status).toBe(404)
    expect((await post({ action: 'add' }, 'nope')).status).toBe(404)
  })

  it('refuses to add without autopay running, or on a draft', async () => {
    multilingualState.mockResolvedValueOnce({ canAdd: false })
    expect((await post({ action: 'add' })).status).toBe(409)
    getOwnedShowcase.mockResolvedValueOnce({ ...SITE, status: 'draft' })
    expect((await post({ action: 'add' })).status).toBe(409)
    expect(addLine).not.toHaveBeenCalled()
  })

  it('adds a per-site line and passes on the checkout to approve', async () => {
    addLine.mockResolvedValue({ status: 'checkout', checkoutUrl: 'https://rzp.io/x' })
    const res = await post({ action: 'add' })
    expect(addLine).toHaveBeenCalledWith('t-1', { kind: 'showcase_multilingual', ref: SITE_ID }, { email: 'a@b.in', name: 'A' })
    expect((await res.json()).checkoutUrl).toBe('https://rzp.io/x')
  })

  it('removes the line at the end of the paid cycle', async () => {
    removeLine.mockResolvedValue({ status: 'scheduled' })
    expect((await post({ action: 'remove' })).status).toBe(200)
    expect(removeLine).toHaveBeenCalledWith('t-1', { kind: 'showcase_multilingual', ref: SITE_ID }, expect.anything())
  })

  it('rejects an unknown action', async () => {
    expect((await post({ action: 'x' })).status).toBe(400)
  })
})
