import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/social/owner', () => ({ socialOwner: vi.fn() }))
vi.mock('@/lib/google-ads/youtube-videos', () => ({ videosForAds: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/google-ads/youtube-videos/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { socialOwner } from '@/lib/social/owner'
import { videosForAds } from '@/lib/google-ads/youtube-videos'

const ADMIN = { adminId: 'a1', email: 'a@x.in', role: 'administrator', scopes: [] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'denied' }, { status }) as any)
const get = () => GET(new NextRequest('http://localhost/api/admin/google-ads/youtube-videos'))

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue(ADMIN as any)
  vi.mocked(socialOwner).mockResolvedValue('tenant-1')
  vi.mocked(videosForAds).mockResolvedValue({ connected: true, channel: 'My channel', videos: [] } as any)
})

describe('GET /api/admin/google-ads/youtube-videos', () => {
  it.each([401, 403])('passes a %i from the scope gate through', async status => {
    deny(status)
    const res = await get()
    expect(res.status).toBe(status)
    expect(videosForAds).not.toHaveBeenCalled()
  })

  it('asks for the google_ads:read scope', async () => {
    await get()
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'google_ads:read')
  })

  it('passes the store owner to videosForAds', async () => {
    await get()
    expect(socialOwner).toHaveBeenCalledWith(ADMIN)
    expect(videosForAds).toHaveBeenCalledWith('tenant-1')
  })

  it('passes the ecom owner for a controller member', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue({ ...ADMIN, controller: true } as any)
    vi.mocked(socialOwner).mockResolvedValue('ecom')
    await get()
    expect(videosForAds).toHaveBeenCalledWith('ecom')
  })

  it('returns the channel videos as JSON', async () => {
    const body = { connected: true, channel: 'My channel', videos: [{ id: 'abcdefghijk', title: 'Hi' }] }
    vi.mocked(videosForAds).mockResolvedValue(body as any)
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(body)
  })

  it('500 with the error when loading fails', async () => {
    vi.mocked(videosForAds).mockRejectedValue(new Error('boom'))
    const res = await get()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'boom' })
  })
})
