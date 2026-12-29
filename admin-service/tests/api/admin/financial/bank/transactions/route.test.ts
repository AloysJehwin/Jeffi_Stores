import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/finance/bank-reconciliation/transactions', () => ({ listTransactions: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/financial/bank/transactions/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { listTransactions } from '@/lib/finance/bank-reconciliation/transactions'

const ACCOUNT = '11111111-1111-4111-8111-111111111111'
const req = (qs = '') => new NextRequest(`http://localhost/api/admin/financial/bank/transactions${qs}`)
const none = { accountId: null, importId: null, from: null, to: null, status: null, direction: null, channel: null, q: null, page: 1, pageSize: 50 }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
  vi.mocked(listTransactions).mockResolvedValue({ rows: [], total: 0 } as any)
})

describe('GET /api/admin/financial/bank/transactions', () => {
  it.each([[401], [403]])('passes through the %i from requireAdminScope', async (status) => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }) as any)
    expect((await GET(req())).status).toBe(status)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'financial:read')
    expect(listTransactions).not.toHaveBeenCalled()
  })

  it.each([['?accountId=acc-1'], ['?importId=imp-1']])('404s an id that is not a uuid (%s)', async (qs) => {
    const res = await GET(req(qs))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not_found' })
    expect(listTransactions).not.toHaveBeenCalled()
  })

  it.each([
    ['?from=yesterday', 'date_invalid'],
    ['?to=2026-1-5', 'date_invalid'],
    ['?from=2026-12-31&to=2026-12-01', 'date_invalid'],
    ['?status=done', 'status_invalid'],
    ['?status=open|done', 'status_invalid'],
    ['?channel=upi|swift', 'channel_invalid'],
    ['?direction=credit', 'direction_invalid'],
    ['?channel=swift', 'channel_invalid'],
  ])('400s %s with %s', async (qs, error) => {
    const res = await GET(req(qs))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error })
    expect(listTransactions).not.toHaveBeenCalled()
  })

  it('lists with no filters by default', async () => {
    const res = await GET(req())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ rows: [], total: 0 })
    expect(listTransactions).toHaveBeenCalledWith(none)
  })

  it('passes the filters through', async () => {
    await GET(req(`?accountId=${ACCOUNT}&from=2026-11-01&to=2026-11-30&status=open&direction=in&channel=upi&q=acme&page=2&pageSize=20`))
    expect(listTransactions).toHaveBeenCalledWith({ ...none, accountId: ACCOUNT, from: '2026-11-01', to: '2026-11-30', status: 'open', direction: 'in', channel: 'upi', q: 'acme', page: 2, pageSize: 20 })
  })

  it('takes several states and channels, pipe- or comma-joined', async () => {
    await GET(req('?status=open,matched&channel=upi|neft|upi'))
    expect(listTransactions).toHaveBeenCalledWith({ ...none, status: 'open|matched', channel: 'upi|neft' })
  })

  it('accepts a stored match status', async () => {
    await GET(req('?status=suggested&direction=out'))
    expect(listTransactions).toHaveBeenCalledWith({ ...none, status: 'suggested', direction: 'out' })
  })
})
