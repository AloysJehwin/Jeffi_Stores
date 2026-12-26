import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

// A shopper signing up in a store in Europe starts opted out of marketing mail (§ 7 UWG) and may leave the birth date
// empty; in India as today.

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

const signUp = (phone: string, dateOfBirth: string | undefined = '1990-05-15', headers: Record<string, string> = {}) =>
  POST(
    new NextRequest('http://localhost/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ email: 'new@example.com', firstName: 'Jane', lastName: 'Doe', phone, dateOfBirth }),
    }) as any
  )
const insert = () => vi.mocked(db.queryOne).mock.calls.find(c => String(c[0]).includes('INSERT INTO users'))
const insertSql = () => String(insert()?.[0])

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

describe('POST /api/auth/signup language', () => {
  it('saves the language of the page on the new account, before the welcome mail reads it', async () => {
    m.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    expect((await signUp('+49 151 12345678', '1990-05-15', { 'x-jeffi-locale': 'de' })).status).toBe(200)
    expect(insertSql()).toMatch(/marketing_opt_out, preferred_locale\)/)
    expect(insertSql()).toMatch(/\$8, true, \$9\)/)
    expect((insert()?.[1] as unknown[])[8]).toBe('de')

    vi.mocked(db.queryOne).mockClear()
    m.region = INDIA_REGION
    await signUp('9876543210', '1990-05-15', { 'x-jeffi-locale': 'hi' })
    expect(insertSql()).toMatch(/date_of_birth, preferred_locale\)/)
    expect(insertSql()).toMatch(/\$8, \$9\)/)
    expect((insert()?.[1] as unknown[])[8]).toBe('hi')
  })

  it('writes the account as before on the pages in the first language of the store', async () => {
    m.region = INDIA_REGION
    await signUp('9876543210', '1990-05-15', { 'accept-language': 'hi-IN' })
    expect(insertSql()).not.toContain('preferred_locale')
    expect(insert()?.[1]).toHaveLength(8)
  })
})

describe('POST /api/auth/signup birth date', () => {
  const store = (country: string) => ({ country, isIndia: country === 'IN', ...defaultsForCountry(country) })

  it('may be left empty in a store in Europe, but a wrong one is refused', async () => {
    m.region = store('DE')
    expect((await signUp('+49 151 12345678', '')).status).toBe(200)
    expect((insert()?.[1] as unknown[])[7]).toBeNull()
    expect((await signUp('+49 151 12345678', '2999-01-01')).status).toBe(400)
  })

  it('is required everywhere else', async () => {
    for (const [country, phone] of [['IN', '9876543210'], ['US', '+1 201 555 0123']]) {
      m.region = store(country)
      expect((await signUp(phone, '')).status).toBe(400)
    }
    expect(insert()).toBeUndefined()
  })
})
