import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/marketing/meta-ads/campaigns', async orig => ({
  ...(await orig<any>()),
  createEcomMetaCampaign: vi.fn(),
  ecomMetaBuilderBootstrap: vi.fn(async () => ({ origin: 'https://ecom.example', brand: 'Jeffi', bootstrap: { currency: 'INR' } })),
}))
vi.mock('@/lib/meta-ads/campaigns', () => ({ createMetaCampaign: vi.fn(), loadWizardBootstrap: vi.fn() }))
vi.mock('@/lib/google-ads/ecom-presets', () => ({ ecomOrigin: () => 'https://ecom.example' }))
vi.mock('@controller/lib/marketing/meta-ads/report', () => ({ clearEcomMetaReportCache: vi.fn() }))

import { GET, POST } from '@controller/app/api/(controller)/controller/marketing/meta-ads/campaigns/route'
import { requireController } from '@/lib/controller-auth/gate'
import { createEcomMetaCampaign } from '@controller/lib/marketing/meta-ads/campaigns'
import { clearEcomMetaReportCache } from '@controller/lib/marketing/meta-ads/report'

const spec = (over: Record<string, unknown> = {}, creative: Record<string, unknown> = {}) => ({
  name: 'Ecom launch',
  objective: 'OUTCOME_TRAFFIC',
  budget: { level: 'campaign', type: 'daily', amount: 200 },
  schedule: { start: null, end: null },
  audience: { locations: [{ key: 'IN', name: 'India', type: 'country' }], ageMin: 18, ageMax: 65 },
  placements: { automatic: true, platforms: [] },
  creative: { kind: 'image', imageUrl: 'https://cdn.example/a.jpg', link: 'https://ecom.example/pricing', message: 'Sell online', headline: 'Open your store', cta: 'LEARN_MORE', ...creative },
  ...over,
})
const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/controller/marketing/meta-ads/campaigns', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1', email: 'a@x.in' } as any)
})

describe('marketing/meta-ads/campaigns', () => {
  it('GET gives the builder its starting point under marketing:read', async () => {
    expect((await (await GET(new NextRequest('http://localhost/x'))).json()).origin).toBe('https://ecom.example')
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
  })

  it('POST needs marketing:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await post({ mode: 'preview', spec: spec() })).status).toBe(403)
    expect(requireController).toHaveBeenLastCalledWith(expect.anything(), 'marketing:write')
    expect(createEcomMetaCampaign).not.toHaveBeenCalled()
  })

  it('previews without creating, then creates', async () => {
    vi.mocked(createEcomMetaCampaign).mockResolvedValue({ ok: true, preview: true, summary: 's', problems: [] } as any)
    const pre = await (await post({ mode: 'preview', spec: spec() })).json()
    expect(pre).toMatchObject({ ok: true, created: false, validated: false })
    expect(vi.mocked(createEcomMetaCampaign).mock.calls[0][2]).toBe(true)
    vi.mocked(createEcomMetaCampaign).mockResolvedValue({ ok: true, preview: false, summary: 's', problems: [], validated: true } as any)
    expect(await (await post({ mode: 'create', spec: spec() })).json()).toMatchObject({ created: false, validated: true })
    expect(clearEcomMetaReportCache).not.toHaveBeenCalled()
    vi.mocked(createEcomMetaCampaign).mockResolvedValue({ ok: true, preview: false, summary: 's', problems: [] } as any)
    expect(await (await post({ mode: 'create', spec: spec() })).json()).toMatchObject({ created: true })
    expect(clearEcomMetaReportCache).toHaveBeenCalledTimes(1)
  })

  it('refuses a sales objective, a catalogue ad and a link off the ecom site', async () => {
    expect((await post({ mode: 'preview', spec: spec({ objective: 'OUTCOME_SALES' }) })).status).toBe(400)
    expect((await post({ mode: 'preview', spec: spec({}, { link: 'https://other.example/x' }) })).status).toBe(400)
    expect((await post({ mode: 'preview', spec: spec({ creative: { kind: 'catalog', productSetId: '1', link: 'https://ecom.example/', message: 'm', cta: 'SHOP_NOW' } }) })).status).toBe(400)
    expect(createEcomMetaCampaign).not.toHaveBeenCalled()
  })
})
