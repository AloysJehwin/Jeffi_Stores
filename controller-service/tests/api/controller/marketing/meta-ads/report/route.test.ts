import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/marketing/meta-ads/report', () => ({
  ECOM_META_REPORT_TABS: ['overview', 'campaigns', 'ads', 'changes'],
  loadEcomMetaReport: vi.fn(async () => ({ ok: 1 })),
}))

import { GET } from '@controller/app/api/(controller)/controller/marketing/meta-ads/report/route'
import { requireController } from '@/lib/controller-auth/gate'
import { loadEcomMetaReport } from '@controller/lib/marketing/meta-ads/report'
import { IntegrationNotConnectedError } from '@/lib/integrations/resolve'

const get = (qs = '') => GET(new NextRequest(`http://localhost/api/controller/marketing/meta-ads/report${qs}`))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1', email: 'a@x.in' } as any)
})

describe('marketing/meta-ads/report', () => {
  it('needs marketing:read', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await get()).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
    expect(loadEcomMetaReport).not.toHaveBeenCalled()
  })

  it('loads a tab for a range, fresh on request', async () => {
    const res = await get('?tab=campaigns&from=2026-12-01&to=2026-12-10&fresh=1')
    expect((await res.json()).data).toEqual({ ok: 1 })
    expect(loadEcomMetaReport).toHaveBeenCalledWith('campaigns', { from: '2026-12-01', to: '2026-12-10' }, { fresh: true })
  })

  it('rejects an unknown tab and 409s when not connected', async () => {
    expect((await get('?tab=keywords')).status).toBe(400)
    vi.mocked(loadEcomMetaReport).mockRejectedValue(new IntegrationNotConnectedError('meta_ads', 'ecom'))
    expect((await get()).status).toBe(409)
  })
})
