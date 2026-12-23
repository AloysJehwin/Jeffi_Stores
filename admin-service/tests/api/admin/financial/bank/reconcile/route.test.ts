import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/finance/bank-reconciliation/engine', () => ({ reconcile: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/financial/bank/reconcile/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { reconcile } from '@/lib/finance/bank-reconciliation/engine'

const ACCOUNT = '11111111-1111-4111-8111-111111111111'
const RESULT = { scanned: 3, autoMatched: 1, suggested: 1, categorized: 0 }
const post = (body?: unknown) =>
  new NextRequest('http://localhost/api/admin/financial/bank/reconcile', { method: 'POST', ...(body === undefined ? {} : { body: JSON.stringify(body) }) })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
  vi.mocked(reconcile).mockResolvedValue(RESULT)
})

describe('POST /api/admin/financial/bank/reconcile', () => {
  it.each([[401], [403]])('passes through the %i from requireAdminScope', async (status) => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }) as any)
    expect((await POST(post())).status).toBe(status)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'financial:write')
    expect(reconcile).not.toHaveBeenCalled()
  })

  it.each([['no body', undefined], ['an empty object', {}]])('runs over every open line with %s', async (_label, body) => {
    const res = await POST(post(body))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(RESULT)
    expect(reconcile).toHaveBeenCalledWith({})
  })

  it('narrows to one account', async () => {
    await POST(post({ accountId: ACCOUNT }))
    expect(reconcile).toHaveBeenCalledWith({ accountId: ACCOUNT })
  })

  it.each([['acc-1'], [7]])('404s an account id that is not a uuid (%s)', async (accountId) => {
    const res = await POST(post({ accountId }))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'account_not_found' })
    expect(reconcile).not.toHaveBeenCalled()
  })
})
