import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'
import { readerLocale } from '../../../infra/shared/store-core/tests/helpers/next-intl'
import { CONSENT_COOKIE } from '@/lib/analytics/google-tag'
import { saveConsent } from '@/lib/client/consent'

// The API sends the order's address snapshot as stored (snake_case). India reads "City, State PIN"; Germany "10115 Berlin" and its country.
const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ flags: {}, region: store.region }) }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('orderId=o1') }))
// One router, as in the shop: a new one with every render would load the order again and again.
const router = vi.hoisted(() => ({ push: () => {} }))
vi.mock('@/components/i18n/LocaleRouting', () => ({ useLocaleRouter: () => router }))
vi.mock('@/components/i18n/LocaleLink', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/visitor/RecommendedProducts', () => ({ default: () => null }))
vi.mock('@/components/storefront-ai/OrderAffirmation', () => ({ default: () => null }))
vi.mock('@storefront/app/(storefront)/account/orders/confirmation/OrderCelebration', () => ({ default: () => null }))
vi.mock('@storefront/app/(storefront)/account/orders/confirmation/ConfirmationSkeleton', () => ({ default: () => null }))
vi.mock('@/lib/client/analytics', () => ({ trackPurchase: vi.fn() }))
vi.mock('@/components/shared/UnitLabel', () => ({ default: () => null }))

import OrderConfirmationPage from '@storefront/app/(storefront)/account/orders/confirmation/page'
import { trackPurchase } from '@/lib/client/analytics'

const order = (shippingAddress: Record<string, any>) => ({
  id: 'o1', orderNumber: 'ORD-1001', totalAmount: 2000, taxAmount: 0, shippingAmount: 0, couponCode: null, status: 'confirmed', createdAt: '2026-03-05T10:00:00Z',
  shippingAddress: { full_name: 'Asha Rao', address_line1: '12 MG Road', phone: '', ...shippingAddress },
  items: [{ id: 'i1', productName: 'Halo Speaker', productSku: null, quantity: 2, unitPrice: 1000, totalPrice: 2000, buyMode: 'unit', buyUnit: null }],
})
const load = (o: any) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ order: o }) }))

afterEach(() => readerLocale())

describe('order confirmation address by country', () => {
  beforeEach(() => {
    store.region = INDIA_REGION
  })

  it('an Indian store shows the street, city, state and PIN, and adds no country line', async () => {
    load(order({ address_line2: 'Near the park', city: 'Pune', state: 'MH', postal_code: '411001', country: 'India', country_code: 'IN' }))
    render(<OrderConfirmationPage />)
    expect(await screen.findByText('Pune, MH 411001')).toBeInTheDocument()
    expect(screen.getByText('12 MG Road')).toBeInTheDocument()
    expect(screen.getByText('Near the park')).toBeInTheDocument()
    expect(screen.queryByText('India')).not.toBeInTheDocument()
  })

  it('a German store reads the address postcode first and names its country', async () => {
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    load(order({ address_line1: 'Torstraße 1', city: 'Berlin', state: '', postal_code: '10115', country: 'Germany', country_code: 'DE' }))
    render(<OrderConfirmationPage />)
    expect(await screen.findByText('10115 Berlin')).toBeInTheDocument()
    expect(screen.getByText('Torstraße 1')).toBeInTheDocument()
    expect(screen.getByText('Germany')).toBeInTheDocument()
  })

  it("names the country in the reader's language", async () => {
    readerLocale('de')
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    load(order({ address_line1: 'Torstraße 1', city: 'Berlin', state: '', postal_code: '10115', country: 'Germany', country_code: 'DE' }))
    render(<OrderConfirmationPage />)
    expect(await screen.findByText('Deutschland')).toBeInTheDocument()
  })
})

describe('the sent-order guard', () => {
  const remember = () => vi.mocked(trackPurchase).mock.calls.at(-1)?.[1]
  beforeEach(() => {
    vi.mocked(trackPurchase).mockClear()
    document.cookie = `${CONSENT_COOKIE}=; Max-Age=0; Path=/`
  })

  it('an Indian store keeps it on the browser as today, whatever the cookie says', async () => {
    store.region = INDIA_REGION
    saveConsent({ analytics: false, ads: false })
    load(order({ city: 'Pune', state: 'MH', postal_code: '411001', country: 'India', country_code: 'IN' }))
    render(<OrderConfirmationPage />)
    await waitFor(() => expect(trackPurchase).toHaveBeenCalledTimes(1))
    expect(remember()).toBe(true)
  })

  it('a German store keeps it only once the visitor allows analytics or ads', async () => {
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    load(order({ city: 'Berlin', state: '', postal_code: '10115', country: 'Germany', country_code: 'DE' }))
    const first = render(<OrderConfirmationPage />)
    await waitFor(() => expect(trackPurchase).toHaveBeenCalledTimes(1))
    expect(remember()).toBe(false)
    expect(vi.mocked(trackPurchase).mock.calls[0][0]).toMatchObject({ currency: 'EUR' })
    first.unmount()
    saveConsent({ analytics: false, ads: true })
    render(<OrderConfirmationPage />)
    await waitFor(() => expect(trackPurchase).toHaveBeenCalledTimes(2))
    expect(remember()).toBe(true)
  })
})
