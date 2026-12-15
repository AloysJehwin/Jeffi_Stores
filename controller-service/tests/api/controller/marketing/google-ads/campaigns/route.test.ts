import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@/lib/google-ads/ecom-presets', () => ({ ecomOrigin: () => 'https://ecom.example' }))
vi.mock('@/lib/catalog/brand', async orig => ({ ...(await orig<any>()), platformBrandName: () => 'Jeffi Stores' }))
vi.mock('@controller/lib/marketing/google-ads/presets', () => ({ buildEcomAdsPresets: vi.fn(() => [{ id: 'ecom_plans' }]) }))
vi.mock('@controller/lib/marketing/google-ads/campaigns', async orig => ({ ...(await orig<any>()), createEcomCampaign: vi.fn() }))
vi.mock('@controller/lib/marketing/google-ads/report', () => ({ clearEcomReportCache: vi.fn() }))

import { GET, POST } from '@controller/app/api/(controller)/controller/marketing/google-ads/campaigns/route'
import { requireController } from '@/lib/controller-auth/gate'
import { EcomAdsInputError, createEcomCampaign } from '@controller/lib/marketing/google-ads/campaigns'
import { buildEcomAdsPresets } from '@controller/lib/marketing/google-ads/presets'
import { clearEcomReportCache } from '@controller/lib/marketing/google-ads/report'

const url = 'http://localhost/api/controller/marketing/google-ads/campaigns'
const post = (body: unknown) => POST(new NextRequest(url, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }))
const spec = {
  type: 'SEARCH',
  name: 'Ecom plans',
  dailyBudget: 500,
  bidding: { strategy: 'MAXIMIZE_CONVERSIONS' },
  locations: [{ id: 'geoTargetConstants/2356', name: 'India' }],
  languages: ['languageConstants/1000'],
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: '11111111-1111-4111-8111-111111111111', email: 'a@x.in' } as any)
})

describe('marketing/google-ads/campaigns', () => {
  it('GET gives the presets under marketing:read', async () => {
    const body = await (await GET(new NextRequest(url))).json()
    expect(body.presets).toEqual([{ id: 'ecom_plans' }])
    expect(buildEcomAdsPresets).toHaveBeenCalledWith('https://ecom.example', 'Jeffi Stores')
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
  })

  it('POST needs marketing:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await post({ spec, mode: 'create' })).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(createEcomCampaign).not.toHaveBeenCalled()
  })

  it('validates or creates with the member as actor; clears the report only on create', async () => {
    vi.mocked(createEcomCampaign).mockResolvedValue({ kind: 'validated', operations: { campaign: 1 }, followUps: [] } as any)
    expect((await (await post({ spec, mode: 'create' })).json()).kind).toBe('validated')
    expect(vi.mocked(createEcomCampaign).mock.calls[0][1]).toEqual({ adminId: '11111111-1111-4111-8111-111111111111', email: 'a@x.in' })
    expect(clearEcomReportCache).not.toHaveBeenCalled()
    vi.mocked(createEcomCampaign).mockResolvedValue({ kind: 'created', campaignId: '9' } as any)
    await post({ spec, mode: 'create' })
    expect(clearEcomReportCache).toHaveBeenCalled()
  })

  it('rejects a bad body and passes the spec problems back', async () => {
    expect((await post({ spec: { type: 'SEARCH' }, mode: 'create' })).status).toBe(400)
    vi.mocked(createEcomCampaign).mockRejectedValue(new EcomAdsInputError('Add at least 3 headlines', 400, { problems: [{ message: 'Add at least 3 headlines' }] }))
    const res = await post({ spec, mode: 'preview' })
    expect(res.status).toBe(400)
    expect((await res.json()).problems).toHaveLength(1)
  })
})
