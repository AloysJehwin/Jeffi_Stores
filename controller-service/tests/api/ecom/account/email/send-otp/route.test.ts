import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ accountOwner: vi.fn(), rate: vi.fn(), store: vi.fn(), record: vi.fn(), send: vi.fn() }))

vi.mock('@/lib/auth/otp', () => ({ generateOTP: () => '123456', storeOTP: m.store, checkSendOtpRateLimit: m.rate, recordSendOtp: m.record }))
vi.mock('@/lib/shared/ecom-emails', () => ({ sendOwnerOTPEmail: m.send }))
vi.mock('@controller/lib/ecom/phone-auth', () => ({ accountOwner: m.accountOwner }))

import { POST } from '@controller/app/api/(ecom)/ecom/account/email/send-otp/route'

const req = () => new NextRequest('https://ecom.jeffistores.in/api/ecom/account/email/send-otp', { method: 'POST' })
const owner = { id: 'o-1', email: 'o@acme.test', name: 'Priya', email_verified_at: null }

describe('POST /api/ecom/account/email/send-otp', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.accountOwner.mockResolvedValue(owner)
    m.rate.mockResolvedValue({ allowed: true, nextCooldown: 30 })
    m.send.mockResolvedValue({ success: true })
  })

  it('401s when signed out and sends nothing', async () => {
    m.accountOwner.mockResolvedValue(NextResponse.json({ error: 'Not signed in' }, { status: 401 }))
    expect((await POST(req())).status).toBe(401)
    expect(m.store).not.toHaveBeenCalled()
    expect(m.send).not.toHaveBeenCalled()
  })

  it('short-circuits when the email is already verified', async () => {
    m.accountOwner.mockResolvedValue({ ...owner, email_verified_at: new Date() })
    const res = await POST(req())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ message: 'Email already verified', emailVerified: true })
    expect(m.rate).not.toHaveBeenCalled()
    expect(m.send).not.toHaveBeenCalled()
  })

  it('429s with Retry-After while rate limited', async () => {
    m.rate.mockResolvedValue({ allowed: false, retryAfter: 42 })
    const res = await POST(req())
    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('42')
    expect(m.send).not.toHaveBeenCalled()
  })

  it('stores the code, emails the owner and never echoes the code', async () => {
    const res = await POST(req())
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({ message: 'OTP sent', nextCooldown: 30 })
    expect(text).not.toContain('123456')
    expect(m.store).toHaveBeenCalledWith('o@acme.test', '123456')
    expect(m.send).toHaveBeenCalledWith('o@acme.test', '123456', 'Priya')
    expect(m.record).toHaveBeenCalledWith('o@acme.test')
  })

  it('500s without counting the send when the email fails', async () => {
    m.send.mockResolvedValue({ success: false })
    expect((await POST(req())).status).toBe(500)
    expect(m.record).not.toHaveBeenCalled()
  })

  it('500s when something throws', async () => {
    m.store.mockRejectedValue(new Error('redis'))
    expect((await POST(req())).status).toBe(500)
  })
})
