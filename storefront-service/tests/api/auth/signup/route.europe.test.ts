import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

// A shopper signing up in a store in Europe starts opted out of marketing mail (§ 7 UWG); in India as today.

const m = vi.hoisted(() => {
  process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-hs256'
  return { region: undefined as any, cookies: { get: vi.fn().mockReturnValue(undefined), set: vi.fn(), delete: vi.fn() } }
})
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => m.region }))
vi.mock('@/lib/auth/otp', () => ({
  isOTPVerified: vi.fn(async () => true),
  deleteOTP: vi.fn(async () => undefined),
  resetSendOtpCounter: vi.fn(async () => undefined),
}))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(), query: vi.fn(async () => ({ rows: [] })), queryMany: vi.fn(async () => []) }))
vi.mock('@/lib/auth/issue-session', () => ({ issueUserToken: vi.fn(async () => ({ sid: 'user-sid' })), USER_SESSION_TTL_S: 60 }))
vi.mock('@/lib/email', () => ({ sendWelcomeEmail: vi.fn(async () => undefined) }))
vi.mock('@/lib/shared/activity', () => ({ logActivity: vi.fn(async () => undefined) }))
vi.mock('@/lib/auth/cookie-domain', () => ({ cookieDomainOption: vi.fn(() => ({})) }))
vi.mock('@/lib/legals/policies', () => ({ POLICY_VERSION: 'v1' }))
vi.mock('@/lib/referrals/attribute', () => ({ attributeReferral: vi.fn(async () => ({ status: 'joined', referrerUserId: 'ref' })) }))
vi.mock('next/headers', () => ({ cookies: vi.fn(async () => m.cookies) }))

import { POST } from '@storefront/app/api/(public)/auth/signup/route'
import * as db from '@/lib/shared/db'

const signUp = (phone: string) =>
  POST(
    new NextRequest('http://localhost/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'new@example.com', firstName: 'Jane', lastName: 'Doe', phone, dateOfBirth: '1990-05-15' }),
    }) as any
  )
const insertSql = () => String(vi.mocked(db.queryOne).mock.calls.find(c => String(c[0]).includes('INSERT INTO users'))?.[0])

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(db.queryOne).mockImplementation((async (sql: string) =>
    sql.includes('INSERT INTO users') ? { id: 'new-user-1', email: 'new@example.com', first_name: 'Jane', last_name: 'Doe' } : null) as any)
})

describe('POST /api/auth/signup marketing default', () => {
  it('a German store’s new account starts opted out', async () => {
    m.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    const res = await signUp('+49 151 12345678')
    expect(res.status).toBe(200)
    expect(insertSql()).toMatch(/date_of_birth, marketing_opt_out\)/)
    expect(insertSql()).toMatch(/\$8, true\)/)
  })

  it('an Indian store’s new account is created as today', async () => {
    m.region = INDIA_REGION
    const res = await signUp('9876543210')
    expect(res.status).toBe(200)
    expect(insertSql()).not.toContain('marketing_opt_out')
    expect(insertSql()).toMatch(/date_of_birth\)/)
    expect(insertSql()).toMatch(/\$8\)/)
  })
})
