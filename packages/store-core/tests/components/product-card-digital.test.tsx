import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

const flags = { gstEnabled: true, digitalProductsEnabled: true }
const resolveEdd = vi.fn(async () => '2026-10-10')

vi.mock('next/link', () => ({ default: ({ children, href }: any) => <a href={href}>{children}</a> }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn(), showConfirm: vi.fn() }) }))
vi.mock('@/contexts/WishlistContext', () => ({ useWishlist: () => ({ has: () => false, toggle: vi.fn() }) }))
let store: object = {}
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ flags, ...store }) }))
vi.mock('@/lib/shipping/edd-cache', () => ({ resolveEdd: (...a: any[]) => resolveEdd(...(a as [])) }))
vi.mock('@/components/ui/ImgWithSkeleton', () => ({ default: () => null }))
vi.mock('@/components/visitor/QuickAddButton', () => ({ default: () => null }))
vi.mock('@/components/shared/ProductWarningBadges', () => ({ default: () => null }))

import ProductCard from '@/components/visitor/ProductCard'
import { defaultsForCountry } from '@/lib/region/store-region'

const base = {
  id: 'p1',
  name: 'Movie',
  slug: 'movie',
  hasVariants: false,
  displayPrice: 199,
  mrp: null,
  mrpDiscount: 0,
  effectiveStock: 0,
}

beforeEach(() => {
  flags.digitalProductsEnabled = true
  store = {}
  resolveEdd.mockClear()
})

describe('ProductCard digital treatment', () => {
  it('shows the Digital badge and instant access, never out of stock or a delivery date', async () => {
    render(<ProductCard {...base} isDigital />)
    expect(screen.getByText('Digital')).toBeTruthy()
    expect(screen.getByText('Instant access')).toBeTruthy()
    expect(screen.queryByText('Out of Stock')).toBeNull()
    expect(resolveEdd).not.toHaveBeenCalled()
  })

  it('says the pack a price is for and what it holds; a piece’s price stays bare', () => {
    const pack = { unit: 'box', display_label: null, dimension: 'count', factor: 10, min_qty: 1, qty_step: 1 }
    const { unmount } = render(<ProductCard {...base} displayPrice={236} pack={pack} />)
    expect(screen.getByText('₹236.00 / box')).toBeTruthy()
    expect(screen.getByText('1 box = 10 pc')).toBeTruthy()
    unmount()
    const options = render(<ProductCard {...base} displayPrice={60} pack={pack} hasVariants />)
    expect(screen.getByText('From ₹60.00 / box')).toBeTruthy()
    options.unmount()
    render(<ProductCard {...base} />)
    expect(screen.getByText('₹199.00')).toBeTruthy()
    expect(screen.queryByText(/1 box/)).toBeNull()
  })

  it("turns the arrow after View Details round in a right-to-left shop, as no rule turns a typed one", () => {
    render(<ProductCard {...base} />)
    expect(screen.getByText('→').className).toContain('rtl:-scale-x-100')
  })

  it('says abroad that delivery is extra, in plain words as the whole card is a link, and never of a digital product', () => {
    store = { region: { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }, deliveryExtra: true }
    const { unmount } = render(<ProductCard {...base} />)
    expect(screen.getByText('Plus delivery')).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'delivery' })).toBeNull()
    unmount()
    flags.digitalProductsEnabled = false
    render(<ProductCard {...base} isDigital />)
    expect(screen.queryByText('Plus delivery')).toBeNull()
  })

  it('falls back to the physical treatment when the digital master switch is off', () => {
    flags.digitalProductsEnabled = false
    render(<ProductCard {...base} isDigital />)
    expect(screen.queryByText('Digital')).toBeNull()
    expect(screen.getByText('Out of Stock')).toBeTruthy()
  })
})
