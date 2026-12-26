import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ rows: vi.fn(), suggest: vi.fn(), confirm: vi.fn(), creds: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/channels/route', () => ({ withPlan: vi.fn(async (admin: unknown) => admin) }))
vi.mock('@/lib/integrations/resolve', () => ({ resolveMarketplaceCreds: m.creds }))
vi.mock('@/lib/marketplace/ebay/kit', () => ({ ebayKitAdapter: () => ({ appClient: 'app-client' }) }))
vi.mock('@/lib/marketplace/ebay/categories', () => ({ categoriesToConfirm: m.rows, suggestFor: m.suggest, confirmCategory: m.confirm }))

import { GET, POST } from '@admin/app/api/(admin)/admin/marketplaces/ebay/categories/route'
import { requireAdminScope } from '@/lib/auth/jwt'

const URL = 'http://localhost/api/admin/marketplaces/ebay/categories'
const CAT = '0b6d9d3e-7c1e-4a0c-9d55-111111111111'
const post = (body: unknown) => new NextRequest(URL, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })

describe('marketplaces/ebay/categories', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
    m.creds.mockResolvedValue({ mode: 'live', fields: { sites: 'EBAY_US,EBAY_DE' } })
  })

  it('lists the store categories per site under ebay:read, and stops when eBay is not connected', async () => {
    m.rows.mockResolvedValue([{ site: 'EBAY_US' }])
    const r = await GET(new NextRequest(URL))
    expect(await r.json()).toEqual({ rows: [{ site: 'EBAY_US' }] })
    expect(vi.mocked(requireAdminScope).mock.calls[0][1]).toBe('ebay:read')
    expect(m.rows.mock.calls[0][0].map((s: any) => s.id)).toEqual(['EBAY_US', 'EBAY_DE'])
    m.creds.mockResolvedValue(null)
    expect((await GET(new NextRequest(URL))).status).toBe(409)
  })

  it("asks eBay for suggestions on a known site only, and says eBay's error in words", async () => {
    m.suggest.mockResolvedValue([{ id: '57991', name: 'Shirts', path: [] }])
    expect(await (await GET(new NextRequest(`${URL}?site=EBAY_DE&q=Cotton+shirt`))).json()).toEqual({ suggestions: [{ id: '57991', name: 'Shirts', path: [] }] })
    expect(m.suggest).toHaveBeenCalledWith('app-client', 'EBAY_DE', 'Cotton shirt')
    expect((await GET(new NextRequest(`${URL}?site=EBAY_IN&q=x`))).status).toBe(400)
    m.suggest.mockRejectedValue(new Error('eBay is busy; try again in a minute.'))
    const r = await GET(new NextRequest(`${URL}?site=EBAY_US&q=x`))
    expect(r.status).toBe(502)
    expect((await r.json()).error).toBe('eBay is busy; try again in a minute.')
  })

  it('keeps a confirmed choice under ebay:write and refuses what is not one of eBay\'s categories', async () => {
    m.confirm.mockResolvedValue({ ebayCategoryId: '57991' })
    const ok = await POST(post({ categoryId: CAT, site: 'EBAY_DE', ebayCategoryId: '57991', ebayCategoryName: 'Freizeithemden' }))
    expect(await ok.json()).toEqual({ choice: { ebayCategoryId: '57991' } })
    expect(vi.mocked(requireAdminScope).mock.calls[0][1]).toBe('ebay:write')
    expect(m.confirm).toHaveBeenCalledWith('app-client', { categoryId: CAT, site: 'EBAY_DE', ebayCategoryId: '57991', ebayCategoryName: 'Freizeithemden' })
    expect((await POST(post({ categoryId: CAT, site: 'EBAY_DE', ebayCategoryId: 'abc' }))).status).toBe(400)
    expect((await POST(post({ categoryId: CAT, site: 'EBAY_XX', ebayCategoryId: '1' }))).status).toBe(400)
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await POST(post({}))).status).toBe(403)
  })
})
