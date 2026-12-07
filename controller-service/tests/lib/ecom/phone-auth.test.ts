import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const m = vi.hoisted(() => ({
  query: vi.fn(),
  deliver: vi.fn(),
  incr: vi.fn(),
  rate: vi.fn(),
}))

vi.mock('@/lib/shared/redis', () => ({ default: { incr: m.incr, expire: vi.fn(), set: vi.fn(), get: vi.fn(), del: vi.fn() } }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }))
vi.mock('@/lib/auth/owner-session', () => ({ OWNER_COOKIE: 'owner_sid', resolveOwnerSession: vi.fn() }))
vi.mock('@/lib/auth/session-signals-request', () => ({ extractSessionSignals: () => ({}) }))
vi.mock('@/lib/auth/otp', () => ({
  checkSendPhoneOtpRateLimit: m.rate,
  generateOTP: () => '123456',
  recordSendPhoneOtp: vi.fn(),
  storePhoneOTP: vi.fn(),
}))
vi.mock('@/lib/auth/phone-otp-delivery', () => ({ deliverPhoneOtp: m.deliver }))
vi.mock('@/lib/auth/system-owners', () => ({ isSystemOwnerEmail: (e: string) => e.startsWith('outreach@') }))
vi.mock('@/lib/tenant-registry', () => ({
  controlPlanePool: () => ({ query: m.query }),
  normalizeOwnerPhone: (raw: string) => {
    const d = String(raw).replace(/\D/g, '').slice(-10)
    return /^[6-9]\d{9}$/.test(d) ? { e164: `+91${d}`, local: d } : null
  },
}))

import { accountHintForPhone, sendPhoneCode } from '@controller/lib/ecom/phone-auth'

const req = () => new NextRequest('https://ecom.jeffistores.in/api/ecom/auth/phone/send-otp', { method: 'POST', headers: { 'x-forwarded-for': '1.2.3.4' } })

beforeEach(() => {
  vi.clearAllMocks()
  m.incr.mockResolvedValue(1)
  m.rate.mockResolvedValue({ allowed: true, nextCooldown: 30 })
  m.deliver.mockResolvedValue('whatsapp')
})

describe('sendPhoneCode', () => {
  it('sends the code from the ecom number', async () => {
    const out = await sendPhoneCode(req(), '9876543210', { email: 'o@acme.test', name: 'Priya' })
    expect(m.deliver).toHaveBeenCalledWith({ phone: '9876543210', otp: '123456', email: 'o@acme.test', name: 'Priya', audience: 'ecom' })
    expect(out.res.status).toBe(200)
    expect(await out.res.json()).toEqual({ message: 'OTP sent', channel: 'whatsapp', nextCooldown: 30 })
  })

  it('500s when no channel delivered it', async () => {
    m.deliver.mockResolvedValue(null)
    expect((await sendPhoneCode(req(), '9876543210')).res.status).toBe(500)
  })
})

describe('accountHintForPhone', () => {
  it('masks the email of the account the number is loosely tied to', async () => {
    m.query.mockResolvedValue({ rows: [{ email: 'alice@gmail.com' }] })
    expect(await accountHintForPhone('+919876543210')).toBe('al•••@gmail.com')
    expect(m.query.mock.calls[0][1]).toEqual(['+919876543210', '9876543210'])
    expect(String(m.query.mock.calls[0][0])).toMatch(/phone_verified_at IS NULL/)
    expect(String(m.query.mock.calls[0][0])).toContain(`regexp_replace(c.phone, '\\D', '', 'g')`)
  })

  it('gives nothing when no account has the number', async () => {
    m.query.mockResolvedValue({ rows: [] })
    expect(await accountHintForPhone('+919876543210')).toBeNull()
  })

  it('never points at the outreach system owner', async () => {
    m.query.mockResolvedValue({ rows: [{ email: 'outreach@jeffistores.in' }] })
    expect(await accountHintForPhone('+919876543210')).toBeNull()
  })

  it('gives nothing when the lookup fails or the number is not one', async () => {
    m.query.mockRejectedValue(new Error('db'))
    expect(await accountHintForPhone('+919876543210')).toBeNull()
    expect(await accountHintForPhone('12')).toBeNull()
  })
})
