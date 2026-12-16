import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@/lib/ai/media', () => ({ generateImage: vi.fn() }))

import { POST } from '@controller/app/api/(controller)/controller/marketing/ai/image/route'
import { requireController } from '@/lib/controller-auth/gate'
import { generateImage } from '@/lib/ai/media'
import { AiWalletError } from '@/lib/ai/billing'

const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/controller/marketing/ai/image', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1', email: 'm@jeffi.test' } as any)
  vi.mocked(generateImage).mockResolvedValue({ images: [{ url: 'https://cdn.test/a.webp', width: 1216, height: 640 }], usageId: 'u', priceInr: 3, provider: 'p', model: 'm' } as any)
})

describe('marketing/ai/image', () => {
  it('needs marketing:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await post({ feature: 'ads_image', prompt: 'a shop owner' })).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(generateImage).not.toHaveBeenCalled()
  })

  it('generates an ad image outside the store gallery', async () => {
    const res = await post({ feature: 'meta_ads_image', prompt: 'a shop owner', width: 1024, height: 1280, n: 2 })
    expect(res.status).toBe(200)
    expect((await res.json()).images[0].url).toBe('https://cdn.test/a.webp')
    expect(generateImage).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'meta_ads_image', prompt: 'a shop owner', n: 2, actor: 'm@jeffi.test', ref: 'ecom:meta_ads_image', skipGallery: true })
    )
  })

  it('refuses other features and a short prompt', async () => {
    expect((await post({ feature: 'product_image', prompt: 'a shop owner' })).status).toBe(400)
    expect((await post({ feature: 'ads_image', prompt: 'ab' })).status).toBe(400)
    expect(generateImage).not.toHaveBeenCalled()
  })

  it('passes a wallet refusal through as 402', async () => {
    vi.mocked(generateImage).mockRejectedValue(new AiWalletError('Insufficient wallet balance', 1, 3))
    expect((await post({ feature: 'ads_image', prompt: 'a shop owner' })).status).toBe(402)
  })
})
