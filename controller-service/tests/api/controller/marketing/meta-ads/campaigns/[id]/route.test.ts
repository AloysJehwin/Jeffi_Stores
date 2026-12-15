import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/marketing/meta-ads/manage', async orig => ({ ...(await orig<any>()), ecomMetaCampaignAction: vi.fn() }))
vi.mock('@controller/lib/marketing/meta-ads/account', () => ({ ecomMetaAdsGraph: vi.fn() }))
vi.mock('@/lib/meta-ads/owner', () => ({ metaChangeRunner: vi.fn() }))
vi.mock('@controller/lib/marketing/meta-ads/report', () => ({ clearEcomMetaReportCache: vi.fn() }))

import { PATCH } from '@controller/app/api/(controller)/controller/marketing/meta-ads/campaigns/[id]/route'
import { requireController } from '@/lib/controller-auth/gate'
import { ecomMetaCampaignAction } from '@controller/lib/marketing/meta-ads/manage'
import { EcomMetaInputError } from '@controller/lib/marketing/meta-ads/api'

const patch = (body: unknown, id = '42') =>
  PATCH(new NextRequest('http://localhost/api/controller/marketing/meta-ads/campaigns/42', { method: 'PATCH', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), {
    params: Promise.resolve({ id }),
  })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1', email: 'a@x.in' } as any)
})

describe('marketing/meta-ads/campaigns/[id]', () => {
  it('needs marketing:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await patch({ action: 'pause' })).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(ecomMetaCampaignAction).not.toHaveBeenCalled()
  })

  it('launches only with the confirmed daily budget', async () => {
    expect((await patch({ action: 'launch' })).status).toBe(400)
    expect((await patch({ action: 'pause' }, 'abc')).status).toBe(400)
    vi.mocked(ecomMetaCampaignAction).mockResolvedValue({ ok: true, preview: false, summary: 'Launch', problems: [], validated: true } as any)
    const res = await patch({ action: 'launch', confirmBudget: 500 })
    expect(await res.json()).toMatchObject({ ok: true, validated: true })
    expect(ecomMetaCampaignAction).toHaveBeenCalledWith('42', { action: 'launch', confirmBudget: 500 }, { adminId: 'u1', email: 'a@x.in' })
  })

  it('400s with the problems when Meta or the checks reject the change', async () => {
    vi.mocked(ecomMetaCampaignAction).mockResolvedValue({ ok: false, preview: false, summary: 's', problems: ['This campaign has no ads yet.'] } as any)
    const res = await patch({ action: 'launch', confirmBudget: 500 })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain('no ads')
  })

  it('409s when the confirmed budget is not the one in Meta', async () => {
    vi.mocked(ecomMetaCampaignAction).mockRejectedValue(new EcomMetaInputError('The daily budget changed', 409, { dailyBudget: 800 }))
    const res = await patch({ action: 'resume', confirmBudget: 500 })
    expect(res.status).toBe(409)
    expect((await res.json()).dailyBudget).toBe(800)
  })
})
