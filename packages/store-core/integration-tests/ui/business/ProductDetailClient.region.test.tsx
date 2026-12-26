import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

// Razorpay's bank offers and the UPI / net banking / wallet chips are India's; a German store shows neither.
const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ flags: { gstEnabled: true }, region: store.region }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('next/dynamic', () => ({ default: () => () => null }))
vi.mock('@/components/media/MediaItemView', () => ({ DocumentList: () => null }))
vi.mock('@/components/business/ProductActions', () => ({ default: () => null }))
vi.mock('@/components/business/RequestQuoteButton', () => ({ default: () => null }))
vi.mock('@/components/visitor/RazorpayOffers', () => ({ default: () => <div>razorpay-offers</div> }))
vi.mock('@/components/shared/ProductWarningBadges', () => ({ default: () => null }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))

import ProductDetailClient from '@/components/business/ProductDetailClient'

const product: any = {
  id: 'p1',
  name: 'Halo Headphones',
  slug: 'halo',
  base_price: 1000,
  price_ex_gst: 847.46,
  mrp: 1250,
  gst_percentage: 18,
  stock_status: 'In Stock',
  has_variants: false,
  product_images: [{ id: 'i1', image_url: '/a.jpg', thumbnail_url: '/a-t.jpg', is_primary: true }],
  product_variants: [],
  categories: { id: 'c1', name: 'Audio', slug: 'audio' },
  brands: { id: 'b1', name: 'Halo', slug: 'halo' },
}

describe('business product page payments by store region', () => {
  beforeEach(() => {
    store.region = INDIA_REGION
    window.scrollTo = vi.fn() as any
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}')))
  })

  it('an Indian store keeps the bank offers and the method chips', () => {
    render(<ProductDetailClient product={product} />)
    expect(screen.getByText('razorpay-offers')).toBeInTheDocument()
    expect(screen.getAllByText('UPI').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Net Banking').length).toBeGreaterThan(0)
  })

  it('a German store mounts no bank offers and keeps only "secure payment"', () => {
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    render(<ProductDetailClient product={product} />)
    expect(screen.queryByText('razorpay-offers')).not.toBeInTheDocument()
    expect(screen.queryByText('UPI')).not.toBeInTheDocument()
    expect(screen.queryByText('Net Banking')).not.toBeInTheDocument()
    expect(screen.getAllByText('Secure Payment').length).toBeGreaterThan(0)
  })

  it('promises no guarantee and no "100% Genuine" in Europe, and keeps both elsewhere', () => {
    const { unmount } = render(<ProductDetailClient product={product} />)
    expect(screen.getAllByText('100% Genuine').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/-day guarantee$/).length).toBeGreaterThan(0)
    expect(screen.queryByText('If something is faulty')).not.toBeInTheDocument()
    unmount()
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    render(<ProductDetailClient product={product} />)
    expect(screen.queryByText('100% Genuine')).not.toBeInTheDocument()
    expect(screen.queryByText(/-day guarantee$/)).not.toBeInTheDocument()
    const [faulty] = screen.getAllByText('If something is faulty')
    expect(faulty.closest('a')).toHaveTextContent('The store repairs or replaces it. Your legal rights for faulty goods apply.')
    expect(faulty.closest('a')).toHaveClass('col-span-2')
  })
})
