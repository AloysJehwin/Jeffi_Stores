import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAnyUser: vi.fn() }))
vi.mock('@/lib/payments/bank-transfer/handlers', () => ({ handleRazorpayBankPost: vi.fn() }))

import { POST } from '@storefront/app/api/(public)/razorpay/bank-transfer/route'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { handleRazorpayBankPost } from '@/lib/payments/bank-transfer/handlers'

const req = (headers: Record<string, string> = {}) =>
  new NextRequest('http://localhost/api/razorpay/bank-transfer', { method: 'POST', headers, body: '{"razorpayOrderId":"order_1"}' })

describe('POST /api/razorpay/bank-transfer', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(handleRazorpayBankPost).mockResolvedValue(NextResponse.json({ orderId: 'o1' }))
  })

  it('refuses a signed-out caller', async () => {
    vi.mocked(authenticateAnyUser).mockResolvedValue(null)
    expect((await POST(req())).status).toBe(401)
    expect(handleRazorpayBankPost).not.toHaveBeenCalled()
  })

  it('passes a retail buyer on', async () => {
    vi.mocked(authenticateAnyUser).mockResolvedValue({ userId: 'u1' } as never)
    expect(await (await POST(req())).json()).toEqual({ orderId: 'o1' })
    expect(handleRazorpayBankPost).toHaveBeenCalledWith(expect.anything(), { userId: 'u1', isBusiness: false })
  })

  it('marks a business portal buyer', async () => {
    vi.mocked(authenticateAnyUser).mockResolvedValue({ userId: 'u1' } as never)
    await POST(req({ 'x-auth-portal': 'business' }))
    expect(handleRazorpayBankPost).toHaveBeenCalledWith(expect.anything(), { userId: 'u1', isBusiness: true })
  })
})
