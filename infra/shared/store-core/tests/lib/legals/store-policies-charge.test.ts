import { describe, it, expect, vi, beforeEach } from 'vitest'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'
import type { Policy } from '@/lib/legals/policies'

// The loader names the store's return charge in its return policy, priced in the store's currency; the flagship's too.

const resolveCurrentTenant = vi.hoisted(() => vi.fn())
const getStoreIdentity = vi.hoisted(() => vi.fn())
const getSiteControls = vi.hoisted(() => vi.fn())
const getBusinessValues = vi.hoisted(() => vi.fn())
const queryMany = vi.hoisted(() => vi.fn())
const getStoreRegion = vi.hoisted(() => vi.fn())

vi.mock('@/lib/catalog/brand', () => ({ resolveCurrentTenant, tenantNoReplyAddress: (slug: string) => `noreply@${slug}.example` }))
vi.mock('@/lib/catalog/site-controls', () => ({ getSiteControls, getStoreIdentity, getBusinessValues }))
vi.mock('@/lib/shared/db', () => ({ queryMany }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion }))

import { getStorePolicies, invalidateStorePolicies } from '@/lib/legals/store-policies'

const refunds = (list: Policy[]) => [list.find(p => p.slug === 'return-refund-policy')!.sections.find(s => s.heading === '6. Refunds')!.body].flat()

beforeEach(() => {
  invalidateStorePolicies()
  resolveCurrentTenant.mockResolvedValue({ slug: 'brezel' })
  getStoreIdentity.mockResolvedValue({ name: 'Brezel Haus', email: 'hallo@brezel.example', phone: '', web: '', logoUrl: '' })
  getSiteControls.mockResolvedValue({ reach: { sms: [], whatsapp: [] } })
  getStoreRegion.mockResolvedValue(INDIA_REGION)
  queryMany.mockResolvedValue([])
})

describe('the return charge in a store’s return policy', () => {
  it('is priced in the store’s currency', async () => {
    getBusinessValues.mockResolvedValue({ returnStandardCharge: 100 })
    expect(refunds(await getStorePolicies()).at(-1)).toBe('A return charge of ₹100 is kept back from the refund of each return.')
    invalidateStorePolicies()
    getBusinessValues.mockResolvedValue({ returnStandardCharge: 4.5 })
    getStoreRegion.mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })
    expect(refunds(await getStorePolicies()).at(-1)).toBe('A return charge of €4.50 is kept back from the refund of each return.')
  })

  it('is named on the flagship’s own pages too', async () => {
    resolveCurrentTenant.mockResolvedValue(null)
    getBusinessValues.mockResolvedValue({ returnStandardCharge: 100 })
    expect(refunds(await getStorePolicies()).at(-1)).toBe('A return charge of ₹100 is kept back from the refund of each return.')
  })

  it('is left out at zero, or when the charge cannot be read', async () => {
    getBusinessValues.mockResolvedValue({ returnStandardCharge: 0 })
    expect(refunds(await getStorePolicies()).join('\n')).not.toMatch(/return charge/)
    invalidateStorePolicies()
    getBusinessValues.mockRejectedValue(new Error('db down'))
    expect(refunds(await getStorePolicies()).join('\n')).not.toMatch(/return charge/)
  })
})
