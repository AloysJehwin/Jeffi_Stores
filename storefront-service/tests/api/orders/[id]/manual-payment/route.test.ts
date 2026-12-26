import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAnyUser: vi.fn() }))
vi.mock('@/lib/payments/manual-methods/handlers', () => ({ handleManualPayGet: vi.fn(), handleManualPayPost: vi.fn() }))

import { GET, POST } from '@storefront/app/api/(public)/orders/[id]/manual-payment/route'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { handleManualPayGet, handleManualPayPost } from '@/lib/payments/manual-methods/handlers'

const req = (method = 'GET', headers = {}) => new NextRequest('http://localhost/api/orders/o1/manual-payment', { method, headers })
const ctx = { params: Promise.resolve({ id: 'o1' }) }

describe('/api/orders/[id]/manual-payment', () => {
  beforeEach(() => vi.clearAllMocks())

  it('refuses a signed-out caller on both methods', async () => {
    vi.mocked(authenticateAnyUser).mockResolvedValue(null)
    expect((await GET(req(), ctx)).status).toBe(401)
    expect((await POST(req('POST'), ctx)).status).toBe(401)
    expect(handleManualPayGet).not.toHaveBeenCalled()
    expect(handleManualPayPost).not.toHaveBeenCalled()
  })

  it('reads the order as the signed-in buyer', async () => {
    vi.mocked(authenticateAnyUser).mockResolvedValue({ userId: 'u1' } as never)
    vi.mocked(handleManualPayGet).mockResolvedValue(NextResponse.json({ canSubmit: true }))
    expect(await (await GET(req(), ctx)).json()).toEqual({ canSubmit: true })
    expect(handleManualPayGet).toHaveBeenLastCalledWith('o1', 'u1', false)
    await GET(req('GET', { 'x-auth-portal': 'business' }), ctx)
    expect(handleManualPayGet).toHaveBeenLastCalledWith('o1', 'u1', true)
  })

  it('records a payment as the signed-in buyer', async () => {
    vi.mocked(authenticateAnyUser).mockResolvedValue({ userId: 'u1' } as never)
    vi.mocked(handleManualPayPost).mockResolvedValue(NextResponse.json({ success: true }, { status: 201 }))
    const request = req('POST')
    expect((await POST(request, ctx)).status).toBe(201)
    expect(handleManualPayPost).toHaveBeenCalledWith(request, 'o1', 'u1', false)
  })
})
