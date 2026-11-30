import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ accountOwner: vi.fn(), verifyPhoneOTP: vi.fn(), setOwnerPhone: vi.fn(), attach: vi.fn() }))

vi.mock('@/lib/auth/otp', () => ({ verifyPhoneOTP: m.verifyPhoneOTP }))
vi.mock('@/lib/tenant-registry', () => ({
  setOwnerPhone: m.setOwnerPhone,
  normalizeOwnerPhone: (raw: string) => {
    const d = raw.replace(/\D/g, '').slice(-10)
    return d.length === 10 ? { e164: `+91${d}`, local: d } : null
  },
}))
vi.mock('@controller/lib/ecom/phone-auth', () => ({ accountOwner: m.accountOwner }))
vi.mock('@controller/lib/outreach/claim', () => ({ attachOutreachSitesByPhone: m.attach }))

import { POST } from '@controller/app/api/(ecom)/ecom/account/phone/verify-otp/route'

const req = (body: unknown) =>
  new NextRequest('https://ecom.jeffistores.in/api/ecom/account/phone/verify-otp', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })

describe('POST /api/ecom/account/phone/verify-otp', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.accountOwner.mockResolvedValue({ id: 'o-1', email: 'o@acme.test', name: 'Priya' })
    m.verifyPhoneOTP.mockResolvedValue({ valid: true })
    m.setOwnerPhone.mockResolvedValue({ ok: true })
  })

  it('401s when signed out', async () => {
    m.accountOwner.mockResolvedValue(NextResponse.json({ error: 'Not signed in' }, { status: 401 }))
    expect((await POST(req({ phone: '9876543210', code: '123456' }))).status).toBe(401)
    expect(m.verifyPhoneOTP).not.toHaveBeenCalled()
  })

  it('400s a missing number or code', async () => {
    expect((await POST(req({ phone: '9876543210' }))).status).toBe(400)
    expect((await POST(req({ code: '123456' }))).status).toBe(400)
    expect((await POST(req({ phone: '123', code: '123456' }))).status).toBe(400)
    expect(m.verifyPhoneOTP).not.toHaveBeenCalled()
  })

  it('400s a wrong code with the checker message and saves nothing', async () => {
    m.verifyPhoneOTP.mockResolvedValue({ valid: false, message: 'Invalid OTP' })
    const res = await POST(req({ phone: '9876543210', code: '000000' }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('Invalid OTP')
    expect(m.setOwnerPhone).not.toHaveBeenCalled()
  })

  it('409s when the number is taken at save time', async () => {
    m.setOwnerPhone.mockResolvedValue({ ok: false })
    const res = await POST(req({ phone: '9876543210', code: '123456' }))
    expect(res.status).toBe(409)
    expect(m.attach).not.toHaveBeenCalled()
  })

  it('saves the phone as verified, attaches outreach sites and never echoes the code', async () => {
    const res = await POST(req({ phone: '98765 43210', code: 123456 }))
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({ message: 'Mobile number verified', phone: '+919876543210', phoneVerified: true })
    expect(text).not.toContain('123456')
    expect(m.verifyPhoneOTP).toHaveBeenCalledWith('9876543210', '123456')
    expect(m.setOwnerPhone).toHaveBeenCalledWith('o-1', '+919876543210', { verified: true })
    expect(m.attach).toHaveBeenCalledWith('o-1', '+919876543210')
  })

  it('500s when something throws', async () => {
    m.setOwnerPhone.mockRejectedValue(new Error('db'))
    expect((await POST(req({ phone: '9876543210', code: '123456' }))).status).toBe(500)
  })
})
