import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({
  getStoreLegalContext: vi.fn(),
  contentLocaleFor: vi.fn(),
  localizePolicies: vi.fn(),
}))
vi.mock('@/lib/legals/store-policies', () => ({ getStoreLegalContext: m.getStoreLegalContext }))
vi.mock('@/lib/i18n/content/overlay', () => ({ contentLocaleFor: m.contentLocaleFor }))
vi.mock('@/lib/i18n/content/site-content', () => ({ localizePolicies: m.localizePolicies }))
// A page with a line that names the phone number and another that is only there with one.
vi.mock('@/lib/legals/template', () => ({
  buildTenantPolicies: (info: { phone?: string }) => [
    {
      slug: 'return-refund-policy',
      title: 'Returns',
      description: '',
      lastUpdated: '',
      sections: [
        { heading: 'Contact', body: [`Write to shop@acme.de${info.phone ? ` or call ${info.phone}` : ''}.`, ...(info.phone ? [`Phone: ${info.phone}`] : []), 'We answer in two days.'] },
      ],
    },
  ],
}))

import { supportPolicy } from '@/lib/support/agent/policy-copy'
import { getPolicyBySlug } from '@/lib/legals/policies'
import { defaultsForCountry, INDIA_REGION } from '@jeffi/i18n'

const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
const info = { businessName: 'Acme', slug: 'acme', address: 'Berlin', phone: '+49 30 1234567' }
const plainBody = ['Write to shop@acme.de.', 'We answer in two days.']

beforeEach(() => {
  vi.clearAllMocks()
  m.getStoreLegalContext.mockResolvedValue({ slug: 'acme', info })
  m.contentLocaleFor.mockImplementation(async (l: string | null) => (l === 'de' ? 'de' : null))
  m.localizePolicies.mockImplementation(async (list: any[]) =>
    list.map(p => ({ ...p, title: 'Rückgabe', sections: p.sections.map((s: any) => ({ heading: 'Kontakt', body: s.body.map((l: string) => `DE ${l}`) })) }))
  )
})

describe('supportPolicy', () => {
  it("gives the flagship its own page", async () => {
    m.getStoreLegalContext.mockResolvedValue({ slug: null, info: null })
    expect(await supportPolicy('return-refund-policy', INDIA_REGION, 'hi')).toEqual(getPolicyBySlug('return-refund-policy'))
  })

  it('leaves the phone number out of the store\'s page', async () => {
    const p = await supportPolicy('return-refund-policy', GERMANY, 'en')
    expect(p?.sections[0]).toEqual({ heading: 'Contact', body: plainBody })
    expect(JSON.stringify(p)).not.toContain('1234567')
    expect(m.localizePolicies).not.toHaveBeenCalled()
  })

  it("translates a store abroad's page by place, and keeps a line that named the number in the original", async () => {
    const p = await supportPolicy('return-refund-policy', GERMANY, 'de')
    expect(p?.title).toBe('Rückgabe')
    expect(p?.sections[0]).toEqual({ heading: 'Kontakt', body: ['Write to shop@acme.de.', 'DE We answer in two days.'] })
  })

  it("looks up no translation in India", async () => {
    const p = await supportPolicy('return-refund-policy', INDIA_REGION, 'de')
    expect(p?.title).toBe('Returns')
    expect(m.contentLocaleFor).not.toHaveBeenCalled()
  })

  it('answers null for a page the store does not have', async () => {
    expect(await supportPolicy('faq', GERMANY, 'de')).toBeNull()
  })
})
