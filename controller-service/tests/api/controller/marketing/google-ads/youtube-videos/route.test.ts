import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@/lib/google-ads/youtube-videos', () => ({ videosForAds: vi.fn(async () => ({ connected: true, videos: [{ id: 'dQw4w9WgXcQ' }] })) }))

import { GET } from '@controller/app/api/(controller)/controller/marketing/google-ads/youtube-videos/route'
import { requireController } from '@/lib/controller-auth/gate'
import { ECOM_SOCIAL_OWNER } from '@/lib/social/owner-id'
import { videosForAds } from '@/lib/google-ads/youtube-videos'

const get = () => GET(new NextRequest('http://localhost/api/controller/marketing/google-ads/youtube-videos'))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1' } as any)
})

describe('marketing/google-ads/youtube-videos', () => {
  it('needs marketing:read', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await get()).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
    expect(videosForAds).not.toHaveBeenCalled()
  })

  it("reads the ecom owner's channel", async () => {
    const body = await (await get()).json()
    expect(body.videos).toEqual([{ id: 'dQw4w9WgXcQ' }])
    expect(videosForAds).toHaveBeenCalledWith(ECOM_SOCIAL_OWNER)
  })

  it('answers 500 JSON on failure', async () => {
    vi.mocked(videosForAds).mockRejectedValue(new Error('boom'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await get()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: expect.any(String) })
  })
})
