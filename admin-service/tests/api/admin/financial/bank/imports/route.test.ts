import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/finance/bank-reconciliation/imports', () => ({ listImports: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/financial/bank/imports/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { listImports } from '@/lib/finance/bank-reconciliation/imports'

const ACCOUNT = '11111111-1111-4111-8111-111111111111'
const req = (qs = '') => new NextRequest(`http://localhost/api/admin/financial/bank/imports${qs}`)

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
})

describe('GET /api/admin/financial/bank/imports', () => {
  it.each([[401], [403]])('passes through the %i from requireAdminScope', async (status) => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }) as any)
    expect((await GET(req())).status).toBe(status)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'financial:read')
    expect(listImports).not.toHaveBeenCalled()
  })

  it('404s an account id that is not a uuid', async () => {
    const res = await GET(req('?accountId=acc-1'))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'account_not_found' })
    expect(listImports).not.toHaveBeenCalled()
  })

  it('lists every import without an account', async () => {
    vi.mocked(listImports).mockResolvedValue([{ id: 'imp-1' }] as any)
    const res = await GET(req())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ imports: [{ id: 'imp-1' }] })
    expect(listImports).toHaveBeenCalledWith(null)
  })

  it('narrows to one account', async () => {
    vi.mocked(listImports).mockResolvedValue([])
    await GET(req(`?accountId=${ACCOUNT}`))
    expect(listImports).toHaveBeenCalledWith(ACCOUNT)
  })
})
