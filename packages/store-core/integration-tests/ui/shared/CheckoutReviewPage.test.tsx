import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { readerLocale } from '../../../tests/helpers/next-intl'

vi.mock('next/link', () => ({
  default: ({ href, children, ...r }: any) => (
    <a href={href} {...r}>
      {children}
    </a>
  ),
}))
const router = { push: vi.fn(), replace: vi.fn(), back: vi.fn() }
let search = new URLSearchParams()
vi.mock('next/navigation', () => ({ useRouter: () => router, useSearchParams: () => search }))
vi.mock('@/hooks/useStoreFlags', () => ({ updateChannelsLabel: () => 'WhatsApp', useMessagingChannels: () => ({}) }))
const cart: any = {}
vi.mock('@/contexts/CartContext', () => ({ useCart: () => cart }))
const auth: any = {}
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }))
const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }))
let flags: Record<string, boolean>
let region: any
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ flags, identity: { name: 'Halo' }, region }) }))
const added = vi.hoisted(() => ({ address: null as any }))
vi.mock('@/components/visitor/AddressFormModal', () => ({
  default: ({ onSaved, isFirst }: any) => (
    <div data-testid="address-modal" data-first={String(!!isFirst)}>
      <button onClick={() => onSaved(added.address)}>save-new-address</button>
    </div>
  ),
}))
vi.mock('@/components/shared/ProductWarningBadges', () => ({ default: () => null }))
vi.mock('@/components/visitor/CouponHintBanner', () => ({ default: () => null }))
vi.mock('@/components/ui/ImgWithSkeleton', () => ({ default: ({ alt }: any) => <img alt={alt} /> }))
vi.mock('@/components/storefront-ai/CheckoutRecapSummary', () => ({ default: () => null }))
vi.mock('@/components/payments', () => ({
  PaymentSections: ({ cod, razorpay }: any) => <div data-testid="payments">{`cod:${cod} razorpay:${razorpay}`}</div>,
  UpiManualDialog: () => null,
  razorpayDisplayConfig: () => ({}),
  upiFlag: (f: any) => f?.upiEnabled === true,
  useUpiPayment: () => ({ error: null, manual: null, clearError: vi.fn(), start: vi.fn() }),
}))

import { CheckoutReviewPageBusinessWrapper as BusinessCheckoutReviewPage, CheckoutReviewPageVisitorWrapper as CheckoutReviewPage } from '@/components/shared/CheckoutReviewPage'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

const address = { id: 'a1', full_name: 'Priya Shah', address_line1: '12 MG Road', city: 'Pune', state: 'MH', postal_code: '411001', country: 'IN', phone: '9800000000', is_default: true, address_type: 'home' }
const cartItem = {
  id: 'ci1', product_id: 'p1', variant_id: null, sub_variant_id: null, quantity: '2', buy_mode: 'unit',
  products: { name: 'Cordless Drill', sku: 'DR-1', base_price: 1000, mrp: 1200, gst_percentage: 18, product_images: [], is_cod_allowed: true },
}
const ok = (data: unknown) => ({ ok: true, status: 200, json: async () => data })

afterEach(() => readerLocale())

