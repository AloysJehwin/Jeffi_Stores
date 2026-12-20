import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const { mockStudioOwner, mockSearch, mockPick } = vi.hoisted(() => ({ mockStudioOwner: vi.fn(), mockSearch: vi.fn(), mockPick: vi.fn() }))

vi.mock('@controller/lib/site-studio/http', () => ({
  studioOwner: mockStudioOwner,
  readJson: (r: Request) => r.json().catch(() => null),
  fail: (error: string, status = 400) => NextResponse.json({ error }, { status }),
}))
vi.mock('@controller/lib/showcase-builder/pictures', () => ({ photoQuery: (v: unknown) => (typeof v === 'string' ? v.trim() : ''), searchPhotos: mockSearch, pickPhoto: mockPick }))

import { GET, POST } from '@controller/app/api/(ecom)/ecom/onboard/showcase/pictures/route'

const URL_ = 'https://ecom.jeffistores.in/api/ecom/onboard/showcase/pictures'
const get = (q: string) => GET(new NextRequest(`${URL_}?${q}`))
const post = (body: unknown) => POST(new NextRequest(URL_, { method: 'POST', body: JSON.stringify(body) }))

describe('/api/ecom/onboard/showcase/pictures', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockStudioOwner.mockResolvedValue({ id: 'o-1' })
  })

  it('returns the 401 for a signed-out caller', async () => {
    mockStudioOwner.mockImplementation(async () => NextResponse.json({ error: 'Not signed in' }, { status: 401 }))
    expect((await get('q=cake')).status).toBe(401)
    expect((await post({ q: 'cake', id: 'pexels:1' })).status).toBe(401)
    expect(mockSearch).not.toHaveBeenCalled()
    expect(mockPick).not.toHaveBeenCalled()
  })

  it('searches in the shape asked for', async () => {
    mockSearch.mockResolvedValue([{ id: 'pexels:1' }])
    const res = await get('q=chocolate brownie&shape=square')
    expect(await res.json()).toEqual({ photos: [{ id: 'pexels:1' }] })
    expect(mockSearch).toHaveBeenCalledWith('chocolate brownie', 'square')
  })

  it('400s an empty search, and tells a search that is down from one with no photos', async () => {
    expect((await get('q=')).status).toBe(400)
    mockSearch.mockResolvedValue(null)
    expect((await get('q=cake')).status).toBe(503)
    mockSearch.mockResolvedValue([])
    expect((await get('q=cake')).status).toBe(200)
  })

  it('copies the chosen photo, by its id and never by an address', async () => {
    mockPick.mockResolvedValue({ url: 'https://cdn.test/stock/pexels-1.webp', alt: 'Cake', credit: null })
    expect((await post({ q: 'cake', id: 'https://evil.test/a.jpg' })).status).toBe(400)
    expect(mockPick).not.toHaveBeenCalled()
    const res = await post({ q: 'cake', shape: 'nonsense', id: 'pexels:1' })
    expect((await res.json()).url).toBe('https://cdn.test/stock/pexels-1.webp')
    expect(mockPick).toHaveBeenCalledWith('cake', 'landscape', 'pexels:1')
  })

  it('404s a photo that has gone and 502s one that can’t be copied', async () => {
    mockPick.mockResolvedValue(null)
    expect((await post({ q: 'cake', id: 'pixabay:1' })).status).toBe(404)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockPick.mockRejectedValue(new Error('timeout'))
    expect((await post({ q: 'cake', id: 'pixabay:1' })).status).toBe(502)
  })
})
