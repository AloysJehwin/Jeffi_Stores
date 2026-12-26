import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { createRef } from 'react'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

// Razorpay's bank offers and the UPI / net banking / wallet chips are India's; a German store shows neither.
const store = vi.hoisted(() => ({ region: undefined as any, email: '' }))
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  const config = () => actual.useStoreConfig()
  return { ...actual, useStoreConfig: () => ({ ...config(), region: store.region, identity: { ...config().identity, email: store.email } }) }
})
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('next/dynamic', () => ({ default: () => () => null }))
vi.mock('@/hooks/useStoreFlags', () => ({ updateChannelsLabel: (c: any) => `via-${c}`, useMessagingChannels: () => 'whatsapp' }))
vi.mock('@/components/media/MediaItemView', () => ({ DocumentList: () => null }))
vi.mock('@/components/visitor/ProductImageGallery', () => ({ default: () => null }))
vi.mock('@/components/visitor/ProductActions', () => ({ default: () => null }))
vi.mock('@/components/visitor/BusinessPriceBadge', () => ({ default: () => null }))
vi.mock('@/components/visitor/RazorpayOffers', () => ({ default: () => <div data-testid="rzp" /> }))
vi.mock('@/components/shared/ProductWarningBadges', () => ({ default: () => null }))
vi.mock('@/components/visitor/pdp/ReviewSummaryLink', () => ({ default: () => null }))
vi.mock('@/components/visitor/pdp/ProductPageProvider', () => ({
  ProductPageProvider: ({ children }: any) => <>{children}</>,
  useProductPage: () => pageState(),
}))

import ProductDetailClient, { DeliveryInfo } from '@/components/visitor/ProductDetailClient'

const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
const AMERICA = { country: 'US', isIndia: false, ...defaultsForCountry('US') }
const policy = { returnAllowed: true, returnDays: 7, replacementAllowed: true, replacementDays: 10, isCodAllowed: false, freeShippingThreshold: 999 } as any
function pageState(): any {
  return {
    product: { name: 'Halo Speaker', stock_status: 'In Stock', categories: { id: 'c1' } },
    images: [],
    extras: [],
    docs: [],
    reviewSummary: null,
    isDigital: false,
    policy,
    hasVariants: false,
    displayPrice: 999,
    purchase: 'PURCHASE',
    pincode: '',
    setPincode: vi.fn(),
    pincodeResult: null,
    setPincodeResult: vi.fn(),
    pincodeChecking: false,
    checkPincode: vi.fn(),
    pincodeRef: createRef(),
    isInWishlist: false,
    wishlistLoading: false,
    handleWishlist: vi.fn(),
    handleShare: vi.fn(),
    notifyEmail: '',
    setNotifyEmail: vi.fn(),
    notifySubmitted: false,
    handleNotifyMe: vi.fn(),
  }
}
const METHODS = 'UPI, Cards, Net Banking & Wallets accepted'

