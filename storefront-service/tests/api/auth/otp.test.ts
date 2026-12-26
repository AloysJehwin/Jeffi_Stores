/**
 * Tests for:
 *   POST /api/auth/send-otp   (src/app/api/auth/send-otp/route.ts)
 *   POST /api/auth/verify-otp (src/app/api/auth/verify-otp/route.ts)
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-hs256'

vi.mock('@/lib/auth/otp', () => ({
  generateOTP: vi.fn().mockReturnValue('123456'),
  storeOTP: vi.fn().mockResolvedValue(undefined),
  verifyOTP: vi.fn(),
  checkSendOtpRateLimit: vi.fn(),
  recordSendOtp: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/shared/db', () => ({
  queryOne: vi.fn(),
  query: vi.fn().mockResolvedValue({ rows: [] }),
}))

vi.mock('@/lib/email', () => ({
  sendOTPEmail: vi.fn(),
}))

vi.mock('@/lib/shared/sms', () => ({ sendOTPSMS: vi.fn().mockResolvedValue(true) }))
vi.mock('@/lib/shared/whatsapp', () => ({ sendOTPWhatsApp: vi.fn() }))

vi.mock('@/lib/legals/policies', () => ({
  POLICY_VERSION: 'v1',
}))

const region = vi.hoisted(() => ({ isIndia: true, country: 'IN' }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn(async () => region) }))

import { POST as sendOtpPOST } from '@storefront/app/api/(public)/auth/send-otp/route'
import { POST as verifyOtpPOST } from '@storefront/app/api/(public)/auth/verify-otp/route'
import * as otpLib from '@/lib/auth/otp'
import * as db from '@/lib/shared/db'
import * as emailLib from '@/lib/email'
import { sendOTPSMS } from '@/lib/shared/sms'
import { sendOTPWhatsApp } from '@/lib/shared/whatsapp'

// ── helpers ──────────────────────────────────────────────────────────────────

function sendRequest(body: object, headers: Record<string, string> = {}) {
  return new Request('http://localhost/api/auth/send-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

function verifyRequest(body: object) {
  return new Request('http://localhost/api/auth/verify-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const ALLOWED_RATE_LIMIT = { allowed: true, retryAfter: 0, nextCooldown: 30 }
const EXISTING_USER = { id: 'user-1', first_name: 'Jane', policies_accepted_version: 'v1' }

beforeEach(() => {
  vi.clearAllMocks()
})

// ── send-otp ─────────────────────────────────────────────────────────────────

describe('POST /api/auth/send-otp', () => {
  describe('input validation', () => {
    it('returns 400 when email is missing', async () => {
      const res = await sendOtpPOST(sendRequest({}) as any)
      expect(res.status).toBe(400)
      const body = await res.json()
      expect(body.error).toMatch(/required/i)
    })

    it('returns 400 for invalid email format', async () => {
      const res = await sendOtpPOST(sendRequest({ email: 'not-an-email' }) as any)
      expect(res.status).toBe(400)
      const body = await res.json()
      expect(body.error).toMatch(/invalid email/i)
    })
  })

  describe('rate limiting', () => {
    it('returns 429 when rate limit exceeded', async () => {
      vi.mocked(otpLib.checkSendOtpRateLimit).mockResolvedValue({
        allowed: false,
        retryAfter: 60,
        nextCooldown: 60,
      })

      const res = await sendOtpPOST(sendRequest({ email: 'user@example.com' }) as any)
      expect(res.status).toBe(429)
      const body = await res.json()
      expect(body.retryAfter).toBe(60)
    })
  })

  describe('login flow (isSignup: false)', () => {
    it('returns 404 when user not found on login attempt', async () => {
      vi.mocked(otpLib.checkSendOtpRateLimit).mockResolvedValue(ALLOWED_RATE_LIMIT)
      vi.mocked(db.queryOne).mockResolvedValue(null)

      const res = await sendOtpPOST(sendRequest({ email: 'unknown@example.com', isSignup: false }) as any)
      expect(res.status).toBe(404)
      const body = await res.json()
      expect(body.userNotFound).toBe(true)
    })

    it('returns 200 and sends OTP for known user', async () => {
      vi.mocked(otpLib.checkSendOtpRateLimit).mockResolvedValue(ALLOWED_RATE_LIMIT)
      vi.mocked(db.queryOne).mockResolvedValue(EXISTING_USER)
      vi.mocked(emailLib.sendOTPEmail).mockResolvedValue({ success: true } as any)

      const res = await sendOtpPOST(sendRequest({ email: 'user@example.com', isSignup: false }) as any)
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.message).toMatch(/sent/i)
      expect(body.email).toBe('user@example.com')
    })

    it('sends the code of a store outside India by email, whatever channel is asked for', async () => {
      vi.mocked(otpLib.checkSendOtpRateLimit).mockResolvedValue(ALLOWED_RATE_LIMIT)
      vi.mocked(db.queryOne).mockResolvedValue({ ...EXISTING_USER, phone: '+4915112345678', phone_verified: true })
      vi.mocked(emailLib.sendOTPEmail).mockResolvedValue({ success: true } as any)
      const ask = () => sendOtpPOST(sendRequest({ email: 'user@example.com', phone: '+4915112345678', channel: 'sms', isSignup: false }) as any)
      Object.assign(region, { isIndia: false, country: 'DE' })
      expect((await ask()).status).toBe(200)
      expect(emailLib.sendOTPEmail).toHaveBeenCalledTimes(1)
      expect(sendOTPSMS).not.toHaveBeenCalled()
      Object.assign(region, { isIndia: true, country: 'IN' })
      await ask()
      expect(sendOTPSMS).toHaveBeenCalledTimes(1)
    })

    it('sets requiresPolicyAcceptance when policy version differs', async () => {
      vi.mocked(otpLib.checkSendOtpRateLimit).mockResolvedValue(ALLOWED_RATE_LIMIT)
      vi.mocked(db.queryOne).mockResolvedValue({ ...EXISTING_USER, policies_accepted_version: 'v0' })
      vi.mocked(emailLib.sendOTPEmail).mockResolvedValue({ success: true } as any)

      const res = await sendOtpPOST(sendRequest({ email: 'user@example.com', isSignup: false }) as any)
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.requiresPolicyAcceptance).toBe(true)
    })
  })

  describe('signup flow (isSignup: true)', () => {
    it('returns 400 when email already registered on signup attempt', async () => {
      vi.mocked(otpLib.checkSendOtpRateLimit).mockResolvedValue(ALLOWED_RATE_LIMIT)
      vi.mocked(db.queryOne).mockResolvedValue({ id: 'existing-1' })

      const res = await sendOtpPOST(sendRequest({ email: 'taken@example.com', isSignup: true }) as any)
      expect(res.status).toBe(400)
      const body = await res.json()
      expect(body.userExists).toBe(true)
    })

    it('returns 200 with requiresPolicyAcceptance:true for new signup', async () => {
      vi.mocked(otpLib.checkSendOtpRateLimit).mockResolvedValue(ALLOWED_RATE_LIMIT)
      vi.mocked(db.queryOne).mockResolvedValue(null)
      vi.mocked(emailLib.sendOTPEmail).mockResolvedValue({ success: true } as any)

      const res = await sendOtpPOST(sendRequest({ email: 'new@example.com', isSignup: true }) as any)
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.requiresPolicyAcceptance).toBe(true)
    })
  })

  describe('where the code goes', () => {
    const OWN_NUMBER = { ...EXISTING_USER, phone: '9876543210', phone_verified: true }
    const NAMED = '+919000000001'

    beforeEach(() => {
      vi.mocked(otpLib.checkSendOtpRateLimit).mockResolvedValue(ALLOWED_RATE_LIMIT)
      vi.mocked(emailLib.sendOTPEmail).mockResolvedValue({ success: true } as any)
      vi.mocked(sendOTPSMS).mockResolvedValue(true)
      vi.mocked(sendOTPWhatsApp).mockResolvedValue(true)
    })

    it.each([
      ['sms', sendOTPSMS],
      ['whatsapp', sendOTPWhatsApp],
    ])("%s reaches the account's verified number, whatever number the request names", async (channel, send) => {
      vi.mocked(db.queryOne).mockResolvedValue(OWN_NUMBER)
      const res = await sendOtpPOST(sendRequest({ identifier: 'user@example.com', channel, phone: NAMED }) as any)
      expect(res.status).toBe(200)
      expect((await res.json()).channel).toBe(channel)
      expect(send).toHaveBeenCalledWith({ phone: '9876543210', otp: '123456' })
    })

    it('goes to the email when the account has no verified number', async () => {
      vi.mocked(db.queryOne).mockResolvedValue({ ...OWN_NUMBER, phone_verified: false })
      const res = await sendOtpPOST(sendRequest({ identifier: 'user@example.com', channel: 'sms' }) as any)
      expect(res.status).toBe(200)
      expect((await res.json()).channel).toBe('email')
      expect(emailLib.sendOTPEmail).toHaveBeenCalledWith('user@example.com', '123456', undefined, null)
      expect(sendOTPSMS).not.toHaveBeenCalled()
    })

    it.each([
      ['sign-in', { identifier: 'user@example.com' }, { ...OWN_NUMBER, phone_verified: false }],
      ['sign-up', { email: 'new@example.com', isSignup: true }, null],
    ])('a %s that names a number of its own is asked to choose email', async (_kind, body, row) => {
      vi.mocked(db.queryOne).mockResolvedValue(row)
      const res = await sendOtpPOST(sendRequest({ ...body, channel: 'whatsapp', phone: NAMED }) as any)
      expect(res.status).toBe(400)
      expect((await res.json()).error).toMatch(/choose email/i)
      expect(otpLib.storeOTP).not.toHaveBeenCalled()
      expect(sendOTPWhatsApp).not.toHaveBeenCalled()
    })

    it('names the language of the page, for whoever has none saved', async () => {
      vi.mocked(db.queryOne).mockResolvedValue(null)
      await sendOtpPOST(sendRequest({ email: 'new@example.com', isSignup: true }, { 'x-jeffi-locale': 'de' }) as any)
      expect(emailLib.sendOTPEmail).toHaveBeenLastCalledWith('new@example.com', '123456', undefined, 'de')
      await sendOtpPOST(sendRequest({ email: 'new@example.com', isSignup: true, userType: 'business' }, { 'accept-language': 'hi-IN' }) as any)
      expect(emailLib.sendOTPEmail).toHaveBeenLastCalledWith('new@example.com', '123456', undefined, 'hi')
    })

    it('is kept under the door it was asked for', async () => {
      vi.mocked(db.queryOne).mockImplementation(async (sql: string) => (sql.includes('phone_verified') ? OWN_NUMBER : null))
      await sendOtpPOST(sendRequest({ email: 'User@Example.com' }) as any)
      await sendOtpPOST(sendRequest({ email: 'user@example.com', userType: 'business' }) as any)
      await sendOtpPOST(sendRequest({ email: 'user@example.com', isSignup: true }) as any)
      expect(vi.mocked(otpLib.storeOTP).mock.calls.map(c => c[0])).toEqual([
        'shop:customer:user@example.com',
        'shop:business:user@example.com',
        'shop:signup:user@example.com',
      ])
    })
  })

  describe('email delivery failure', () => {
    it('returns 500 when email sending fails', async () => {
      vi.mocked(otpLib.checkSendOtpRateLimit).mockResolvedValue(ALLOWED_RATE_LIMIT)
      vi.mocked(db.queryOne).mockResolvedValue(EXISTING_USER)
      vi.mocked(emailLib.sendOTPEmail).mockResolvedValue({ success: false } as any)

      const res = await sendOtpPOST(sendRequest({ email: 'user@example.com', isSignup: false }) as any)
      expect(res.status).toBe(500)
      const body = await res.json()
      expect(body.error).toMatch(/failed to send/i)
    })
  })
})

// ── verify-otp ───────────────────────────────────────────────────────────────

describe('POST /api/auth/verify-otp', () => {
  describe('missing fields', () => {
    it('returns 400 when email is missing', async () => {
      const res = await verifyOtpPOST(verifyRequest({ otp: '123456' }) as any)
      expect(res.status).toBe(400)
      const body = await res.json()
      expect(body.error).toMatch(/required/i)
    })

    it('returns 400 when otp is missing', async () => {
      const res = await verifyOtpPOST(verifyRequest({ email: 'user@example.com' }) as any)
      expect(res.status).toBe(400)
      const body = await res.json()
      expect(body.error).toMatch(/required/i)
    })
  })

  describe('wrong OTP', () => {
    it('returns 400 for invalid OTP', async () => {
      vi.mocked(otpLib.verifyOTP).mockResolvedValue({ valid: false, message: 'Invalid or expired OTP' })

      const res = await verifyOtpPOST(verifyRequest({ email: 'user@example.com', otp: '000000' }) as any)
      expect(res.status).toBe(400)
      const body = await res.json()
      expect(body.error).toBe('Invalid or expired OTP')
    })

    it('returns 400 for expired OTP', async () => {
      vi.mocked(otpLib.verifyOTP).mockResolvedValue({ valid: false, message: 'OTP has expired' })

      const res = await verifyOtpPOST(verifyRequest({ email: 'user@example.com', otp: '123456' }) as any)
      expect(res.status).toBe(400)
      const body = await res.json()
      expect(body.error).toBe('OTP has expired')
    })
  })

  describe('correct OTP', () => {
    it('returns 200 with valid:true on correct OTP', async () => {
      vi.mocked(otpLib.verifyOTP).mockResolvedValue({ valid: true, message: 'OTP verified' })

      const res = await verifyOtpPOST(verifyRequest({ email: 'user@example.com', otp: '123456' }) as any)
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.valid).toBe(true)
      expect(body.message).toBe('OTP verified')
      expect(otpLib.verifyOTP).toHaveBeenCalledWith('shop:signup:user@example.com', '123456')
    })
  })
})
