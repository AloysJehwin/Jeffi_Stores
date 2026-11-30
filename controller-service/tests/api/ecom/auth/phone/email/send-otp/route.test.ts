import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const m = vi.hoisted(() => ({ readPhoneTicket: vi.fn(), rate: vi.fn(), store: vi.fn(), record: vi.fn(), send: vi.fn(), isSystem: vi.fn() }))

vi.mock('@/lib/auth/otp', () => ({ generateOTP: () => '123456', storeOTP: m.store, checkSendOtpRateLimit: m.rate, recordSendOtp: m.record }))
vi.mock('@/lib/auth/system-owners', () => ({ isSystemOwnerEmail: m.isSystem }))
vi.mock('@/lib/shared/ecom-emails', () => ({ sendOwnerOTPEmail: m.send }))
vi.mock('@controller/lib/ecom/phone-auth', () => ({ EMAIL_RE: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, readPhoneTicket: m.readPhoneTicket }))

import { POST } from '@controller/app/api/(ecom)/ecom/auth/phone/email/send-otp/route'

const req = (body: unknown) =>
  new NextRequest('https://ecom.jeffistores.in/api/ecom/auth/phone/email/send-otp', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })

describe('POST /api/ecom/auth/phone/email/send-otp', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.readPhoneTicket.mockResolvedValue('+919876543210')
    m.rate.mockResolvedValue({ allowed: true, nextCooldown: 30 })
    m.send.mockResolvedValue({ success: true })
    m.isSystem.mockReturnValue(false)
  })

  it('410s an expired or unknown ticket and sends nothing', async () => {
    m.readPhoneTicket.mockResolvedValue(null)
    const res = await POST(req({ ticket: 't', email: 'o@acme.test' }))
    expect(res.status).toBe(410)
    expect(m.send).not.toHaveBeenCalled()
  })

  it('400s a missing or malformed email', async () => {
    expect((await POST(req({ ticket: 't' }))).status).toBe(400)
    expect((await POST(req({ ticket: 't', email: 'nope' }))).status).toBe(400)
    expect((await POST(req({ ticket: 't', email: 42 }))).status).toBe(400)
    expect(m.store).not.toHaveBeenCalled()
  })

  it('400s a system owner address', async () => {
    m.isSystem.mockReturnValue(true)
    const res = await POST(req({ ticket: 't', email: 'sys@jeffistores.in' }))
    expect(res.status).toBe(400)
    expect(m.send).not.toHaveBeenCalled()
  })

  it('429s with Retry-After while rate limited', async () => {
    m.rate.mockResolvedValue({ allowed: false, retryAfter: 42 })
    const res = await POST(req({ ticket: 't', email: 'o@acme.test' }))
    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('42')
    expect(m.send).not.toHaveBeenCalled()
  })

  it('emails a code to the lower-cased address and never echoes the code', async () => {
    const res = await POST(req({ ticket: 't', email: '  O@Acme.test ' }))
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({ message: 'OTP sent', email: 'o@acme.test', nextCooldown: 30 })
    expect(text).not.toContain('123456')
    expect(m.store).toHaveBeenCalledWith('o@acme.test', '123456')
    expect(m.send).toHaveBeenCalledWith('o@acme.test', '123456', null)
    expect(m.record).toHaveBeenCalledWith('o@acme.test')
  })

  it('500s without counting the send when the email fails', async () => {
    m.send.mockResolvedValue({ success: false })
    expect((await POST(req({ ticket: 't', email: 'o@acme.test' }))).status).toBe(500)
    expect(m.record).not.toHaveBeenCalled()
  })
})
