import { describe, it, expect, vi, beforeEach } from 'vitest'

// The prices a studio shows: those of the workspace whose wallet pays, or of the country its owner signs up from.

const m = vi.hoisted(() => ({ tenants: vi.fn(), region: vi.fn(), walletTenant: vi.fn(), site: vi.fn(), prices: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ getOwnerTenants: m.tenants }))
vi.mock('@controller/lib/region/draft-region', () => ({ ownerDraftRegion: m.region }))
vi.mock('@controller/lib/region/showcase-prices', () => ({ showcasePrices: m.prices }))
vi.mock('@controller/lib/showcase/billing', () => ({ showcaseWalletTenant: m.walletTenant }))
vi.mock('@controller/lib/showcase-builder/site', () => ({ sessionShowcase: m.site }))

import { studioPrices } from '@controller/lib/site-studio/prices'

const store = { owner_id: 'o1', product: 'store', site_id: null } as const
const showcase = { owner_id: 'o1', product: 'showcase', site_id: 'site-1' } as const
const book = (currency: string, change: [number, string], redesign: [number, string]) => {
  const item = ([amount, text]: [number, string]) => ({ money: { amount, currency }, text })
  return { showcase_site: item([200, 'x']), showcase_multilingual: item([99, 'x']), showcase_redesign: item(redesign), showcase_picture: item([20, 'x']), studio_change: item(change) }
}
const INDIA = { change: { amount: 20, currency: 'INR', text: '₹20' }, redesign: { amount: 199, currency: 'INR', text: '₹199' } }

beforeEach(() => {
  vi.clearAllMocks()
  m.tenants.mockResolvedValue([])
  m.region.mockResolvedValue(null)
  m.prices.mockResolvedValue(book('INR', [20, '₹20'], [199, '₹199']))
})

describe('studioPrices', () => {
  it('is the price book’s for the owner’s active store, a Showcase’s workspace, or the sign-up’s country', async () => {
    m.tenants.mockResolvedValue([{ id: 't0', status: 'terminated' }, { id: 't1', status: 'active' }])
    expect(await studioPrices(store, 'en')).toEqual(INDIA)
    expect(m.prices).toHaveBeenLastCalledWith({ tenantId: 't1' }, 'en')

    m.site.mockResolvedValue({ id: 'site-1' })
    m.walletTenant.mockResolvedValue('t-show')
    m.prices.mockResolvedValue(book('USD', [0.25, '$0.25'], [2.49, '$2.49']))
    expect(await studioPrices(showcase, 'en')).toEqual({ change: { amount: 0.25, currency: 'USD', text: '$0.25' }, redesign: { amount: 2.49, currency: 'USD', text: '$2.49' } })
    expect(m.prices).toHaveBeenLastCalledWith({ tenantId: 't-show' }, 'en')

    m.tenants.mockResolvedValue([])
    m.region.mockResolvedValue({ country: 'DE', currency: 'EUR' })
    await studioPrices(store, 'de')
    expect(m.prices).toHaveBeenLastCalledWith({ tenantId: null, country: 'DE' }, 'de')
  })

  it('is India’s list when the price book can’t be read: the studio opens all the same', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    m.prices.mockRejectedValue(new Error('db'))
    expect(await studioPrices(store, 'en')).toEqual(INDIA)
    m.prices.mockResolvedValue(book('INR', [20, '₹20'], [199, '₹199']))
    m.site.mockRejectedValue(new Error('db'))
    expect(await studioPrices(showcase, 'en')).toEqual(INDIA)
    expect(m.prices).toHaveBeenLastCalledWith({}, 'en')
  })
})
