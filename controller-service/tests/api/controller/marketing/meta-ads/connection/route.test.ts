import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/marketing/meta-ads/account', () => ({
  ecomMetaAdsStatus: vi.fn(async () => ({ connected: true, needsAccount: false, adAccountId: 'act_1' })),
  listEcomAdAccounts: vi.fn(),
  selectEcomAdAccount: vi.fn(),
  disconnectEcomMetaAds: vi.fn(),
}))
vi.mock('@controller/lib/marketing/meta-ads/report', () => ({ clearEcomMetaReportCache: vi.fn() }))

import { DELETE, GET, POST } from '@controller/app/api/(controller)/controller/marketing/meta-ads/connection/route'
import { requireController } from '@/lib/controller-auth/gate'
import { disconnectEcomMetaAds, ecomMetaAdsStatus, listEcomAdAccounts, selectEcomAdAccount } from '@controller/lib/marketing/meta-ads/account'

const req = (method: string, body?: unknown) =>
  new NextRequest('http://localhost/api/controller/marketing/meta-ads/connection', { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1', email: 'a@x.in' } as any)
})

describe('marketing/meta-ads/connection', () => {
  it('GET reads under marketing:read; writes need marketing:write', async () => {
    expect((await (await GET(req('GET'))).json()).adAccountId).toBe('act_1')
    expect(requireController).toHaveBeenLastCalledWith(expect.anything(), 'marketing:read')
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await POST(req('POST', { adAccountId: 'act_1' }))).status).toBe(403)
    expect((await DELETE(req('DELETE'))).status).toBe(403)
    expect(requireController).toHaveBeenLastCalledWith(expect.anything(), 'marketing:write')
    expect(selectEcomAdAccount).not.toHaveBeenCalled()
    expect(disconnectEcomMetaAds).not.toHaveBeenCalled()
  })

  it('lists the reachable ad accounts while one is still to be picked', async () => {
    vi.mocked(ecomMetaAdsStatus).mockResolvedValue({ connected: false, needsAccount: true } as any)
    vi.mocked(listEcomAdAccounts).mockResolvedValue([{ id: 'act_1', name: 'Ecom', currency: 'INR', status: 1 }])
    expect((await (await GET(req('GET'))).json()).accounts).toHaveLength(1)
    vi.mocked(listEcomAdAccounts).mockRejectedValue(new Error('token expired'))
    expect((await (await GET(req('GET'))).json()).accountError).toContain('token expired')
  })

  it('picks the ad account', async () => {
    expect((await POST(req('POST', { adAccountId: '123' }))).status).toBe(200)
    expect(selectEcomAdAccount).toHaveBeenCalledWith('123')
  })

  it('rejects a bad body and reports a failed pick', async () => {
    expect((await POST(req('POST', { adAccountId: 'nope' }))).status).toBe(400)
    vi.mocked(selectEcomAdAccount).mockRejectedValue(new Error('not reachable'))
    const res = await POST(req('POST', { adAccountId: '123' }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain('not reachable')
  })

  it('disconnects', async () => {
    expect((await DELETE(req('DELETE'))).status).toBe(200)
    expect(disconnectEcomMetaAds).toHaveBeenCalled()
  })
})
