import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const { mockStudioOwner, mockOwned, mockPrice, mockMake } = vi.hoisted(() => ({ mockStudioOwner: vi.fn(), mockOwned: vi.fn(), mockPrice: vi.fn(), mockMake: vi.fn() }))

vi.mock('@controller/lib/site-studio/http', () => ({
  studioOwner: mockStudioOwner,
  readJson: (r: Request) => r.json().catch(() => null),
  fail: (error: string, status = 400, extra: object = {}) => NextResponse.json({ error, ...extra }, { status }),
}))
vi.mock('@controller/lib/showcase-builder/site', () => ({ ownedShowcase: mockOwned }))
vi.mock('@controller/lib/showcase-builder/pictures', () => ({ picturePrice: mockPrice, makePicture: mockMake }))

import { GET, POST } from '@controller/app/api/(ecom)/ecom/onboard/showcase/pictures/generate/route'

const URL_ = 'https://ecom.jeffistores.in/api/ecom/onboard/showcase/pictures/generate'
const post = (body: unknown) => POST(new NextRequest(URL_, { method: 'POST', body: JSON.stringify(body) }))
const site = { id: 's-1' }

describe('/api/ecom/onboard/showcase/pictures/generate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockStudioOwner.mockResolvedValue({ id: 'o-1' })
    mockOwned.mockResolvedValue(site)
  })

  it('returns the 401 for a signed-out caller', async () => {
    mockStudioOwner.mockImplementation(async () => NextResponse.json({ error: 'Not signed in' }, { status: 401 }))
    expect((await GET(new NextRequest(`${URL_}?siteId=s-1`))).status).toBe(401)
    expect((await post({ siteId: 's-1', words: 'a cake', priceInr: 20 })).status).toBe(401)
    expect(mockMake).not.toHaveBeenCalled()
  })

  it('404s a site that is not the owner’s', async () => {
    mockOwned.mockResolvedValue(null)
    expect((await GET(new NextRequest(`${URL_}?siteId=other`))).status).toBe(404)
    expect((await post({ siteId: 'other', words: 'a cake', priceInr: 20 })).status).toBe(404)
    expect(mockMake).not.toHaveBeenCalled()
  })

  it('gives the price and what the wallet covers', async () => {
    mockPrice.mockResolvedValue({ priceInr: 20, topUpUrl: '/dashboard/wallet', canPay: true, balanceInr: 90 })
    expect(await (await GET(new NextRequest(`${URL_}?siteId=s-1`))).json()).toMatchObject({ priceInr: 20, canPay: true })
  })

  it('makes the picture from the words, with the price the owner saw', async () => {
    mockMake.mockResolvedValue({ ok: true, url: 'https://cdn.test/a.webp', alt: 'a cake', chargedInr: 20 })
    expect((await post({ siteId: 's-1', words: ' a ', priceInr: 20 })).status).toBe(400)
    const res = await post({ siteId: 's-1', words: ' a  cake ', shape: 'square', priceInr: 20 })
    expect(await res.json()).toEqual({ url: 'https://cdn.test/a.webp', alt: 'a cake', chargedInr: 20 })
    expect(mockMake).toHaveBeenCalledWith(site, 'a cake', 'square', 20)
  })

  it('takes the price with its currency, and answers what was charged in it', async () => {
    const charged = { amount: 0.25, currency: 'USD', text: '$0.25' }
    mockMake.mockResolvedValue({ ok: true, url: 'https://cdn.test/a.webp', alt: 'a cake', charged })
    const res = await post({ siteId: 's-1', words: 'a cake', shape: 'square', price: { amount: 0.25, currency: 'USD' } })
    expect(await res.json()).toEqual({ url: 'https://cdn.test/a.webp', alt: 'a cake', charged })
    expect(mockMake).toHaveBeenCalledWith(site, 'a cake', 'square', { amount: 0.25, currency: 'USD' })
  })

  it('passes a refusal on with its reason', async () => {
    mockMake.mockResolvedValue({ ok: false, status: 402, code: 'wallet_low', extra: { neededInr: 12 } })
    const res = await post({ siteId: 's-1', words: 'a cake', priceInr: 20 })
    expect(res.status).toBe(402)
    expect(await res.json()).toMatchObject({ code: 'wallet_low', neededInr: 12 })
  })
})
