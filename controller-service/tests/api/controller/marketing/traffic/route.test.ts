import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/marketing/ecom-traffic/report', () => ({ ecomTrafficReport: vi.fn(async () => ({ current: { sessions: 3 } })) }))

import { GET } from '@controller/app/api/(controller)/controller/marketing/traffic/route'
import { requireController } from '@/lib/controller-auth/gate'
import { ecomTrafficReport } from '@controller/lib/marketing/ecom-traffic/report'

const get = (qs = '') => GET(new NextRequest(`http://localhost/api/controller/marketing/traffic${qs}`))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1', email: 'a@x.in' } as any)
})

describe('marketing/traffic', () => {
  it('needs marketing:read', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await get()).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
    expect(ecomTrafficReport).not.toHaveBeenCalled()
  })

  it('answers a tab for the period, linking back to its own page', async () => {
    const res = await get('?tab=funnel&from=2026-11-01&to=2026-11-07')
    expect(await res.json()).toEqual({ tab: 'funnel', current: { sessions: 3 } })
    const [tab, period, ctx] = vi.mocked(ecomTrafficReport).mock.calls[0]
    expect(tab).toBe('funnel')
    expect(period).toEqual({ from: '2026-11-01', to: '2026-11-07' })
    expect(ctx.selfHosts).toEqual([expect.stringMatching(/^ecom\./)])
    expect(ctx.tabHref('behaviour')).toBe('/marketing/traffic?tab=behaviour')
  })

  it('refuses an unknown tab and reports a failed report', async () => {
    expect((await get('?tab=leads')).status).toBe(400)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(ecomTrafficReport).mockRejectedValueOnce(new Error('db down'))
    expect((await get()).status).toBe(500)
  })
})