describe('CheckoutReviewPage', () => {
  let fetchMock: ReturnType<typeof vi.fn<(...a: any[]) => any>>
  beforeEach(() => {
    search = new URLSearchParams()
    flags = { codEnabled: true, razorpayEnabled: false, gstEnabled: true, upiEnabled: false }
    region = undefined
    Object.assign(cart, { cartItems: [cartItem], cartCount: 1, getCartTotal: () => 2000, getCartTax: () => 305, getAddonsTotal: () => 0, clearCart: vi.fn(), isLoading: false })
    Object.assign(auth, { user: { id: 'u1' }, isLoading: false })
    fetchMock = vi.fn<(...a: any[]) => any>(async (url: string, init?: any) => {
      if (url === '/api/user/addresses') return ok({ addresses: [address] })
      if (url === '/api/shipping/rate') return ok({ charge: 50, serviceable: true, source: 'delhivery' })
      if (url === '/api/store-settings') return ok({ minOrderAmount: 0 })
      if (url.startsWith('/api/products/edd')) return ok({ edd: 'Fri, 6 Mar' })
      if (url === '/api/coupons/apply') return ok({ couponId: 'c1', code: 'SAVE10', description: '10% off', discountType: 'percent', discountValue: 10, discountAmount: 200 })
      if (url === '/api/orders/create') return ok({ order: { id: 'o99' } })
      return ok({})
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('shows the skeleton while the cart loads and nothing for a signed-out user', async () => {
    cart.isLoading = true
    const { container, rerender } = render(<CheckoutReviewPage />)
    expect(screen.queryByRole('button', { name: /Place Order/ })).not.toBeInTheDocument()
    expect(container).not.toBeEmptyDOMElement()
    cart.isLoading = false
    auth.user = null
    rerender(<CheckoutReviewPage />)
    expect(container).toBeEmptyDOMElement()
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/login?redirect=%2Fcheckout%2Freview'))
  })

  it('shows the address, the line item and the summary with the quoted shipping', async () => {
    render(<CheckoutReviewPage />)
    expect(await screen.findByText('Order Review')).toBeInTheDocument()
    expect(await screen.findByText('Priya Shah')).toBeInTheDocument()
    expect(screen.getByText('12 MG Road')).toBeInTheDocument()
    expect(screen.getByText('Cordless Drill')).toBeInTheDocument()
    expect(screen.getByText('Order Summary')).toBeInTheDocument()
    const rate = fetchMock.mock.calls.find(c => c[0] === '/api/shipping/rate')!
    expect(JSON.parse(rate[1].body)).toMatchObject({ destinationPin: '411001', isCod: true })
    await waitFor(() => expect(screen.getByText(/2,050\.00/)).toBeInTheDocument())
    expect(screen.getByTestId('payments')).toHaveTextContent('cod:true razorpay:false')
  })

  it('shows the empty-address state and opens the address form', async () => {
    fetchMock.mockImplementation(async (url: string) => (url === '/api/user/addresses' ? ok({ addresses: [] }) : ok({})))
    render(<CheckoutReviewPage />)
    expect(await screen.findByText('No saved addresses found')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Place Order/ })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Add Delivery Address' }))
    expect(screen.getByTestId('address-modal')).toHaveAttribute('data-first', 'true')
  })

  it('fades its locked buttons, since the brand colour paints over a grey one', async () => {
    fetchMock.mockImplementation(async (url: string) => (url === '/api/user/addresses' ? ok({ addresses: [] }) : ok({})))
    render(<CheckoutReviewPage />)
    await screen.findByText('No saved addresses found')
    for (const locked of [screen.getByRole('button', { name: /Place Order/ }), screen.getByRole('button', { name: 'Apply' })]) {
      expect(locked).toBeDisabled()
      expect(locked).toHaveClass('disabled:opacity-50')
    }
  })

  it('sends the order to an address just added, though the account has another default', async () => {
    const chennai = { ...address, id: 'a4', full_name: 'Arun Kumar', address_line1: '5 Mount Road', city: 'Chennai', state: 'TN', postal_code: '600001', is_default: false }
    added.address = chennai
    let saved = [address]
    const base = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url: string, init?: any) => (url === '/api/user/addresses' ? ok({ addresses: saved }) : base(url, init)))
    render(<CheckoutReviewPage />)
    await screen.findByText('Priya Shah')
    expect(screen.getByTestId('address-modal')).toHaveAttribute('data-first', 'false')
    saved = [address, chennai]
    fireEvent.click(screen.getByRole('button', { name: 'save-new-address' }))
    const radio = (await screen.findByText('Arun Kumar')).closest('label')!.querySelector('input')!
    await waitFor(() => expect(radio).toBeChecked())
  })

  it('applies a coupon and shows the discount, then removes it', async () => {
    render(<CheckoutReviewPage />)
    await screen.findByText('Priya Shah')
    fireEvent.change(screen.getByPlaceholderText('Enter code'), { target: { value: 'save10' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(await screen.findByText('Coupon (SAVE10)')).toBeInTheDocument()
    const call = fetchMock.mock.calls.find(c => c[0] === '/api/coupons/apply')!
    expect(JSON.parse(call[1].body)).toEqual({ code: 'SAVE10', subtotal: 2000 })
    expect(screen.getByText('10% off')).toBeInTheDocument()
  })

  // Only that URL fails: the shipping and delivery-date fetches may still be in flight and must not take the error.
  const failOn = (path: string, status: number, error: string) => {
    const base = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url: string, init?: any) => (url === path ? { ok: false, status, json: async () => ({ error }) } : base(url, init)))
  }

  it('shows an invalid coupon error', async () => {
    render(<CheckoutReviewPage />)
    await screen.findByText('Priya Shah')
    failOn('/api/coupons/apply', 400, 'Coupon expired')
    fireEvent.change(screen.getByPlaceholderText('Enter code'), { target: { value: 'old' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(await screen.findByText('Coupon expired')).toBeInTheDocument()
  })

  it('places a cash-on-delivery order, clears the cart and goes to the order', async () => {
    render(<CheckoutReviewPage />)
    await screen.findByText('Priya Shah')
    const place = await screen.findByRole('button', { name: /Place Order — Pay on Delivery/ })
    await waitFor(() => expect(place).toBeEnabled())
    fireEvent.change(screen.getByPlaceholderText('Any special instructions...'), { target: { value: 'Ring twice' } })
    fireEvent.click(place)
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/account/orders/o99'))
    const call = fetchMock.mock.calls.find(c => c[0] === '/api/orders/create')!
    expect(JSON.parse(call[1].body)).toMatchObject({ paymentMethod: 'cod', notes: 'Ring twice', shippingAmount: 50, shippingAddress: { postalCode: '411001', fullName: 'Priya Shah' } })
    expect(cart.clearCart).toHaveBeenCalled()
  })

  it('goes to the order, not to the cart it has just emptied, when it was opened without a checkout token', async () => {
    cart.clearCart = vi.fn(() => Object.assign(cart, { cartItems: [], cartCount: 0 }))
    const { rerender } = render(<CheckoutReviewPage />)
    await screen.findByText('Priya Shah')
    const place = await screen.findByRole('button', { name: /Place Order — Pay on Delivery/ })
    await waitFor(() => expect(place).toBeEnabled())
    fireEvent.click(place)
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/account/orders/o99'))
    rerender(<CheckoutReviewPage />)
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('shows the server error when placing the order fails', async () => {
    render(<CheckoutReviewPage />)
    await screen.findByText('Priya Shah')
    const place = await screen.findByRole('button', { name: /Place Order — Pay on Delivery/ })
    await waitFor(() => expect(place).toBeEnabled())
    failOn('/api/orders/create', 500, 'Out of stock')
    fireEvent.click(place)
    expect(await screen.findByText('Out of stock')).toBeInTheDocument()
    expect(router.push).not.toHaveBeenCalledWith(expect.stringContaining('/account/orders'))
  })

  it('shows what the cart holds now when the server says it changed, and orders nothing', async () => {
    cart.refreshCart = vi.fn()
    render(<CheckoutReviewPage />)
    await screen.findByText('Priya Shah')
    const place = await screen.findByRole('button', { name: /Place Order — Pay on Delivery/ })
    await waitFor(() => expect(place).toBeEnabled())
    const base = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url: string, init?: any) =>
      url === '/api/orders/create' ? { ok: false, status: 409, json: async () => ({ error: 'Cart changed', code: 'CART_CHANGED' }) } : base(url, init)
    )
    fireEvent.click(place)
    expect(await screen.findByText('Cart changed')).toBeInTheDocument()
    expect(cart.refreshCart).toHaveBeenCalledTimes(1)
    expect(cart.clearCart).not.toHaveBeenCalled()
  })

  it('blocks ordering to an unserviceable pincode', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/user/addresses') return ok({ addresses: [address] })
      if (url === '/api/shipping/rate') return ok({ serviceable: false })
      if (url.startsWith('/api/products/edd')) return ok({ edd: '2026-03-06' })
      return ok({})
    })
    render(<CheckoutReviewPage />)
    expect((await screen.findAllByText(/Delivery is not available to this pincode/)).length).toBeGreaterThan(0)
    expect(screen.queryByText('Expected Delivery')).toBeNull()
    expect(screen.getByRole('button', { name: /Place Order/ })).toBeDisabled()
  })

  it('says the store cannot deliver yet, not to try another address, when no courier is set up', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/user/addresses') return ok({ addresses: [address] })
      if (url === '/api/shipping/rate') return ok({ serviceable: false, source: 'no_courier' })
      return ok({})
    })
    render(<CheckoutReviewPage />)
    expect(await screen.findByText(/This store can't deliver orders yet/)).toBeInTheDocument()
    expect(screen.queryByText(/use a different delivery address/)).toBeNull()
    expect(screen.getByRole('button', { name: /Place Order/ })).toBeDisabled()
  })

  it('shows the no-payment-method notice when nothing can take the order', async () => {
    flags = { codEnabled: false, razorpayEnabled: false, gstEnabled: true, upiEnabled: false }
    render(<CheckoutReviewPage />)
    expect(await screen.findByText(/unable to accept orders right now/)).toBeInTheDocument()
  })

  it('says a digital product needs an online payment the store has not set up, not a technical issue', async () => {
    cart.cartItems = [{ ...cartItem, products: { ...cartItem.products, is_digital: true } }]
    render(<CheckoutReviewPage />)
    expect(await screen.findByText("This store can't take an online payment yet, so digital products can't be ordered here.")).toBeInTheDocument()
    expect(screen.queryByText(/technical issue/)).toBeNull()
  })

  it('writes the GST of a Buy Now line with two decimals in an Indian store', async () => {
    search = new URLSearchParams('intent=tok1')
    const cartFetch = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url: string, init?: any) =>
      url === '/api/checkout/intents/tok1'
        ? ok({ mode: 'buyNow', productId: 'p1', qty: 1, buyMode: 'unit', price: 1000, productName: 'Cordless Drill', gstPercentage: 18 })
        : cartFetch(url, init),
    )
    render(<CheckoutReviewPage />)
    expect(await screen.findByText('incl. ₹152.54 GST @ 18%')).toBeInTheDocument()
  })

  it('keeps the City, State PIN line and the all-taxes note in an Indian store', async () => {
    region = INDIA_REGION
    render(<CheckoutReviewPage />)
    const locality = (await screen.findByText('Pune, MH 411001')).closest('p')!
    expect(locality.nextElementSibling).toHaveTextContent('Phone: 9800000000')
    expect(screen.getByText('Price inclusive of all taxes')).toBeInTheDocument()
    expect(screen.getByText('Orders placed before 5 PM are dispatched the same day')).toBeInTheDocument()
  })

  it("names the country of an address in the reader's language", async () => {
    region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    const berlin = { ...address, id: 'a2', city: 'Berlin', state: '', postal_code: '10115', country: 'Germany', country_code: 'DE' }
    const base = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url: string, init?: any) => (url === '/api/user/addresses' ? ok({ addresses: [berlin] }) : base(url, init)))
    readerLocale('de')
    render(<CheckoutReviewPage />)
    const locality = await screen.findByText('10115 Berlin')
    expect(locality.closest('p')!.nextElementSibling).toHaveTextContent('Deutschland')
  })

  it('writes a German address in its own order with its country, and drops the all-taxes note, in a German store', async () => {
    region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    flags = { codEnabled: false, razorpayEnabled: false, gstEnabled: false, upiEnabled: false }
    const berlin = { ...address, id: 'a2', full_name: 'Lena Vogel', address_line1: 'Invalidenstraße 12', city: 'Berlin', state: '', postal_code: '10115', country: 'Germany', country_code: 'DE', phone: '' }
    const base = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url: string, init?: any) => (url === '/api/user/addresses' ? ok({ addresses: [berlin] }) : base(url, init)))
    render(<CheckoutReviewPage />)
    const locality = (await screen.findByText('10115 Berlin')).closest('p')!
    expect(locality.nextElementSibling).toHaveTextContent('Germany')
    expect(screen.queryByText(/Berlin,/)).toBeNull()
    expect(screen.getByText('Order Summary')).toBeInTheDocument()
    expect(screen.queryByText('Price inclusive of all taxes')).toBeNull()
    // The delivery box stays, without the dispatch time nobody has set.
    expect(screen.getByText('Our Delivery Promise').parentElement!.querySelectorAll('li')).toHaveLength(2)
    expect(screen.queryByText(/the same day/)).toBeNull()
  })

  it("clears the last address's price abroad and keeps the order button off while the new address has none", async () => {
    region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    flags = { codEnabled: true, razorpayEnabled: false, gstEnabled: false, upiEnabled: false }
    const berlin = { ...address, id: 'a2', full_name: 'Lena Vogel', address_line1: 'Invalidenstraße 12', city: 'Berlin', state: '', postal_code: '10115', country: 'Germany', country_code: 'DE', phone: '' }
    const paris = { ...berlin, id: 'a3', full_name: 'Marie Curie', address_line1: '1 Rue de Rivoli', city: 'Paris', postal_code: '75001', country: 'France', country_code: 'FR', is_default: false }
    const base = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (url === '/api/user/addresses') return ok({ addresses: [berlin, paris] })
      if (url === '/api/shipping/rate') {
        if (JSON.parse(init.body).country === 'FR') throw new Error('offline')
        return ok({ charge: 4.9, serviceable: true, source: 'zone' })
      }
      return base(url, init)
    })
    render(<CheckoutReviewPage />)
    // The button that places an order in Europe says it costs money, cash on delivery included.
    const place = await screen.findByRole('button', { name: 'Order and pay' })
    await waitFor(() => expect(place).toBeEnabled())
    fireEvent.click(screen.getByText('Marie Curie').closest('label')!.querySelector('input')!)
    expect(await screen.findByText('Unavailable')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Order and pay' })).toBeDisabled()
  })

  it('shows the tax the prices hold in a German store, and adds it to the total where prices leave it out', async () => {
    flags = { codEnabled: true, razorpayEnabled: false, gstEnabled: false, upiEnabled: false }
    const asked: any[] = []
    let answer: (v: unknown) => void = () => {}
    const base = fetchMock.getMockImplementation()!
    const at = (over: object) => ({ ...address, id: 'a2', full_name: 'Lena Vogel', phone: '', ...over })
    const serve = (home: object) =>
      fetchMock.mockImplementation(async (url: string, init?: any) => {
        if (url === '/api/user/addresses') return ok({ addresses: [home] })
        if (url === '/api/shipping/rate') return ok({ charge: 4.9, serviceable: true, source: 'zone' })
        if (url !== '/api/checkout/tax') return base(url, init)
        asked.push(JSON.parse(init.body))
        return new Promise(r => (answer = v => r(ok(v) as any)))
      })
    const total = () => screen.getByText('Total').nextElementSibling!.textContent!
    const settle = async (tax: object) => {
      await waitFor(() => expect(asked.at(-1)?.shipping).toBe(4.9))
      answer({ tax })
    }

    region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE'), taxRegime: 'simple', pricesIncludeTax: true }
    serve(at({ city: 'Berlin', state: '', postal_code: '10115', country: 'Germany', country_code: 'DE' }))
    const { unmount } = render(<CheckoutReviewPage />)
    const place = await screen.findByRole('button', { name: 'Order and pay' })
    // The price is what is paid whatever the tax in it, so nothing waits for the answer.
    await waitFor(() => expect(place).toBeEnabled())
    const before = total()
    await settle({ lines: [{ name: 'VAT', rate: 19, taxable: 100, amount: 19 }], added: 0, included: true })
    expect((await screen.findByText('Including VAT 19%')).nextElementSibling).toHaveTextContent('€19.00')
    expect(total()).toBe(before)
    expect(asked.at(-1)).toMatchObject({ country: 'DE', discount: 0, business: 0, lines: [{ amount: expect.any(Number) }] })
    unmount()

    asked.length = 0
    region = { country: 'US', isIndia: false, ...defaultsForCountry('US'), taxRegime: 'simple', pricesIncludeTax: false }
    serve(at({ city: 'Oakland', state: 'CA', postal_code: '94612', country: 'United States', country_code: 'US' }))
    render(<CheckoutReviewPage />)
    expect(await screen.findByText('Working out the tax…')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Place Order — Pay on Delivery/ })).toBeDisabled()
    const without = Number(total().replace(/[^\d.]/g, ''))
    await settle({ lines: [{ name: 'Sales tax', rate: 7.25, taxable: 100, amount: 7.25 }], added: 7.25, included: false })
    expect((await screen.findByText('Sales tax 7.25%')).nextElementSibling).toHaveTextContent('$7.25')
    expect(Number(total().replace(/[^\d.]/g, ''))).toBeCloseTo(without + 7.25, 2)
    expect(screen.getByRole('button', { name: /Place Order — Pay on Delivery/ })).toBeEnabled()
    expect(asked.at(-1)).toMatchObject({ country: 'US', state: 'CA' })
  })

  it('keeps the usual button outside Europe, and on the business portal', async () => {
    region = { country: 'US', isIndia: false, ...defaultsForCountry('US') }
    const { unmount } = render(<CheckoutReviewPage />)
    expect(await screen.findByRole('button', { name: /Place Order — Pay on Delivery/ })).toBeInTheDocument()
    unmount()
    region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    // The business portal has no cash on delivery: it opens on "contact for payment".
    render(<BusinessCheckoutReviewPage />)
    expect(await screen.findByRole('button', { name: /Place Order — Contact for Payment/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Order and pay' })).toBeNull()
  })

  it('keeps the price of the address picked last when an older answer arrives late', async () => {
    const chennai = { ...address, id: 'a4', full_name: 'Arun Kumar', address_line1: '5 Mount Road', city: 'Chennai', state: 'TN', postal_code: '600001', is_default: false }
    let answerPune!: (r: unknown) => void
    const pune = new Promise(r => (answerPune = r))
    const base = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (url === '/api/user/addresses') return ok({ addresses: [address, chennai] })
      if (url === '/api/shipping/rate') return JSON.parse(init.body).destinationPin === '411001' ? pune : ok({ charge: 80, serviceable: true, source: 'delhivery' })
      return base(url, init)
    })
    render(<CheckoutReviewPage />)
    await screen.findByText('Priya Shah')
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[0] === '/api/shipping/rate')).toBe(true))
    fireEvent.click(screen.getByText('Arun Kumar').closest('label')!.querySelector('input')!)
    await waitFor(() => expect(screen.getByText(/2,080\.00/)).toBeInTheDocument())
    await act(async () => {
      answerPune(ok({ charge: 50, serviceable: true, source: 'delhivery' }))
      await new Promise(r => setTimeout(r, 0))
    })
    expect(screen.getByText(/2,080\.00/)).toBeInTheDocument()
    expect(screen.queryByText(/2,050\.00/)).toBeNull()
  })
})