describe('visitor product page payments by store region', () => {
  beforeEach(() => {
    store.region = INDIA_REGION
    store.email = ''
  })

  it('an Indian store keeps the bank offers, the method chips and the methods line', () => {
    render(<ProductDetailClient />)
    expect(screen.getByTestId('rzp')).toBeInTheDocument()
    expect(screen.getAllByText('UPI').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Net Banking').length).toBeGreaterThan(0)
  })

  it('a German store mounts no bank offers and shows no Indian method chips', () => {
    store.region = GERMANY
    render(<ProductDetailClient />)
    expect(screen.queryByTestId('rzp')).not.toBeInTheDocument()
    expect(screen.queryByText('UPI')).not.toBeInTheDocument()
    expect(screen.queryByText('Net Banking')).not.toBeInTheDocument()
    expect(screen.getAllByText('Secure Payment').length).toBeGreaterThan(0)
  })

  it('the payment popup lists the Indian methods only for an Indian store', () => {
    const { unmount } = render(<DeliveryInfo {...policy} />)
    fireEvent.click(screen.getByText('Secure Payment'))
    expect(screen.getByText(METHODS)).toBeInTheDocument()
    unmount()
    store.region = GERMANY
    render(<DeliveryInfo {...policy} />)
    fireEvent.click(screen.getByText('Secure Payment'))
    expect(screen.queryByText(METHODS)).not.toBeInTheDocument()
    expect(screen.getByText('256-bit SSL encrypted checkout')).toBeInTheDocument()
  })

  it('gives the store’s own address for a product that is not replaced, and no line without one', () => {
    store.email = 'hello@asha.example'
    const { unmount } = render(<DeliveryInfo {...policy} replacementAllowed={false} />)
    fireEvent.click(screen.getByText('Non-Replaceable'))
    expect(screen.getByText('Contact us at hello@asha.example for assistance')).toBeInTheDocument()
    unmount()
    store.email = ''
    render(<DeliveryInfo {...policy} replacementAllowed={false} />)
    fireEvent.click(screen.getByText('Non-Replaceable'))
    expect(screen.queryByText(/^Contact us at/)).toBeNull()
  })

  it('promises no pickup abroad, and asks for no packaging in Europe', () => {
    const bullets = (region: any) => {
      store.region = region
      const { unmount } = render(<DeliveryInfo {...policy} returnDays={14} />)
      fireEvent.click(screen.getByText('Easy Returns'))
      const seen = [/^Raise a return request within 14 days/, /unused and in original packaging/, /^Free pickup/, /after pickup$/].map(t => !!screen.queryByText(t))
      unmount()
      return seen
    }
    expect(bullets(INDIA_REGION)).toEqual([true, true, true, true])
    expect(bullets(AMERICA)).toEqual([true, true, false, false])
    expect(bullets(GERMANY)).toEqual([true, false, false, false])
  })

  it('leaves the free-delivery tile out when no threshold applies, in India too ("On orders above ₹0")', () => {
    const { unmount } = render(<DeliveryInfo {...policy} freeShippingThreshold={0} />)
    expect(screen.queryByText('Free Delivery')).not.toBeInTheDocument()
    expect(screen.queryByText('On orders above ₹0')).not.toBeInTheDocument()
    unmount()
    store.region = AMERICA
    render(<DeliveryInfo {...policy} freeShippingThreshold={0} />)
    expect(screen.queryByText('Free Delivery')).not.toBeInTheDocument()
    expect(screen.getByText('Easy Returns')).toBeInTheDocument()
    expect(screen.getByText('100% Genuine').closest('button')).toHaveClass('col-span-2')
  })

  it.each([true, false])('promises no guarantee, no days and no "100% Genuine" for faulty goods in Europe (replaced: %s)', replacementAllowed => {
    store.region = GERMANY
    store.email = 'hello@asha.example'
    const { container } = render(<DeliveryInfo {...policy} returnDays={14} replacementAllowed={replacementAllowed} />)
    const tiles = [...container.querySelectorAll('.grid button')].map(b => b.textContent)
    expect(tiles).toEqual(['Free DeliveryOn orders above €999.00', 'Easy Returns14-day return policy', 'If something is faultyRepair or replacement'])
    const faulty = screen.getByText('If something is faulty')
    expect(faulty.closest('button')).toHaveClass('col-span-2')
    fireEvent.click(faulty)
    const popup = document.querySelector('.fixed')!
    expect(popup.querySelector('p.leading-relaxed')).toHaveTextContent('Arrived damaged or faulty? The store repairs or replaces it. Your legal rights for faulty goods apply.')
    expect([...popup.querySelectorAll('li')].map(li => li.textContent)).toEqual(['Contact us at hello@asha.example for assistance'])
    expect(popup.querySelector('a')).toHaveAttribute('href', '/legal/return-refund-policy')
  })

  it('keeps the guarantee and "100% Genuine" outside Europe', () => {
    for (const region of [INDIA_REGION, AMERICA]) {
      store.region = region
      const { container, unmount } = render(<DeliveryInfo {...policy} />)
      expect([...container.querySelectorAll('.grid button')].slice(2).map(b => b.textContent)).toEqual([
        'Free Replacement10-day guarantee',
        '100% GenuineVerified authentic products',
      ])
      unmount()
    }
  })

  it('sets no 48 hours for a fault in Europe where a product can’t be returned', () => {
    const line = (region: any) => {
      store.region = region
      const { unmount } = render(<DeliveryInfo {...policy} returnAllowed={false} />)
      fireEvent.click(screen.getByText('Non-Returnable'))
      const seen = [!!screen.queryByText(/within 48 hours/), !!screen.queryByText(/^Wrong item received/)]
      unmount()
      return seen
    }
    expect(line(INDIA_REGION)).toEqual([true, true])
    expect(line(GERMANY)).toEqual([false, true])
  })

  it('says "Prepaid orders only" in India alone, where cash on delivery sets other products apart', () => {
    const { unmount } = render(<DeliveryInfo {...policy} />)
    fireEvent.click(screen.getByText('Secure Payment'))
    expect(screen.getByText('Prepaid orders only for this product')).toBeInTheDocument()
    unmount()
    store.region = GERMANY
    render(<DeliveryInfo {...policy} />)
    fireEvent.click(screen.getByText('Secure Payment'))
    expect(screen.queryByText('Prepaid orders only for this product')).not.toBeInTheDocument()
    expect(screen.getByText('256-bit SSL encrypted checkout')).toBeInTheDocument()
  })

  it('keeps "Secure Payment" on one line abroad, where no badges stand beside it', () => {
    const { unmount } = render(<DeliveryInfo {...policy} />)
    expect(screen.getByText('Secure Payment')).toHaveClass('w-10')
    unmount()
    store.region = GERMANY
    render(<DeliveryInfo {...policy} />)
    expect(screen.getByText('Secure Payment')).not.toHaveClass('w-10')
    expect(screen.getByText('Secure Payment')).toHaveClass('whitespace-nowrap')
  })
})
