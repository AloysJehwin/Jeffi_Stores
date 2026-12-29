import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ coupon: vi.fn() }))
vi.mock('@controller/lib/platform-coupons/admin', () => ({ getCoupon: m.coupon }))
vi.mock('@/lib/catalog/site-controls', () => ({ getFeatureFlags: async () => ({ whatsappEnabled: true, smsEnabled: true }) }))
vi.mock('@controller/lib/ecom-campaigns/segments', async o => ({ ...(await o<any>()), getSegment: async () => ({ id: 's1', dataset_ids: [], rules: { match: 'all', conditions: [] } }) }))

import { ecomOrigin } from '@/lib/google-ads/ecom-presets'
import { cleanSteps } from '@controller/lib/ecom-campaigns/campaigns'
import { readiness } from '@controller/lib/ecom-campaigns/engine'
import { renderStep } from '@controller/lib/ecom-campaigns/send'

const ID = '11111111-2222-4333-8444-555555555555'
const asha = { name: 'Asha', email: 'asha@x.test', phone: null, company: null, city: null, fields: { coupon: 'FROM-THE-LIST' } }
const step = { id: 'a', delayHours: 0, when: 'all' as const }
const email = { subject: '{coupon} for you', body: 'Your code is {{coupon}}.', ctaLabel: 'Use {coupon}', ctaUrl: `${ecomOrigin()}/#demo` }
const opts = { token: 'token-token-token-token', campaign: 'New year', coupon: 'FIRST50', track: false }

beforeEach(() => m.coupon.mockReset())

describe("a step's coupon", () => {
  it('writes the code in the texts and puts it on links to our own site only', () => {
    const r = renderStep({ ...step, email }, 'email', asha, opts)
    expect(r.subject).toBe('FIRST50 for you')
    expect(r.html).toContain('Your code is FIRST50.')
    expect(r.html).toMatch(/\?coupon=FIRST50&amp;utm_source=jeffi_campaign[^"]*#demo"/)
    expect(renderStep({ ...step, email: { ...email, ctaUrl: 'https://shop.example/x' } }, 'email', asha, opts).html).not.toContain('coupon=')

    const whatsapp = { slug: 'merchants/x', vars: { '1': '{firstName}', '2': '{coupon}' }, buttonUrl: `${ecomOrigin()}/signup` }
    const wa = renderStep({ ...step, whatsapp }, 'whatsapp', asha, opts)
    expect(wa.variables).toEqual({ '1': 'Asha', '2': 'FIRST50' })
    expect(new URL(wa.buttonUrl!).searchParams.get('coupon')).toBe('FIRST50')
  })

  it("leaves a list's own column of that name alone while no coupon is picked", () => {
    expect(renderStep({ ...step, email }, 'email', asha, { ...opts, coupon: undefined }).subject).toBe('FROM-THE-LIST for you')
  })

  it('has to be picked where the text names one', () => {
    expect(() => cleanSteps([{ email }], 'broadcast')).toThrow('Step 1: the text has {coupon}, so pick a coupon')
    expect(() => cleanSteps([{ whatsapp: { slug: 'merchants/x', vars: { '1': '{{ coupon }}' } } }], 'broadcast')).toThrow('pick a coupon')
    expect(() => cleanSteps([{ email, coupon: 'FIRST50' }], 'broadcast')).toThrow('from the list')
    expect(cleanSteps([{ email, coupon: ID }], 'broadcast')[0].coupon).toBe(ID)
    expect(cleanSteps([{ email: { subject: 'Hi', body: 'No code' } }], 'broadcast')[0]).not.toHaveProperty('coupon')
  })

  it('holds the campaign while nobody can take it', async () => {
    const c = { id: 'c1', scenario: null, segment_id: 's1', steps: [{ ...step, email }, { ...step, email, coupon: ID }] } as any
    m.coupon.mockResolvedValueOnce({ code: 'FIRST50', state: 'active' })
    expect(await readiness(c)).toMatchObject({ problems: [], coupons: [undefined, { code: 'FIRST50' }] })
    m.coupon.mockResolvedValueOnce({ code: 'FIRST50', state: 'allTaken' })
    expect((await readiness(c)).problems).toEqual(['Step 2: the coupon FIRST50 has been taken as often as it may be'])
    m.coupon.mockResolvedValueOnce(null)
    expect((await readiness(c)).problems).toEqual(['Step 2: the coupon was deleted; pick another'])
  })
})
