import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/finance/bank-reconciliation/summary', () => ({ bankSummary: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/financial/bank/summary/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { bankSummary } from '@/lib/finance/bank-reconciliation/summary'

const ACCOUNT = '11111111-1111-4111-8111-111111111111'
const req = (qs = '') => new NextRequest(`http://localhost/api/admin/financial/bank/summary${qs}`)

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
  vi.mocked(bankSummary).mockResolvedValue({ matchedPct: 80 } as any)
})

describe('GET /api/admin/financial/bank/summary', () => {
  it.each([[401], [403]])('passes through the %i from requireAdminScope', async (status) => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }) as any)
    expect((await GET(req())).status).toBe(status)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'financial:read')
    expect(bankSummary).not.toHaveBeenCalled()
  })

  it('404s an account id that is not a uuid', async () => {
    const res = await GET(req('?accountId=acc-1'))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'account_not_found' })
    expect(bankSummary).not.toHaveBeenCalled()
  })

  it.each([['?from=last-month'], ['?to=2026/11/30'], ['?from=2026-02-31'], ['?from=2026-11-30&to=2026-11-01']])('400s a bad date (%s)', async (qs) => {
    const res = await GET(req(qs))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'date_invalid' })
    expect(bankSummary).not.toHaveBeenCalled()
  })

  it('summarises every account over all time by default', async () => {
    const res = await GET(req())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ matchedPct: 80 })
    expect(bankSummary).toHaveBeenCalledWith({ accountId: null, from: null, to: null })
  })

  it('passes the account and period', async () => {
    await GET(req(`?accountId=${ACCOUNT}&from=2026-11-01&to=2026-11-30`))
    expect(bankSummary).toHaveBeenCalledWith({ accountId: ACCOUNT, from: '2026-11-01', to: '2026-11-30' })
  })
})
