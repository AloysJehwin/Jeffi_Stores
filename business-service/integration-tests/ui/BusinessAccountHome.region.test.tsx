import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'
import { readerLocale } from '../../../infra/shared/store-core/tests/helpers/next-intl'

// The default address reads in its own country's order: India keeps "City, State — PIN", Germany reads "10115 Berlin".
const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ flags: {}, region: store.region }) }))
// Stable objects: the page's effects depend on the user and the router.
const auth = { user: { id: 'u1', firstName: 'Asha', lastName: 'Rao', email: 'asha@example.test', phone: '+919876543210', avatarUrl: null, createdAt: '2025-01-10T10:00:00Z' }, isLoading: false, logout: vi.fn() }
const router = { push: vi.fn(), replace: vi.fn() }
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/business/AccountMobileHeader', () => ({ BusinessAccountMobileTabBar: () => null }))
vi.mock('@/components/i18n/PreferredLanguageField', () => ({ default: () => null }))
vi.mock('@/components/admin/kit/skeleton', () => ({ Sk: () => null }))
vi.mock('@/components/visitor/skeletons/account', () => ({ DefaultAddressSkeleton: () => null, RecentOrderRowSkeleton: () => null }))

import AccountPage from '@business/app/(business)/business/account/(home)/page'

const load = (defaultAddress: Record<string, any>) => {
  const dashboard = { stats: { total_orders: 1, total_spent: 0, active_orders: 0 }, recentOrders: [], wishlistCount: 0, defaultAddress: { full_name: 'Asha Rao', address_line1: '12 MG Road', phone: '', ...defaultAddress } }
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, json: async () => (String(url).includes('/api/user/dashboard') ? dashboard : { history: [] }) })))
}
const card = async () => (await screen.findByText('12 MG Road')).closest('p')!.parentElement as HTMLElement

afterEach(() => readerLocale())

describe('business account home default address by country', () => {
  beforeEach(() => {
    store.region = INDIA_REGION
    auth.user.phone = '+919876543210'
  })

  it('an Indian store keeps "City, State — PIN" and adds no country line', async () => {
    load({ city: 'Pune', state: 'MH', postal_code: '411001', country: 'India', country_code: 'IN' })
    render(<AccountPage />)
    const box = await card()
    expect(within(box).getByText('Pune, MH — 411001')).toBeInTheDocument()
    expect(box).not.toHaveTextContent('India')
  })

  it('a German store reads the address postcode first and names its country', async () => {
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    auth.user.phone = '+4930123456'
    load({ city: 'Berlin', state: '', postal_code: '10115', country: 'Germany', country_code: 'DE' })
    render(<AccountPage />)
    const box = await card()
    expect(within(box).getByText('10115 Berlin')).toBeInTheDocument()
    expect(within(box).getByText('Germany')).toBeInTheDocument()
  })

  it("names the country in the reader's language", async () => {
    readerLocale('hi')
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    load({ city: 'Berlin', state: '', postal_code: '10115', country: 'Germany', country_code: 'DE' })
    render(<AccountPage />)
    expect(within(await card()).getByText('जर्मनी')).toBeInTheDocument()
  })
})
