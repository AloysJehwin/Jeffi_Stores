import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/otp', () => ({
  generateOTP: vi.fn(() => '123456'),
  storeOTP: vi.fn(),
  checkSendOtpRateLimit: vi.fn(),
  recordSendOtp: vi.fn(),
  verifyOTP: vi.fn(),
  deleteOTP: vi.fn(),
  resetSendOtpCounter: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/email', () => ({ sendAdminOTPEmail: vi.fn() }))
vi.mock('@/lib/auth/admin-identity', () => ({ resolveAdminByEmail: vi.fn(), enforceCertGate: vi.fn() }))
vi.mock('@/lib/auth/admin-login', () => ({
  continueAfterIdentity: vi.fn(),
  passkeyIdentity: vi.fn(),
  verifySecondFactorCode: vi.fn(),
  verifySecondFactorPasskey: vi.fn(),
}))
vi.mock('@/lib/auth/account-security', () => ({ stepUpChallenge: vi.fn(), stepUpVerify: vi.fn() }))
vi.mock('@/lib/auth/admin-session-auth', () => ({ isControllerSession: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))

import { GET, POST } from '@controller/app/api/(controller)/controller/auth/[action]/route'
import { checkSendOtpRateLimit, storeOTP, verifyOTP } from '@/lib/auth/otp'
import { sendAdminOTPEmail } from '@/lib/email'
import { resolveAdminByEmail, enforceCertGate } from '@/lib/auth/admin-identity'
import { continueAfterIdentity, passkeyIdentity, verifySecondFactorCode } from '@/lib/auth/admin-login'
import { stepUpChallenge, stepUpVerify } from '@/lib/auth/account-security'
import { isControllerSession } from '@/lib/auth/admin-session-auth'
import { authenticateAdmin } from '@/lib/auth/jwt'

const call = (action: string, body: unknown = {}) =>
  POST(new NextRequest(`http://controller.localhost/api/controller/auth/${action}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), {
    params: Promise.resolve({ action }),
  })
const owner = { id: 'a1', user_id: 'u1', role: 'administrator', email: 'admin@jeffistores.in', first_name: 'A', scopes: [], mfa_enabled: true, last_name: null, google_id: null }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(checkSendOtpRateLimit).mockResolvedValue({ allowed: true, retryAfter: 0, nextCooldown: 30 })
  vi.mocked(enforceCertGate).mockResolvedValue({ ok: true, certCN: 'cn' })
  vi.mocked(continueAfterIdentity).mockResolvedValue(NextResponse.json({ mfa_required: true }))
})

describe('controller sign-in', () => {
  it('sends an email code only to a controller owner', async () => {
    vi.mocked(resolveAdminByEmail).mockResolvedValue({ ...owner, email: 'someone@store.in' } as never)
    const refused = await call('email-start', { email: 'someone@store.in' })
    expect(refused.status).toBe(403)
    expect(sendAdminOTPEmail).not.toHaveBeenCalled()

    vi.mocked(resolveAdminByEmail).mockResolvedValue(owner as never)
    const res = await call('email-start', { email: 'admin@jeffistores.in' })
    expect(res.status).toBe(200)
    expect(storeOTP).toHaveBeenCalledWith('admin@jeffistores.in', '123456')
    expect(sendAdminOTPEmail).toHaveBeenCalled()
  })

  it('refuses a store-scoped or non-administrator account', async () => {
    vi.mocked(resolveAdminByEmail).mockResolvedValue({ ...owner, role: 'super_admin' } as never)
    expect((await call('email-start', { email: 'admin@jeffistores.in' })).status).toBe(403)
  })

  it('keeps the certificate gate', async () => {
    vi.mocked(resolveAdminByEmail).mockResolvedValue(owner as never)
    vi.mocked(enforceCertGate).mockResolvedValue({ ok: false, status: 403, error: 'Certificate not recognized' })
    const res = await call('email-start', { email: 'admin@jeffistores.in' })
    expect(res.status).toBe(403)
    expect((await res.json()).error).toMatch(/Certificate/)
  })

  it('hands a verified email code to the second step on the controller surface', async () => {
    vi.mocked(verifyOTP).mockResolvedValue({ valid: true, message: '' })
    vi.mocked(resolveAdminByEmail).mockResolvedValue(owner as never)
    await call('email-verify', { email: 'admin@jeffistores.in', code: '654321' })
    expect(vi.mocked(continueAfterIdentity).mock.calls[0][2]).toEqual({ identity: 'email_otp', certCN: 'cn', surface: 'controller' })
  })

  it('rejects a wrong email code', async () => {
    vi.mocked(verifyOTP).mockResolvedValue({ valid: false, message: 'Invalid code' })
    const res = await call('email-verify', { email: 'admin@jeffistores.in', code: '111111' })
    expect(res.status).toBe(401)
    expect(continueAfterIdentity).not.toHaveBeenCalled()
  })

  it('accepts only an authenticator code at the code step', async () => {
    vi.mocked(verifySecondFactorCode).mockResolvedValue(NextResponse.json({ success: true }))
    await call('verify', { ticket: 't', code: 'ABCDE-12345', method: 'recovery_code' })
    expect(vi.mocked(verifySecondFactorCode).mock.calls[0][1]).toEqual({ ticket: 't', code: 'ABCDE-12345', method: 'totp' })
    expect(vi.mocked(verifySecondFactorCode).mock.calls[0][2]).toBe('controller')
  })

  it('runs passkey identity through the owner gate', async () => {
    let verdict: unknown
    vi.mocked(passkeyIdentity).mockImplementation(async (_r, _b, surface, gate) => {
      expect(surface).toBe('controller')
      verdict = await gate({ ...owner, email: 'x@y.in' } as never)
      return NextResponse.json({})
    })
    await call('passkey', {})
    expect(verdict).toMatchObject({ ok: false, status: 403 })
  })

  it('serves step-ups only to a controller session', async () => {
    const stepReq = () => new NextRequest('http://controller.localhost/api/controller/auth/step-up')
    vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [], sessionId: 's1' } as never)
    vi.mocked(isControllerSession).mockResolvedValue(false)
    expect((await GET(stepReq(), { params: Promise.resolve({ action: 'step-up' }) })).status).toBe(401)
    expect((await call('step-up', { method: 'totp', code: '123456' })).status).toBe(401)

    vi.mocked(isControllerSession).mockResolvedValue(true)
    vi.mocked(stepUpChallenge).mockResolvedValue(NextResponse.json({ methods: ['totp'] }))
    vi.mocked(stepUpVerify).mockResolvedValue(NextResponse.json({ ok: true }))
    expect((await GET(stepReq(), { params: Promise.resolve({ action: 'step-up' }) })).status).toBe(200)
    await call('step-up', { method: 'totp', code: '123456' })
    expect(vi.mocked(stepUpVerify).mock.calls[0][3]).toBe('controller')
  })

  it('answers 404 for anything else', async () => {
    expect((await call('nope')).status).toBe(404)
    expect((await GET(new NextRequest('http://controller.localhost/api/controller/auth/x'), { params: Promise.resolve({ action: 'x' }) })).status).toBe(404)
  })
})
