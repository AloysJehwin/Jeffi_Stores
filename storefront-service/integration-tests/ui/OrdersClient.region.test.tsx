import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { readerLocale } from '../../../infra/shared/store-core/tests/helpers/next-intl'

// The shipping address reads in its own country's order: India keeps "City, State PIN", Germany reads "10115 Berlin".
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' }, isLoading: false }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/contexts/AccountSearchContext', () => ({ useAccountSearch: () => ({ query: '', register: vi.fn() }) }))
vi.mock('@/components/visitor/AccountMobileHeader', () => ({ default: () => null }))
vi.mock('@/components/visitor/skeletons/account', () => ({ OrdersListSkeleton: () => null, OrderCardsSkeleton: () => null }))

import OrdersClient from '@storefront/app/(storefront)/account/orders/OrdersClient'

const order = (addresses: Record<string, any>) => ({
  id: '1', order_number: 'ORD-1', created_at: '2026-03-05T10:00:00Z', status: 'confirmed', payment_status: 'paid', total_amount: 2500, subtotal: 2500,
  awb_number: null, estimated_delivery_date: null, addresses,
  order_items: [{
    id: 'i1', product_id: 'p1', product_name: 'Halo Speaker', quantity: 2, unit_price: 500, total_price: 1000, buy_mode: 'unit', buy_unit: null,
    products: { slug: 'halo', product_images: [{ thumbnail_url: '/h.png', is_primary: true }] },
  }],
})
const load = (o: any) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ orders: [o], total: 1 }) }))

afterEach(() => readerLocale())

describe('OrdersClient shipping address by country', () => {
  it('an Indian address keeps its "City, State PIN" line and adds no country line', async () => {
    load(order({ address_line1: '12 MG Road', city: 'Pune', state: 'MH', postal_code: '411001', country: 'India', country_code: 'IN' }))
    render(<OrdersClient />)
    expect(await screen.findByText('Pune, MH 411001')).toBeInTheDocument()
    expect(screen.queryByText('India')).not.toBeInTheDocument()
  })

  it('a German address reads postcode first and names its country', async () => {
    load(order({ address_line1: 'Invalidenstr. 1', city: 'Berlin', state: '', postal_code: '10115', country: 'Germany', country_code: 'DE' }))
    render(<OrdersClient />)
    expect(await screen.findByText('10115 Berlin')).toBeInTheDocument()
    expect(screen.getByText('Germany')).toBeInTheDocument()
  })

  it("names the country in the reader's language", async () => {
    readerLocale('de')
    load(order({ address_line1: 'Invalidenstr. 1', city: 'Berlin', state: '', postal_code: '10115', country: 'Germany', country_code: 'DE' }))
    render(<OrdersClient />)
    expect(await screen.findByText('Deutschland')).toBeInTheDocument()
    expect(screen.queryByText('Germany')).not.toBeInTheDocument()
  })
})
