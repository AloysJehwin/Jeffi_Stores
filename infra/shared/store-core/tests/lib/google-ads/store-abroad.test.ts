import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ gate: vi.fn(), region: vi.fn(), queryMany: vi.fn(), queryOne: vi.fn() }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: m.gate }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: m.region }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: m.queryOne, queryMany: m.queryMany, getClient: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))

import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'
import { withCampaignPlan } from '@/lib/google-ads/manage-route'
import { countryTarget } from '@/lib/google-ads/country-targets'
import { INDIA } from '@/lib/google-ads/campaign-spec'
import { accountCurrency, accountZone, storeCallingCode } from '@/lib/google-ads/account-region'
import { createStoreAccount, newAccountSettings } from '@/lib/google-ads/account-create'
import { freeDeliveryCallout } from '@/lib/google-ads/assets'
import { suggestDailyBudget } from '@/lib/google-ads/manage-data'
import { count, money } from '@/lib/google-ads/format'
import { generateKeywordIdeas } from '@/lib/google-ads/keywords'
import { suggestGeo } from '@/lib/google-ads/geo'
import { toMembers } from '@/lib/google-ads/audiences/segments'
import { sha256Hex } from '@/lib/google-ads/conversions/hash'

const ADMIN = { adminId: 'a1', email: 'a@x.in', role: 'admin', scopes: [] } as any
const DE = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }

beforeEach(() => {
  vi.clearAllMocks()
  m.region.mockResolvedValue(INDIA_REGION)
  m.queryMany.mockResolvedValue([])
  m.queryOne.mockResolvedValue(null)
})

describe('campaign plan gate', () => {
  it("tells a store abroad its country can't have campaigns, and an Indian store which plan to buy", async () => {
    m.region.mockResolvedValue(DE)
    m.gate.mockResolvedValue({ allowed: false, plan: 'basic', upgradeRequired: null })
    const abroad = (await withCampaignPlan(ADMIN)) as NextResponse
    expect(abroad.status).toBe(403)
    expect(await abroad.json()).toEqual({ error: "Managing Google Ads campaigns isn't available in your store's country." })

    m.region.mockResolvedValue(INDIA_REGION)
    m.gate.mockResolvedValue({ allowed: false, plan: 'growth', upgradeRequired: 'pro' })
    const india = (await withCampaignPlan(ADMIN)) as NextResponse
    expect(await india.json()).toEqual({ error: 'Managing Google Ads campaigns needs the Pro plan.', upgradeRequired: 'pro' })

    m.gate.mockResolvedValue({ allowed: true, plan: 'pro', upgradeRequired: null })
    expect(await withCampaignPlan(ADMIN)).toBe(ADMIN)
  })
})

describe('whole-country locations', () => {
  it('maps an ISO code to its location, India as before', () => {
    expect(countryTarget('IN')).toEqual(INDIA)
    expect(countryTarget(' de ')).toEqual({ id: 'geoTargetConstants/2276', name: 'Germany' })
    expect(countryTarget('US')).toEqual({ id: 'geoTargetConstants/2840', name: 'United States' })
    expect(countryTarget('IS')).toBeNull()
    expect(countryTarget('constructor')).toBeNull()
    expect(countryTarget(null)).toBeNull()
  })

  it("asks Keyword Planner and place search about the store's country when none is given", async () => {
    m.region.mockResolvedValue(DE)
    const ads = { post: vi.fn(async () => ({ results: [] })), request: vi.fn(async () => ({ geoTargetConstantSuggestions: [] })) } as any
    await generateKeywordIdeas(ads, { seeds: ['bohrmaschine'] })
    expect((ads.post.mock.calls[0] as any)[1].geoTargetConstants).toEqual(['geoTargetConstants/2276'])
    await generateKeywordIdeas(ads, { seeds: ['bohrmaschine'], locations: ['geoTargetConstants/1003854'] })
    expect((ads.post.mock.calls[1] as any)[1].geoTargetConstants).toEqual(['geoTargetConstants/1003854'])
    await suggestGeo(ads, 'Berlin')
    expect(ads.request).toHaveBeenCalledWith('POST', '/geoTargetConstants:suggest', { locale: 'en', countryCode: 'DE', locationNames: { names: ['Berlin'] } })

    m.region.mockResolvedValue({ ...DE, country: 'IS' })
    await generateKeywordIdeas(ads, { seeds: ['drill'] })
    expect((ads.post.mock.calls[2] as any)[1].geoTargetConstants).toEqual([])
  })
})

