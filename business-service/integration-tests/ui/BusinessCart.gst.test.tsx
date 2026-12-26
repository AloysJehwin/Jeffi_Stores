import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { INDIA_REGION } from '@/lib/region/store-region'

// The business cart's rows, total and quote request use the price the order charges: without GST when GST is off.
const store = vi.hoisted(() => ({ gst: true, region: undefined as any, cart: {} as any, user: null as any }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ flags: { gstEnabled: store.gst }, region: store.region }) }))
vi.mock('@/contexts/CartContext', () => ({ useCart: () => store.cart }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: store.user }) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/visitor/FeaturedForYou', () => ({ default: () => null }))
vi.mock('@/components/shared/CartLineAddons', () => ({ default: () => null }))
vi.mock('@/components/visitor/skeletons/commerce', () => ({ CartSkeleton: () => null }))
vi.mock('@/components/business/RequestQuoteButton', () => ({
  default: ({ items }: any) => <p data-testid="quote">{items.map((i: any) => `${i.currentPrice} x ${i.unitFactor}`).join()}</p>,
}))

import CartPage from '@business/app/(business)/business/cart/page'

// Three boxes of 10 at ₹1,180 a piece with 18% GST, ₹1,000 without. An option's saved price holds the GST.
const box = {
  id: 'l1', product_id: 'p1', quantity: 3, price_at_addition: 11800, buy_mode: 'box', buy_unit: 'box', unit_factor: 10,
  cart_item_unit: { unit: 'box', display_label: 'Box', factor: 10, is_base: false, dimension: 'count' },
  products: { id: 'p1', name: 'Hammer', slug: 'hammer', base_price: 900, price_ex_gst: 800, mrp: null, gst_percentage: 18, stock_status: 'In Stock', category_id: 'c1', product_images: [] },
  variant: { id: 'v1', variant_name: 'Steel', price: 1180, price_ex_gst: 1000, mrp: 1475, stock_status: 'In Stock' },
  sub_variant: null,
}

describe('business cart prices by GST switch', () => {
  beforeEach(() => {
    store.gst = true
    store.region = INDIA_REGION
    store.user = null
    store.cart = {
      cartItems: [box], savedItems: [], cartCount: 1, isLoading: false,
      getCartTax: () => 0, getAddonsTotal: () => 0, removeFromCart: vi.fn(), updateQuantity: vi.fn(), saveForLater: vi.fn(), moveToCart: vi.fn(), setLineAddons: vi.fn(),
    }
  })

  it('GST off: the row, the total and the quote all read without GST', () => {
    store.gst = false
    render(<CartPage />)
    expect(screen.getByText('₹10,000.00/Box')).toBeInTheDocument()
    expect(screen.getByText('₹12,500.00')).toHaveClass('line-through')
    // The row's subtotal, the summary's subtotal and the total.
    expect(screen.getAllByText('₹30,000.00')).toHaveLength(3)
    expect(screen.getByTestId('quote')).toHaveTextContent('1000 x 10')
  })

  it('GST on: they keep the price with GST', () => {
    render(<CartPage />)
    expect(screen.getByText('₹11,800.00/Box')).toBeInTheDocument()
    expect(screen.getByText('₹14,750.00')).toHaveClass('line-through')
    expect(screen.getAllByText('₹35,400.00')).toHaveLength(3)
    expect(screen.getByTestId('quote')).toHaveTextContent('1180 x 10')
  })

  it('takes the business discount off that price', () => {
    store.gst = false
    store.user = { isBusiness: true, approvalStatus: 'approved', businessDiscountMap: { c1: 10 } }
    render(<CartPage />)
    expect(screen.getByText('₹10,000.00/Box')).toHaveClass('line-through')
    expect(screen.getByText('₹9,000.00/Box')).toBeInTheDocument()
    expect(screen.getAllByText('₹27,000.00')).toHaveLength(3)
  })

  it('shows a saved box at the price of the box', () => {
    store.cart = { ...store.cart, cartItems: [], cartCount: 0, savedItems: [box] }
    render(<CartPage />)
    expect(screen.getByText('₹11,800.00/Box')).toBeInTheDocument()
  })
})

describe('business cart phone bar', () => {
  beforeEach(() => {
    store.gst = true
    store.region = INDIA_REGION
    store.user = null
    store.cart = {
      cartItems: [box], savedItems: [], cartCount: 1, isLoading: false,
      getCartTax: () => 0, getAddonsTotal: () => 0, removeFromCart: vi.fn(), updateQuantity: vi.fn(), saveForLater: vi.fn(), moveToCart: vi.fn(), setLineAddons: vi.fn(),
    }
    // A phone, with the summary's own button scrolled away.
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} })))
    class IO {
      constructor(readonly cb: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() {
        this.cb([{ isIntersecting: false }])
      }
      disconnect() {}
    }
    vi.stubGlobal('IntersectionObserver', IO)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('keeps the total whole: the label gives way and the button may wrap', () => {
    render(<CartPage />)
    const bar = within(screen.getByRole('region', { name: 'Order total' }))
    expect(bar.getByText('₹35,400.00')).toHaveClass('whitespace-nowrap')
    expect(bar.getByRole('link', { name: 'Login to checkout' })).not.toHaveClass('shrink-0')
  })
})
