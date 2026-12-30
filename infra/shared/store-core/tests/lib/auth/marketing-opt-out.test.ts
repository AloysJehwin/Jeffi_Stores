import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

// A new account in a store in Europe starts opted out of marketing mail; elsewhere the INSERT is as it was.

const db = vi.hoisted(() => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/shared/db', () => db)
vi.mock('next/headers', () => ({ cookies: async () => ({ get: vi.fn(), set: vi.fn() }), headers: async () => new Headers() }))
vi.mock('@/lib/auth/issue-session', () => ({ issueUserToken: vi.fn(async () => ({ sid: 's1' })), USER_SESSION_TTL_S: 60 }))
vi.mock('@/lib/auth/session-signals-request', () => ({ extractSessionSignals: () => ({}) }))
vi.mock('@/lib/auth/cookie-domain', () => ({ cookieDomainOption: () => ({}) }))
vi.mock('@/lib/auth/otp', () => ({ deleteOTP: vi.fn(), isOTPVerified: vi.fn() }))
vi.mock('@/lib/shared/activity', () => ({ logActivity: vi.fn(async () => undefined) }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: vi.fn(async () => undefined) }))
vi.mock('@/lib/shared/s3', () => ({ uploadAvatarImage: vi.fn() }))
vi.mock('@/lib/referrals/attribute', () => ({ attributeReferral: vi.fn() }))
vi.mock('@/lib/referrals/cookie', () => ({ readReferralCookie: () => null, clearReferralCookie: vi.fn() }))
vi.mock('@/lib/legals/policies', () => ({ POLICY_VERSION: 'v1' }))

import { optOutFragments } from '@/lib/auth/marketing-opt-out'
import { completeSocialSignup } from '@/lib/auth/social/account'
import type { SocialProfile } from '@/lib/auth/social/types'
import { invalidateStoreRegionCache } from '@/lib/region/store-region-server'

const req = { headers: new Headers({ host: 'store.test' }) } as unknown as NextRequest
const profile = { subject: 'sub-1', email: 'asha@example.com', emailVerified: true, picture: null } as SocialProfile
const person = { firstName: 'Asha', lastName: 'R', dateOfBirth: '1990-05-01' }
const storeIn = (country: string) => db.queryMany.mockResolvedValue([{ key: 'store_country', value: country }])
const insertSql = () => String(db.queryOne.mock.calls.find(c => String(c[0]).includes('INSERT INTO users'))?.[0])

beforeEach(() => {
  vi.clearAllMocks()
  invalidateStoreRegionCache()
  db.query.mockResolvedValue({ rows: [] })
  db.queryMany.mockResolvedValue([])
  db.queryOne.mockImplementation(async (sql: string, p: unknown[]) => (sql.includes('INSERT INTO users') ? { id: 'u1', email: p[0], phone: p[3] } : null))
})

describe('optOutFragments', () => {
  it('adds the opt-out column for a store in Europe', () => {
    for (const country of ['DE', 'FR', 'GB']) expect(optOutFragments(country)).toEqual({ column: ', marketing_opt_out', value: ', true' })
  })

  it('adds nothing for India, the US or an unknown country', () => {
    for (const country of ['IN', 'US', '', null, undefined]) expect(optOutFragments(country)).toEqual({ column: '', value: '' })
  })
})

describe('a new social sign-up account', () => {
  it('starts opted out in a German store', async () => {
    storeIn('DE')
    expect(await completeSocialSignup(req, 'store', 'facebook', profile, { ...person, phone: '+4915112345678' })).toMatchObject({ ok: true })
    expect(insertSql()).toMatch(/date_of_birth, marketing_opt_out\)/)
    expect(insertSql()).toMatch(/\$9, true\)/)
  })

  it('is created as before in an Indian store', async () => {
    storeIn('IN')
    expect(await completeSocialSignup(req, 'store', 'facebook', profile, { ...person, phone: '9876543210' })).toMatchObject({ ok: true })
    expect(insertSql()).not.toContain('marketing_opt_out')
    expect(insertSql()).toMatch(/date_of_birth\)/)
    expect(insertSql()).toMatch(/\$9\)/)
  })
})
