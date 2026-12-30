import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'
import { readerLocale } from '../../../infra/shared/store-core/tests/helpers/next-intl'

// The shipping address reads in its own country's order: India keeps "City, State PIN", Germany reads "10115 Berlin".
const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ flags: {}, region: store.region }) }))
// Stable objects: the page's effects depend on the user and the router.
const auth = { user: { id: 'u1' }, isLoading: false }
const router = { push: vi.fn() }
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('next/image', () => ({ default: () => null }))
vi.mock('@/components/business/AccountMobileHeader', () => ({ default: () => null }))
vi.mock('@/components/visitor/AccountSearch', () => ({ default: () => null }))
vi.mock('@/components/visitor/skeletons/account', () => ({ OrdersListSkeleton: () => null, OrderCardsSkeleton: () => null }))
// One page, loaded once: paging is not what this checks.
vi.mock('@/components/admin/kit/infinite', async () => {
  const { useEffect, useState } = await import('react')
  return {
    useInfiniteList: ({ key, fetchPage }: any) => {
      const [rows, setRows] = useState<any[]>([])
      const [loading, setLoading] = useState(true)
      useEffect(() => {
        if (key)
          fetchPage(1, new AbortController().signal).then((r: any) => {
            setRows(r.rows)
            setLoading(false)
          })
      }, [key])
      return { rows, loading, reload: () => {} }
    },
    InfiniteFooter: () => null,
  }
})

import OrdersPage from '@business/app/(business)/business/account/orders/page'

const order = (addresses: Record<string, any>) => ({
  id: '1', order_number: 'ORD-1', created_at: '2026-03-05T10:00:00Z', status: 'confirmed', payment_status: 'paid', total_amount: 2500, subtotal: 2500, addresses,
  order_items: [{
    id: 'i1', product_id: 'p1', product_name: 'Halo Speaker', quantity: 2, unit_price: 500, total_price: 1000, buy_mode: 'unit', buy_unit: null,
    products: { slug: 'halo', product_images: [{ thumbnail_url: '/h.png', is_primary: true }] },
  }],
})
const load = (o: any) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ orders: [o], total: 1 }) }))

afterEach(() => readerLocale())

describe('business orders list address by country', () => {
  beforeEach(() => {
    store.region = INDIA_REGION
  })

  it('an Indian store keeps the "City, State PIN" line and adds no country line', async () => {
    load(order({ address_line1: '12 MG Road', city: 'Pune', state: 'MH', postal_code: '411001', country: 'India', country_code: 'IN' }))
    render(<OrdersPage />)
    expect((await screen.findAllByText('Pune, MH 411001')).length).toBeGreaterThan(0)
    expect(screen.queryByText('India')).not.toBeInTheDocument()
  })

  it('a German store reads the address postcode first and names its country', async () => {
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    load(order({ address_line1: 'Invalidenstr. 1', city: 'Berlin', state: '', postal_code: '10115', country: 'Germany', country_code: 'DE' }))
    render(<OrdersPage />)
    expect((await screen.findAllByText('10115 Berlin')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Germany').length).toBeGreaterThan(0)
  })

  it("names the country in the reader's language", async () => {
    readerLocale('hi')
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    load(order({ address_line1: 'Invalidenstr. 1', city: 'Berlin', state: '', postal_code: '10115', country: 'Germany', country_code: 'DE' }))
    render(<OrdersPage />)
    expect((await screen.findAllByText('जर्मनी')).length).toBeGreaterThan(0)
  })
})
