import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/marketing/google-ads/report', () => ({
  ECOM_REPORT_TABS: ['overview', 'campaigns', 'keywords', 'changes'],
  loadEcomReport: vi.fn(async () => ({ signups: 3 })),
}))

import { GET } from '@controller/app/api/(controller)/controller/marketing/google-ads/report/route'
import { requireController } from '@/lib/controller-auth/gate'
import { loadEcomReport } from '@controller/lib/marketing/google-ads/report'

const get = (qs: string) => GET(new NextRequest(`http://localhost/api/controller/marketing/google-ads/report?${qs}`))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1' } as any)
})

describe('marketing/google-ads/report', () => {
  it('needs marketing:read', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await get('tab=overview')).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
    expect(loadEcomReport).not.toHaveBeenCalled()
  })

  it('reads one tab for the range, fresh on request', async () => {
    const body = await (await get('tab=campaigns&from=2026-12-01&to=2026-12-14&fresh=1')).json()
    expect(body.data).toEqual({ signups: 3 })
    expect(loadEcomReport).toHaveBeenCalledWith('campaigns', { from: '2026-12-01', to: '2026-12-14' }, { fresh: true })
  })

  it('refuses an unknown tab and maps a Google failure', async () => {
    expect((await get('tab=products')).status).toBe(400)
    vi.mocked(loadEcomReport).mockRejectedValue(new Error('boom'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await get('tab=overview')).status).toBeGreaterThanOrEqual(400)
  })
})
