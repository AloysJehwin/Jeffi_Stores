import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/payments/bank-transfer/handlers', () => ({ handleBankProofList: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/payments/bank-transfer/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { handleBankProofList } from '@/lib/payments/bank-transfer/handlers'

const req = () => new NextRequest('http://localhost/api/admin/payments/bank-transfer?status=pending')

describe('GET /api/admin/payments/bank-transfer', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns the auth failure without listing', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    expect((await GET(req())).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'financial:read')
    expect(handleBankProofList).not.toHaveBeenCalled()
  })

  it('delegates the list to the handler', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as never)
    vi.mocked(handleBankProofList).mockResolvedValue(NextResponse.json({ items: [], total: 0 }))
    expect(await (await GET(req())).json()).toEqual({ items: [], total: 0 })
  })
})
