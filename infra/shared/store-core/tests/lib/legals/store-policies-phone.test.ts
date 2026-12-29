import { describe, it, expect, vi, beforeEach } from 'vitest'
import { INDIA_REGION, defaultsForCountry, type StoreRegion } from '@/lib/region/store-region'
import type { Policy } from '@/lib/legals/policies'

// The loader reads the store's phone number for a store in an EU member state only; any other store's legal info has none.

const resolveCurrentTenant = vi.hoisted(() => vi.fn())
const getStoreIdentity = vi.hoisted(() => vi.fn())
const getSiteControls = vi.hoisted(() => vi.fn())
const queryMany = vi.hoisted(() => vi.fn())
const getStoreRegion = vi.hoisted(() => vi.fn())

vi.mock('@/lib/catalog/brand', () => ({ resolveCurrentTenant, tenantNoReplyAddress: (slug: string) => `noreply@${slug}.example` }))
vi.mock('@/lib/catalog/site-controls', () => ({ getSiteControls, getStoreIdentity }))
vi.mock('@/lib/shared/db', () => ({ queryMany }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion }))

import { getStoreLegalContext, getStorePolicies, invalidateStorePolicies } from '@/lib/legals/store-policies'

const abroad = (country: string): StoreRegion => ({ country, isIndia: false, ...defaultsForCountry(country) })
const identity = (phone: string) => ({ name: 'Brezel Haus', email: 'hallo@brezel.example', phone, web: '', logoUrl: '' })
const text = (list: Policy[]) => list.flatMap(p => p.sections.flatMap(s => [s.heading, ...[s.body].flat()])).join('\n')
const contact = (list: Policy[]) => list.find(p => p.slug === 'legal-notice')!.sections.find(s => s.heading === 'Contact')!.body

beforeEach(() => {
  invalidateStorePolicies()
  resolveCurrentTenant.mockResolvedValue({ slug: 'brezel' })
  getStoreIdentity.mockResolvedValue(identity('089 1234567'))
  getSiteControls.mockResolvedValue({ reach: { sms: [], whatsapp: [] } })
  queryMany.mockResolvedValue([
    { key: 'business_legal_name', value: 'Brezel Haus GmbH' },
    { key: 'business_address', value: 'Leopoldstraße 1, 80802 München' },
    { key: 'business_city', value: 'München' },
  ])
})

describe('the store policies loader', () => {
  it('gives a German store its phone number in international form', async () => {
    getStoreRegion.mockResolvedValue(abroad('DE'))
    expect(contact(await getStorePolicies())).toContain('Phone: +49 891234567')
    expect((await getStoreLegalContext()).info?.phone).toBe('+49 891234567')
  })

  it.each([
    ['British', abroad('GB')],
    ['American', abroad('US')],
    ['Indian', INDIA_REGION],
  ])('gives a %s store none', async (_, region) => {
    getStoreRegion.mockResolvedValue(region)
    expect(text(await getStorePolicies())).not.toContain('1234567')
    expect((await getStoreLegalContext()).info?.phone).toBeUndefined()
  })

  it('names who carries SMS once a store abroad has a number for it', async () => {
    getStoreRegion.mockResolvedValue(abroad('DE'))
    expect(text(await getStorePolicies())).not.toMatch(/SMS/)
    invalidateStorePolicies()
    getSiteControls.mockResolvedValue({ reach: { sms: ['DE'], whatsapp: [] } })
    expect(text(await getStorePolicies())).toContain('Message providers (Amazon Web Services for SMS): your phone number')
  })

  it('leaves the line out when a German store saved no number, or something that is not one', async () => {
    getStoreRegion.mockResolvedValue(abroad('DE'))
    for (const phone of ['', 'ask us']) {
      invalidateStorePolicies()
      getStoreIdentity.mockResolvedValue(identity(phone))
      expect(contact(await getStorePolicies())).toEqual(['Email: hallo@brezel.example', 'Support page: brezel.jeffistores.in/support'])
      expect((await getStoreLegalContext()).info?.phone).toBeUndefined()
    }
  })
})
