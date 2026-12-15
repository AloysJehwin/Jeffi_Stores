import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/marketing/google-ads/campaigns', async orig => ({ ...(await orig<any>()), ecomCampaignAction: vi.fn() }))
vi.mock('@controller/lib/marketing/google-ads/report', () => ({ clearEcomReportCache: vi.fn() }))

import { POST } from '@controller/app/api/(controller)/controller/marketing/google-ads/campaigns/[id]/route'
import { requireController } from '@/lib/controller-auth/gate'
import { EcomAdsInputError, ecomCampaignAction } from '@controller/lib/marketing/google-ads/campaigns'

const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/controller/marketing/google-ads/campaigns/42', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), {
    params: Promise.resolve({ id: '42' }),
  })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1', email: 'a@x.in' } as any)
})

describe('marketing/google-ads/campaigns/[id]', () => {
  it('needs marketing:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await post({ action: 'pause' })).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(ecomCampaignAction).not.toHaveBeenCalled()
  })

  it('enables only with the confirmed daily budget', async () => {
    expect((await post({ action: 'enable' })).status).toBe(400)
    vi.mocked(ecomCampaignAction).mockResolvedValue({ committed: true, validated: false } as any)
    expect((await post({ action: 'enable', confirmBudget: 500 })).status).toBe(200)
    expect(ecomCampaignAction).toHaveBeenCalledWith('42', { action: 'enable', confirmBudget: 500 }, { adminId: 'u1', email: 'a@x.in' })
  })

  it('409s when the confirmed budget is not the one in Google', async () => {
    vi.mocked(ecomCampaignAction).mockRejectedValue(new EcomAdsInputError('The daily budget changed', 409, { dailyBudget: 800 }))
    const res = await post({ action: 'enable', confirmBudget: 500 })
    expect(res.status).toBe(409)
    expect((await res.json()).dailyBudget).toBe(800)
  })
})
