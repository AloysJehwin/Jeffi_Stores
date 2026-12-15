import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@/lib/meta-ads/campaigns', () => ({ searchGeo: vi.fn(async () => [{ key: 'IN', name: 'India', type: 'country' }]) }))

import { GET } from '@controller/app/api/(controller)/controller/marketing/meta-ads/geo/route'
import { requireController } from '@/lib/controller-auth/gate'
import { searchGeo } from '@/lib/meta-ads/campaigns'
import { ECOM_SOCIAL_OWNER } from '@/lib/social/owner-id'

const get = (qs: string) => GET(new NextRequest(`http://localhost/api/controller/marketing/meta-ads/geo${qs}`))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1', email: 'a@x.in' } as any)
})

describe('marketing/meta-ads/geo', () => {
  it('needs marketing:read', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await get('?q=indi')).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
  })

  it('searches on ecom\'s account, and not for a one-letter query', async () => {
    expect((await (await get('?q=indi')).json()).options).toHaveLength(1)
    expect(searchGeo).toHaveBeenCalledWith('indi', ECOM_SOCIAL_OWNER)
    expect((await (await get('?q=i')).json()).options).toEqual([])
    expect(searchGeo).toHaveBeenCalledTimes(1)
  })
})
