import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/marketing/google-ads/account', () => ({
  ecomAdsStatus: vi.fn(async () => ({ connected: true, customerId: '1234567890' })),
  selectEcomAccount: vi.fn(),
  linkEcomUnderManager: vi.fn(),
  deleteEcomAdsConfig: vi.fn(),
}))
vi.mock('@controller/lib/marketing/google-ads/report', () => ({ clearEcomReportCache: vi.fn() }))

import { DELETE, GET, POST } from '@controller/app/api/(controller)/controller/marketing/google-ads/connection/route'
import { requireController } from '@/lib/controller-auth/gate'
import { deleteEcomAdsConfig, linkEcomUnderManager, selectEcomAccount } from '@controller/lib/marketing/google-ads/account'
import { clearEcomReportCache } from '@controller/lib/marketing/google-ads/report'

const req = (method: string, body?: unknown) =>
  new NextRequest('http://localhost/api/controller/marketing/google-ads/connection', { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1', email: 'a@x.in' } as any)
})

describe('marketing/google-ads/connection', () => {
  it('GET reads under marketing:read; writes need marketing:write', async () => {
    expect((await (await GET(req('GET'))).json()).customerId).toBe('1234567890')
    expect(requireController).toHaveBeenLastCalledWith(expect.anything(), 'marketing:read')
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await POST(req('POST', { method: 'select', customerId: '1234567890' }))).status).toBe(403)
    expect((await DELETE(req('DELETE'))).status).toBe(403)
    expect(requireController).toHaveBeenLastCalledWith(expect.anything(), 'marketing:write')
    expect(selectEcomAccount).not.toHaveBeenCalled()
    expect(deleteEcomAdsConfig).not.toHaveBeenCalled()
  })

  it('picks the account after sign-in, or one under the manager account', async () => {
    await POST(req('POST', { method: 'select', customerId: '1234567890', loginCustomerId: '5875347299' }))
    expect(selectEcomAccount).toHaveBeenCalledWith('1234567890', '5875347299')
    await POST(req('POST', { method: 'manager', customerId: '123-456-7890' }))
    expect(linkEcomUnderManager).toHaveBeenCalledWith('123-456-7890')
    expect(clearEcomReportCache).toHaveBeenCalledTimes(2)
  })

  it('rejects a bad body and reports a failed pick', async () => {
    expect((await POST(req('POST', { method: 'other' }))).status).toBe(400)
    vi.mocked(selectEcomAccount).mockRejectedValue(new Error('Google cannot open that account'))
    const res = await POST(req('POST', { method: 'select', customerId: '1234567890' }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain('cannot open')
  })

  it('disconnects', async () => {
    expect((await DELETE(req('DELETE'))).status).toBe(200)
    expect(deleteEcomAdsConfig).toHaveBeenCalled()
  })
})
