import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@/lib/google-ads/report', () => ({ parseRange: () => ({ from: '2026-11-15', to: '2026-12-14' }) }))
vi.mock('@controller/lib/marketing/google-ads/ai', async orig => ({
  ...(await orig<any>()),
  ecomAdCopy: vi.fn(async () => ({ kind: 'rsa', headlines: ['h'], descriptions: ['d'], dropped: 0 })),
  ecomKeywordsAi: vi.fn(async () => ({ keywords: [], negatives: [] })),
  ecomThemesAi: vi.fn(async () => ({ searchThemes: ['gst billing software'], audiences: [] })),
  ecomBudgetAi: vi.fn(async () => ({ dailyBudget: 700, low: 500, high: 1000, reason: 'r' })),
  ecomInsightsAi: vi.fn(async () => ({ insights: [] })),
}))
vi.mock('@controller/lib/marketing/google-ads/report', () => ({
  loadEcomReport: vi.fn(async (tab: string) =>
    tab === 'overview'
      ? { kpis: { cost: 10 }, previousKpis: { cost: 5 }, signups: 2, previousSignups: 1, costPerSignup: 5 }
      : tab === 'campaigns'
        ? [{ name: 'c', status: 'PAUSED', cost: 10, clicks: 3, conversions: 1, budget: 500 }]
        : { searchTerms: [{ term: 't', cost: 1, clicks: 1, conversions: 0 }] }
  ),
}))

import { POST } from '@controller/app/api/(controller)/controller/marketing/google-ads/ai/route'
import { requireController } from '@/lib/controller-auth/gate'
import { ecomAdCopy, ecomBudgetAi, ecomInsightsAi, ecomThemesAi } from '@controller/lib/marketing/google-ads/ai'

const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/controller/marketing/google-ads/ai', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1' } as any)
})

describe('marketing/google-ads/ai', () => {
  it('needs marketing:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await post({ task: 'insights' })).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
  })

  it('runs each task', async () => {
    expect((await (await post({ task: 'copy', kind: 'rsa', context: { finalUrl: 'https://ecom.example' } })).json()).headlines).toEqual(['h'])
    expect(ecomAdCopy).toHaveBeenCalledWith('rsa', { finalUrl: 'https://ecom.example' })
    expect((await (await post({ task: 'themes', theme: 'billing' })).json()).searchThemes).toEqual(['gst billing software'])
    expect(ecomThemesAi).toHaveBeenCalledWith('billing')
    expect((await (await post({ task: 'budget', type: 'SEARCH' })).json()).dailyBudget).toBe(700)
    expect(ecomBudgetAi).toHaveBeenCalledWith(expect.objectContaining({ type: 'SEARCH', goal: '', keywords: [] }))
  })

  it('reads the last 30 days for insights', async () => {
    await post({ task: 'insights' })
    const input = vi.mocked(ecomInsightsAi).mock.calls[0][0]
    expect(input.kpis).toMatchObject({ cost: 10, signups: 2 })
    expect(input.campaigns[0].name).toBe('c')
    expect(input.searchTerms[0].term).toBe('t')
  })

  it('refuses an unknown task and reports an AI failure as 502', async () => {
    expect((await post({ task: 'nope' })).status).toBe(400)
    vi.mocked(ecomThemesAi).mockRejectedValue(new Error('The AI reply was not JSON.'))
    expect((await post({ task: 'themes', theme: 'billing' })).status).toBe(502)
  })
})