describe('account currency and zone', () => {
  it("reads the account's own, the store's before the first sync, and India's when the store can't be read", async () => {
    m.region.mockResolvedValue(DE)
    expect(await accountCurrency({ currency_code: 'USD', time_zone: null })).toBe('USD')
    expect(await accountCurrency(null)).toBe('EUR')
    expect(await accountZone({ time_zone: 'Europe/Paris' })).toBe('Europe/Paris')
    expect(await accountZone(undefined)).toBe('Europe/Berlin')
    expect(await storeCallingCode()).toBe('49')
    m.region.mockRejectedValue(new Error('down'))
    expect(await accountCurrency(null)).toBe(INDIA_REGION.currency)
    expect(await accountZone(null)).toBe(INDIA_REGION.timeZone)
  })

  it("opens a new account in the store's currency and zone unless the caller names them", async () => {
    const mgr = { post: vi.fn(async () => ({})) } as any
    await createStoreAccount(mgr, { name: 'Acme' }, { preview: true })
    expect(mgr.post).toHaveBeenLastCalledWith(':createCustomerClient', {
      customerClient: { descriptiveName: 'Acme', currencyCode: INDIA_REGION.currency, timeZone: INDIA_REGION.timeZone },
      validateOnly: true,
    })
    m.region.mockResolvedValue(DE)
    expect(await newAccountSettings()).toEqual({ currency: 'EUR', timeZone: 'Europe/Berlin' })
    await createStoreAccount(mgr, { name: 'Acme' }, { preview: true })
    expect((mgr.post.mock.calls[1] as any)[1].customerClient).toMatchObject({ currencyCode: 'EUR', timeZone: 'Europe/Berlin' })
    await createStoreAccount(mgr, { name: 'Acme', currency: 'GBP', timeZone: 'Europe/London' }, { preview: true })
    expect((mgr.post.mock.calls[2] as any)[1].customerClient).toMatchObject({ currencyCode: 'GBP', timeZone: 'Europe/London' })
  })
})

describe('amounts', () => {
  it('reads in the currency given, rupees letter for letter as before', () => {
    expect(freeDeliveryCallout(true, 49.5, 'EUR')).toBe('Free delivery over €50')
    expect(freeDeliveryCallout(true, 999)).toBe('Free delivery over ₹999')
    expect(suggestDailyBudget(30_000, 'EUR')).toBe(100)
    expect(suggestDailyBudget(30, 'EUR')).toBe(1)
    expect(suggestDailyBudget(30_000)).toBe(200)
    expect(money(1234.4, 'EUR')).toBe('€1,234')
    expect(money(123456)).toBe('₹1,23,456')
    expect(count(123456, 'EUR')).toBe('123,456')
    expect(count(123456)).toBe('1,23,456')
  })
})

describe('customer lists', () => {
  it("reads a number saved without a calling code in the store's", () => {
    const rows = [{ user_id: 'u1', email: null, phone: '2125550123', consented: true }]
    expect(toMembers(rows, '1')[0].identifiers).toEqual([{ phoneNumber: sha256Hex('+12125550123') }])
    expect(toMembers([{ ...rows[0], phone: '9876543210' }])[0].identifiers).toEqual([{ phoneNumber: sha256Hex('+919876543210') }])
  })
})
