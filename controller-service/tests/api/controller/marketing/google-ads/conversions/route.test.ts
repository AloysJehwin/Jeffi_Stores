import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/marketing/google-ads/account', () => ({
  ecomAdsStatus: vi.fn(async () => ({ connected: true, writeMode: 'validate', dataManager: true })),
  ecomAdsClient: vi.fn(async () => ({ ads: { customerId: '1' } })),
}))
vi.mock('@controller/lib/marketing/google-ads/conversions', () => ({
  conversionQueueStats: vi.fn(async () => [{ action: 'ecom_signup', pending: 2 }]),
  conversionActionStatus: vi.fn(async () => [{ action: 'ecom_signup', present: false }]),
  setUpConversionActions: vi.fn(async () => ({ created: [], validated: ['ecom_signup'] })),
}))

import { GET, POST } from '@controller/app/api/(controller)/controller/marketing/google-ads/conversions/route'
import { requireController } from '@/lib/controller-auth/gate'
import { ecomAdsStatus } from '@controller/lib/marketing/google-ads/account'
import { conversionActionStatus, setUpConversionActions } from '@controller/lib/marketing/google-ads/conversions'

const url = 'http://localhost/api/controller/marketing/google-ads/conversions'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1', email: 'a@x.in' } as any)
})

describe('marketing/google-ads/conversions', () => {
  it('GET shows the queue and the actions under marketing:read', async () => {
    const body = await (await GET(new NextRequest(url))).json()
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
    expect(body.queue[0].pending).toBe(2)
    expect(body.actions[0].present).toBe(false)
  })

  it('GET skips Google when ecom is not connected', async () => {
    vi.mocked(ecomAdsStatus).mockResolvedValue({ connected: false, writeMode: 'validate', dataManager: null } as any)
    expect((await (await GET(new NextRequest(url))).json()).actions).toBeNull()
    expect(conversionActionStatus).not.toHaveBeenCalled()
  })

  it('POST needs marketing:write and sets up the actions as the member', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await POST(new NextRequest(url, { method: 'POST' }))).status).toBe(403)
    expect(setUpConversionActions).not.toHaveBeenCalled()
    vi.mocked(requireController).mockResolvedValue({ userId: 'u1', email: 'a@x.in' } as any)
    expect((await (await POST(new NextRequest(url, { method: 'POST' }))).json()).validated).toEqual(['ecom_signup'])
    expect(setUpConversionActions).toHaveBeenCalledWith({ adminId: 'u1', email: 'a@x.in' })
  })
})
