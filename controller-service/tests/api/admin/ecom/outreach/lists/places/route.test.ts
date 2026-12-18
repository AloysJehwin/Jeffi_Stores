import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ provider: vi.fn(), preview: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: vi.fn() }))
vi.mock('@/lib/billing/fx', () => ({ loadUsdInr: vi.fn(async () => ({ rate: 84 })) }))
vi.mock('@controller/lib/outreach/places/client', async orig => ({ ...(await orig<object>()), placesProvider: m.provider }))
vi.mock('@controller/lib/outreach/places/leads', () => ({ previewSearch: m.preview }))

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/outreach/lists/places/route'
import { PlacesError } from '@controller/lib/outreach/places/client'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const url = 'http://localhost/api/admin/ecom/outreach/lists/places'
const json = (body: unknown) => new NextRequest(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const good = { query: 'hardware store', area: 'Raipur', maxResults: 20 }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.provider.mockResolvedValue({ enabled: true, env: 'GOOGLE_PLACES_API_KEY', key: 'secret-key' })
  m.preview.mockResolvedValue({ searchId: 's1', rows: [] })
})

describe('GET /api/admin/ecom/outreach/lists/places', () => {
  it('needs outreach read and returns the settings without the key', async () => {
    const res = await GET(new NextRequest(url))
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'ecom_outreach:read')
    const body = await res.json()
    expect(body).toEqual({ enabled: true, configured: true, env: 'GOOGLE_PLACES_API_KEY', usdInr: 84, pricePer1000Usd: 35, maxResults: 60, pageSize: 20, cacheDays: 30, previewHours: 24 })
    expect(JSON.stringify(body)).not.toContain('secret-key')
  })

  it('says when the key is not set', async () => {
    m.provider.mockResolvedValue({ enabled: true, env: 'GOOGLE_PLACES_API_KEY', key: null })
    expect((await (await GET(new NextRequest(url))).json()).configured).toBe(false)
  })

  it('401 / 403 gates', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(new NextRequest(url))).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await GET(new NextRequest(url))).status).toBe(403)
    expect(m.provider).not.toHaveBeenCalled()
  })
})

describe('POST /api/admin/ecom/outreach/lists/places', () => {
  it('needs outreach write; a read-only admin cannot run a billed search', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await POST(json(good))).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'ecom_outreach:write')
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await POST(json(good))).status).toBe(403)
    expect(m.preview).not.toHaveBeenCalled()
  })

  it('runs the search for the default program', async () => {
    const res = await POST(json(good))
    expect(res.status).toBe(200)
    expect(m.preview).toHaveBeenCalledWith({ program: 'showcase-offer', ...good, actor: { id: 'a1', label: 'admin:a1' } })
    expect(await res.json()).toEqual({ searchId: 's1', rows: [] })
  })

  it.each([
    ['a missing area', { query: 'tailor', maxResults: 20 }],
    ['a one-letter query', { ...good, query: 'x' }],
    ['a link', { ...good, query: 'see https://maps.google.com' }],
    ['markup', { ...good, area: '<b>Raipur</b>' }],
    ['too many results', { ...good, maxResults: 61 }],
    ['no results', { ...good, maxResults: 0 }],
    ['a fractional cap', { ...good, maxResults: 2.5 }],
  ])('400s %s', async (_why, body) => {
    expect((await POST(json(body))).status).toBe(400)
    expect(m.preview).not.toHaveBeenCalled()
  })

  it('400s a body that is not JSON and 404s an unknown program', async () => {
    expect((await POST(new NextRequest(url, { method: 'POST', body: 'nope' }))).status).toBe(400)
    expect((await POST(json({ ...good, program: 'nope' }))).status).toBe(404)
    expect(m.preview).not.toHaveBeenCalled()
  })

  it('passes a PlacesError status through and 500s anything else', async () => {
    m.preview.mockRejectedValueOnce(new PlacesError('Google Places is switched off in Providers › Registry.', 409))
    const off = await POST(json(good))
    expect(off.status).toBe(409)
    expect((await off.json()).error).toMatch(/switched off/)
    m.preview.mockRejectedValueOnce(new PlacesError('quota', 429))
    expect((await POST(json(good))).status).toBe(429)
    m.preview.mockRejectedValueOnce(new Error('db down'))
    expect((await POST(json(good))).status).toBe(500)
  })
})
