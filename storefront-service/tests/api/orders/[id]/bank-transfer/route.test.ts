import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAnyUser: vi.fn() }))
vi.mock('@/lib/payments/bank-transfer/handlers', () => ({ handleBankTransferGet: vi.fn(), handleBankTransferPost: vi.fn() }))

import { GET, POST } from '@storefront/app/api/(public)/orders/[id]/bank-transfer/route'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { handleBankTransferGet, handleBankTransferPost } from '@/lib/payments/bank-transfer/handlers'

const req = (method = 'GET', headers = {}) => new NextRequest('http://localhost/api/orders/o1/bank-transfer', { method, headers })
const ctx = { params: Promise.resolve({ id: 'o1' }) }

describe('/api/orders/[id]/bank-transfer', () => {
  beforeEach(() => vi.clearAllMocks())

  it('refuses a signed-out caller on both methods', async () => {
    vi.mocked(authenticateAnyUser).mockResolvedValue(null)
    expect((await GET(req(), ctx)).status).toBe(401)
    expect((await POST(req('POST'), ctx)).status).toBe(401)
    expect(handleBankTransferGet).not.toHaveBeenCalled()
    expect(handleBankTransferPost).not.toHaveBeenCalled()
  })

  it('reads the order as the signed-in buyer', async () => {
    vi.mocked(authenticateAnyUser).mockResolvedValue({ userId: 'u1' } as never)
    vi.mocked(handleBankTransferGet).mockResolvedValue(NextResponse.json({ canSubmit: true }))
    expect(await (await GET(req(), ctx)).json()).toEqual({ canSubmit: true })
    expect(handleBankTransferGet).toHaveBeenLastCalledWith('o1', 'u1', false)
    await GET(req('GET', { 'x-auth-portal': 'business' }), ctx)
    expect(handleBankTransferGet).toHaveBeenLastCalledWith('o1', 'u1', true)
  })

  it('submits a proof as the signed-in buyer', async () => {
    vi.mocked(authenticateAnyUser).mockResolvedValue({ userId: 'u1' } as never)
    vi.mocked(handleBankTransferPost).mockResolvedValue(NextResponse.json({ success: true }, { status: 201 }))
    const request = req('POST')
    expect((await POST(request, ctx)).status).toBe(201)
    expect(handleBankTransferPost).toHaveBeenCalledWith(request, 'o1', 'u1', false)
  })
})
