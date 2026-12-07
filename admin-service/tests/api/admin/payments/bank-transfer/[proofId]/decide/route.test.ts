import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/payments/bank-transfer/handlers', () => ({ handleBankProofDecide: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/payments/bank-transfer/[proofId]/decide/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { handleBankProofDecide } from '@/lib/payments/bank-transfer/handlers'

const req = () => new NextRequest('http://localhost/api/admin/payments/bank-transfer/p1/decide', { method: 'POST', body: '{"action":"approve"}' })
const ctx = { params: Promise.resolve({ proofId: 'p1' }) }

describe('POST /api/admin/payments/bank-transfer/[proofId]/decide', () => {
  beforeEach(() => vi.clearAllMocks())

  it('needs the write scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    expect((await POST(req(), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'financial:write')
    expect(handleBankProofDecide).not.toHaveBeenCalled()
  })

  it('passes the proof and the reviewer to the handler', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as never)
    vi.mocked(handleBankProofDecide).mockResolvedValue(NextResponse.json({ success: true, status: 'approved' }))
    expect(await (await POST(req(), ctx)).json()).toEqual({ success: true, status: 'approved' })
    expect(handleBankProofDecide).toHaveBeenCalledWith(expect.anything(), 'p1', { adminId: 'a1' })
  })
})
