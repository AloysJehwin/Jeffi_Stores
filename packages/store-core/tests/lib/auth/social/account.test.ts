import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const db = vi.hoisted(() => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
const jar = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@/lib/shared/db', () => db)
vi.mock('next/headers', () => ({ cookies: async () => jar, headers: async () => new Headers() }))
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

import { completeSocialSignup, type SocialSignupInput } from '@/lib/auth/social/account'
import type { SocialPortal, SocialProfile } from '@/lib/auth/social/types'
import { invalidateStoreRegionCache } from '@/lib/region/store-region-server'

const req = { headers: new Headers({ host: 'store.test' }) } as unknown as NextRequest
const profile = { subject: 'sub-1', email: 'asha@example.com', emailVerified: true, picture: null } as SocialProfile
const person = { firstName: 'Asha', lastName: 'R', dateOfBirth: '1990-05-01' }
const company = { companyName: 'Example GmbH', businessAddress: 'Beispielweg 1', industry: 'Retail' }

const signUp = (input: SocialSignupInput, portal: SocialPortal = 'store') => completeSocialSignup(req, portal, 'facebook', profile, { ...person, ...input })
const storeIn = (country: string) => db.queryMany.mockResolvedValue([{ key: 'store_country', value: country }])
const inserted = (table: string) => [...db.queryOne.mock.calls, ...db.query.mock.calls].find(c => String(c[0]).includes(`INSERT INTO ${table}`))?.[1]
const from = (headers: Record<string, string>, input: SocialSignupInput, portal: SocialPortal = 'store') =>
  completeSocialSignup({ headers: new Headers(headers) } as unknown as NextRequest, portal, 'facebook', profile, { ...person, ...input })

beforeEach(() => {
  vi.clearAllMocks()
  invalidateStoreRegionCache()
  db.query.mockResolvedValue({ rows: [] })
  db.queryMany.mockResolvedValue([])
  db.queryOne.mockImplementation(async (sql: string, p: unknown[]) => (sql.includes('INSERT INTO users') ? { id: 'u1', email: p[0], phone: p[3] } : null))
})

describe('completeSocialSignup in an Indian store', () => {
  it('saves ten digits and turns a foreign number away', async () => {
    expect(await signUp({ phone: '98765 43210' })).toMatchObject({ ok: true })
    expect(inserted('users')).toContain('9876543210')

    expect(await signUp({ phone: '+49 1511 2345678' })).toEqual({ ok: false, status: 400, error: 'Enter a valid 10-digit mobile number' })
  })

  it('needs the GST number of a business', async () => {
    expect(await signUp({ phone: '9876543210', ...company }, 'business')).toEqual({ ok: false, status: 400, error: 'All business fields are required' })
    expect(await signUp({ phone: '9876543210', ...company, gstNumber: '33aaaaa0000a1z5' }, 'business')).toMatchObject({ ok: true })
    expect(inserted('business_profiles')?.[2]).toBe('33AAAAA0000A1Z5')
  })

  it('turns a GST number away that is none, before anything is saved', async () => {
    const error = "This isn't a valid GSTIN. It has 15 characters, like 29ABCDE1234F1Z5."
    expect(await signUp({ phone: '9876543210', ...company, gstNumber: 'ABC123' }, 'business')).toEqual({ ok: false, status: 400, error })
    expect(db.queryOne).not.toHaveBeenCalled()
    // A shopper has no GST number to give.
    expect(await signUp({ phone: '9876543210', gstNumber: 'ABC123' })).toMatchObject({ ok: true })
  })
})

describe('the language of the page', () => {
  it('is saved on the new account', async () => {
    await from({ 'x-jeffi-locale': 'hi' }, { phone: '9876543210' })
    expect(inserted('users')).toHaveLength(10)
    expect(inserted('users')?.at(-1)).toBe('hi')
    expect(String(db.queryOne.mock.calls.at(-1)?.[0])).toMatch(/date_of_birth, preferred_locale\)[\s\S]*\$9, \$10\)/)
  })

  it('is the browser’s on the business portal, and nothing on the first language’s pages', async () => {
    await from({ 'accept-language': 'ta-IN,en;q=0.5' }, { phone: '9876543210', ...company, gstNumber: '33AAAAA0000A1Z5' }, 'business')
    expect(inserted('users')?.at(-1)).toBe('ta')
    db.queryOne.mockClear()
    await from({ 'accept-language': 'ta-IN' }, { phone: '9876543210' })
    expect(inserted('users')).toHaveLength(9)
  })
})

describe('the birth date', () => {
  it('may be left empty in a store in Europe only, and a wrong one is refused there too', async () => {
    const refused = { ok: false, status: 400, error: 'Enter a valid date of birth' }
    expect(await signUp({ phone: '9876543210', dateOfBirth: '' })).toEqual(refused)

    invalidateStoreRegionCache()
    storeIn('DE')
    expect(await signUp({ phone: '+4915112345678', dateOfBirth: '' })).toMatchObject({ ok: true })
    expect(inserted('users')).toContain(null)
    expect(await signUp({ phone: '+4915112345678', dateOfBirth: '2999-01-01' })).toEqual(refused)
  })
})

describe('completeSocialSignup in a store abroad', () => {
  beforeEach(() => {
    storeIn('DE')
  })

  it('saves a local or foreign number with its country code', async () => {
    expect(await signUp({ phone: '01511 2345678' })).toMatchObject({ ok: true })
    expect(inserted('users')).toContain('+4915112345678')

    db.queryOne.mockClear()
    expect(await signUp({ phone: '+1 201 555 0123' })).toMatchObject({ ok: true })
    expect(inserted('users')).toContain('+12015550123')
  })

  it('says nothing about ten digits when the number is wrong', async () => {
    expect(await signUp({ phone: '123' })).toEqual({ ok: false, status: 400, error: 'Enter a valid mobile number' })
  })

  it('takes a business without a tax number, and any tax number as it is', async () => {
    expect(await signUp({ phone: '+4915112345678', ...company }, 'business')).toMatchObject({ ok: true })
    expect(inserted('business_profiles')?.[2]).toBe('')
    db.query.mockClear()
    expect(await signUp({ phone: '+4915112345678', ...company, gstNumber: 'de123456789' }, 'business')).toMatchObject({ ok: true })
    expect(inserted('business_profiles')?.[2]).toBe('DE123456789')
  })
})
