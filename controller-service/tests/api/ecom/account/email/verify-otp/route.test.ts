import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ accountOwner: vi.fn(), verify: vi.fn(), del: vi.fn(), reset: vi.fn(), markEmailVerified: vi.fn() }))

vi.mock('@/lib/auth/otp', () => ({ verifyOTP: m.verify, deleteOTP: m.del, resetSendOtpCounter: m.reset }))
vi.mock('@/lib/tenant-registry', () => ({ markEmailVerified: m.markEmailVerified }))
vi.mock('@controller/lib/ecom/phone-auth', () => ({ accountOwner: m.accountOwner }))

import { POST } from '@controller/app/api/(ecom)/ecom/account/email/verify-otp/route'

const req = (body: unknown) =>
  new NextRequest('https://ecom.jeffistores.in/api/ecom/account/email/verify-otp', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })

describe('POST /api/ecom/account/email/verify-otp', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.accountOwner.mockResolvedValue({ id: 'o-1', email: 'o@acme.test', name: 'Priya' })
  })

  it('401s when signed out', async () => {
    m.accountOwner.mockResolvedValue(NextResponse.json({ error: 'Not signed in' }, { status: 401 }))
    expect((await POST(req({ code: '123456' }))).status).toBe(401)
    expect(m.verify).not.toHaveBeenCalled()
  })

  it('400s a missing code', async () => {
    expect((await POST(req({}))).status).toBe(400)
    expect(m.verify).not.toHaveBeenCalled()
  })

  it('400s a wrong code with the checker message and verifies nothing', async () => {
    m.verify.mockResolvedValue({ valid: false, message: 'Invalid OTP' })
    const res = await POST(req({ code: '000000' }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('Invalid OTP')
    expect(m.markEmailVerified).not.toHaveBeenCalled()
    expect(m.del).not.toHaveBeenCalled()
  })

  it('marks the email verified, burns the code and resets the send counter', async () => {
    m.verify.mockResolvedValue({ valid: true })
    const res = await POST(req({ code: 123456 }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ message: 'Email verified', emailVerified: true })
    expect(m.verify).toHaveBeenCalledWith('o@acme.test', '123456')
    expect(m.markEmailVerified).toHaveBeenCalledWith('o-1')
    expect(m.del).toHaveBeenCalledWith('o@acme.test')
    expect(m.reset).toHaveBeenCalledWith('o@acme.test')
  })

  it('500s and keeps the code when saving fails', async () => {
    m.verify.mockResolvedValue({ valid: true })
    m.markEmailVerified.mockRejectedValue(new Error('db'))
    expect((await POST(req({ code: '123456' }))).status).toBe(500)
    expect(m.del).not.toHaveBeenCalled()
  })
})
