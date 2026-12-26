// The AI Site Studio's cart and checkout parts share the built-in pages' state: an AI layout of the checkout parts
// must place exactly the order the built-in checkout places.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import type { ReactNode } from 'react'

const push = vi.fn()
const replace = vi.fn()
const clearCart = vi.fn()
let search = 'intent=tok'
const item = {
  id: 'ci1',
  product_id: 'p1',
  variant_id: null,
  sub_variant_id: null,
  quantity: 2,
  price_at_addition: 250,
  buy_mode: 'unit',
  buy_unit: null,
  cart_item_unit: null,
  products: { id: 'p1', name: 'Brass Lamp', slug: 'brass-lamp', sku: 'BL1', base_price: 250, price_ex_gst: 211.86, mrp: 300, gst_percentage: 18, stock_status: 'In Stock', brand_name: 'Acme', category_id: null, is_active: true, is_cod_allowed: true, product_images: [] },
  variant: null,
  sub_variant: null,
}

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => new URLSearchParams(search),
  usePathname: () => '/checkout',
}))
vi.mock('@/contexts/CartContext', () => ({
  useCart: () => ({
    cartItems: [item],
    savedItems: [],
    cartCount: 1,
    isLoading: false,
    getCartTotal: () => 500,
    getCartTax: () => 76.27,
    getAddonsTotal: () => 0,
    clearCart,
    removeFromCart: vi.fn(),
    updateQuantity: vi.fn(),
    saveForLater: vi.fn(),
    moveToCart: vi.fn(),
  }),
}))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', email: 'a@b.c', firstName: 'A', lastName: null, phone: null }, isLoading: false }) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => async () => true }))
// No region reads as India; a test sets one for a store elsewhere.
const cfg = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/contexts/StoreConfigContext', () => ({
  useStoreConfig: () => ({
    flags: { razorpayEnabled: false, codEnabled: true, gstEnabled: true, upiEnabled: false },
    identity: { name: 'Shop', email: 's@x.in', phone: '' },
    region: cfg.region,
  }),
}))
vi.mock('@/components/visitor/FeaturedForYou', () => ({ default: () => null }))
vi.mock('@/components/visitor/cart/MobileCheckoutBar', () => ({ default: () => null }))
vi.mock('@/components/visitor/cart/CouponNudge', () => ({ default: () => null }))
vi.mock('@/components/visitor/cart/YourCoupons', () => ({ default: () => null }))
vi.mock('@/components/visitor/cart/CartUpsellRow', () => ({ default: () => null }))
vi.mock('@/components/storefront-ai/CartInsightPanel', () => ({ default: () => null }))
vi.mock('@/lib/client/analytics', () => ({ trackBeginCheckout: vi.fn() }))
vi.mock('@/components/payments', () => ({
  PaymentSections: ({ value, onChange, cod }: any) => (
    <div>
      {cod && (
        <label>
          <input type="radio" checked={value === 'cod'} onChange={() => onChange('cod')} /> COD
        </label>
      )}
    </div>
  ),
  UpiManualDialog: () => null,
  razorpayDisplayConfig: () => ({}),
  upiFlag: (f: any) => !!f.upiEnabled,
  useUpiPayment: () => ({ manual: null, busy: false, error: null, start: vi.fn(), confirmUtr: vi.fn(), dismissManual: vi.fn(), clearError: vi.fn() }),
}))

import CheckoutView, { CheckoutGate } from '@/components/visitor/site/code/parts/checkout/CheckoutView'
import { CheckoutProvider } from '@/components/visitor/site/code/parts/checkout/context'
import { AddressFormPart, ContactFormPart, DeliveryOptionsPart, OrderSummaryPart, PaymentStepPart } from '@/components/visitor/site/code/parts/checkout/parts'
import CartView from '@/components/visitor/site/code/parts/cart/CartView'
import { CartPartsProvider } from '@/components/visitor/site/code/parts/cart/context'
import { CartLinesPart, CartSummaryPart, CheckoutButtonPart } from '@/components/visitor/site/code/parts/cart/parts'
import { defaultsForCountry } from '@/lib/region/store-region'

const PUNE = { id: 'a1', full_name: 'Test Person', address_line1: '1 Road', city: 'Pune', state: 'MH', postal_code: '411001', country: 'IN', phone: '999' }
const calls: { url: string; body: any }[] = []
const server = { address: PUNE as Record<string, unknown>, rate: {} as Record<string, unknown>, stripe: false, paypal: false, signedOut: false }
beforeEach(() => {
  calls.length = 0
  push.mockReset()
  search = 'intent=tok'
  cfg.region = undefined
  server.address = PUNE
  server.rate = { charge: 40, codFee: 0, serviceable: true }
  server.stripe = false
  server.paypal = false
  server.signedOut = false
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null
      calls.push({ url, body })
      if (server.signedOut && url === '/api/checkout/intents') return { ok: false, status: 401, json: async () => ({ error: 'Unauthorized' }) }
      if (server.signedOut && url === '/api/coupons/apply') return { ok: false, status: 401, json: async () => ({ error: 'Sign in to use this coupon.' }) }
      const json =
        url.startsWith('/api/checkout/intents/') ? { mode: 'cart', addressId: 'a1', shippingCharge: 40 }
        : url === '/api/checkout/intents' ? { intent: 'new-intent' }
        : url === '/api/user/addresses' ? { addresses: [server.address] }
        : url === '/api/shipping/rate' ? server.rate
        : url === '/api/orders/create' ? { order: { id: 'o1' } }
        : url === '/api/stripe/status' ? { available: server.stripe }
        : url === '/api/paypal/status' ? { available: server.paypal }
        : url === '/api/paypal/checkout' ? { url: 'https://www.sandbox.paypal.com/checkoutnow?token=PPORDER1' }
        : url === '/api/orders/draft' ? { draftToken: 'dt1' }
        : url === '/api/stripe/checkout' ? { url: 'https://checkout.stripe.com/c/pay/cs_test_1' }
        : {}
      return { ok: true, status: 200, json: async () => json }
    })
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function placeCod() {
  const btn = await screen.findByRole('button', { name: /place order — pay on delivery/i })
  fireEvent.submit(btn.closest('form')!)
  await waitFor(() => expect(calls.some(c => c.url === '/api/orders/create')).toBe(true))
  return calls.find(c => c.url === '/api/orders/create')!.body
}

describe('the checkout in a design preview', () => {
  const line = { id: 'l1', name: 'Lamp', price: 20, qty: 2 } as any
  const text = () => {
    const { container } = render(
      <>
        <ContactFormPart demo />
        <AddressFormPart demo />
        <PaymentStepPart demo={[line]} />
      </>
    )
    return container.textContent ?? ''
  }

  it('an Indian store sees an Indian shopper and its ways to pay', () => {
    const shown = text()
    for (const w of ['Asha Verma', 'Bengaluru, Karnataka 560038', 'UPI', 'Cash on delivery', 'Pay ₹40']) expect(shown).toContain(w)
  })

  it('a German store sees nothing of India', () => {
    cfg.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    const shown = text()
    for (const w of ['Alex Morgan', '10115 Sample Town', 'Germany', '+49 ', 'PayPal', 'Bank transfer', 'Order and pay']) expect(shown).toContain(w)
    expect(shown).not.toMatch(/Asha|Bengaluru|UPI|netbanking|Cash on delivery|\+91/)
  })
})

describe('cart and checkout parts', () => {
  it('built-in checkout and an AI composition place the same order', async () => {
    render(<CheckoutView />)
    expect(await screen.findByText('Place Order')).toBeTruthy()
    const builtIn = await placeCod()
    expect(push).toHaveBeenCalledWith('/account/orders/confirmation?orderId=o1')
    cleanup()
    calls.length = 0
    push.mockReset()

    const Section = ({ children }: { children: ReactNode }) => <section>{children}</section>
    render(
      <CheckoutProvider builtInPayment={false}>
        <CheckoutGate>
          <Section>
            <PaymentStepPart />
          </Section>
          <Section>
            <OrderSummaryPart />
            <AddressFormPart />
            <DeliveryOptionsPart />
          </Section>
        </CheckoutGate>
      </CheckoutProvider>
    )
    expect(await screen.findByText('Test Person')).toBeTruthy()
    fireEvent.change(screen.getByPlaceholderText('Any special instructions or requests...'), { target: { value: 'ring bell' } })
    const ai = await placeCod()
    expect(push).toHaveBeenCalledWith('/account/orders/confirmation?orderId=o1')
    expect(ai).toEqual({ ...builtIn, notes: 'ring bell' })
    expect(builtIn).toMatchObject({ paymentMethod: 'cod', shippingAmount: 40, codFeeAmount: 0, couponId: null, discountAmount: 0 })
  })

  it('cart parts in any order share one cart', async () => {
    render(<CartView />)
    expect(screen.getByText('Shopping Cart')).toBeTruthy()
    cleanup()
    render(
      <CartPartsProvider>
        <CheckoutButtonPart />
        <CartSummaryPart />
        <CartLinesPart variant="cards" />
      </CartPartsProvider>
    )
    expect(screen.getAllByText('Brass Lamp').length).toBeGreaterThan(0)
    expect(screen.getByText('Total')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /proceed to checkout/i }))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/checkout/review?intent=new-intent'))
  })

  it('goes to sign in when the checkout finds nobody signed in', async () => {
    server.signedOut = true
    render(<CartView />)
    fireEvent.click(screen.getByRole('button', { name: /proceed to checkout/i }))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/login?redirect=/checkout'))
  })

  it('sends a shopper the coupon check finds signed out to sign in, back to the cart with the code', async () => {
    server.signedOut = true
    render(<CartView />)
    fireEvent.change(screen.getByPlaceholderText('Coupon code'), { target: { value: 'save10' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    const link = await screen.findByRole('link', { name: 'Sign in to use this coupon.' })
    expect(link.getAttribute('href')).toContain('/login?redirect=%2Fcart%3Fcoupon%3DSAVE10')
  })
})

describe('checkout for a store abroad', () => {
  const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
  const LONDON = { ...PUNE, city: 'London', state: '', postal_code: 'SW1A 1AA', country: 'GB' }
  const rateCalls = () => calls.filter(c => c.url === '/api/shipping/rate')

  it('prices by the address country and warns of import duties across a border, unlike an Indian store', async () => {
    render(<CheckoutView />)
    expect(await screen.findByText('Test Person')).toBeTruthy()
    await waitFor(() => expect(rateCalls().length).toBeGreaterThan(0))
    expect(rateCalls().every(c => !('country' in c.body))).toBe(true)
    expect(screen.queryByText('Import duties and taxes')).toBeNull()
    cleanup()
    calls.length = 0

    cfg.region = GERMANY
    server.address = LONDON
    render(<CheckoutView />)
    expect(await screen.findByText('Import duties and taxes')).toBeTruthy()
    await waitFor(() => expect(rateCalls().length).toBeGreaterThan(0))
    expect(rateCalls()[0].body).toMatchObject({ destinationPin: 'SW1A 1AA', country: 'GB' })
  })

  it('names the cost on the button that places the order, in Europe only', async () => {
    cfg.region = GERMANY
    render(<CheckoutView />)
    expect(await screen.findByRole('button', { name: 'Order and pay' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /place order/i })).toBeNull()
    cleanup()
    cfg.region = { country: 'US', isIndia: false, ...defaultsForCountry('US') }
    render(<CheckoutView />)
    expect(await screen.findByRole('button', { name: /place order — pay on delivery/i })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Order and pay' })).toBeNull()
  })

  it('pays by card on Stripe\'s page when the store has it connected, still saying Order and pay', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, pathname: '/checkout', search: '', assign })
    cfg.region = GERMANY
    server.stripe = true
    render(<CheckoutView />)
    const row = await screen.findByTestId('stripe-pay-row')
    fireEvent.click(row.querySelector('input')!)
    const btn = await screen.findByRole('button', { name: 'Order and pay' })
    fireEvent.submit(btn.closest('form')!)
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_test_1'))
    expect(calls.find(c => c.url === '/api/stripe/checkout')!.body).toMatchObject({ draftToken: 'dt1', ordersPath: '/account/orders' })
    expect(calls.some(c => c.url === '/api/orders/create')).toBe(false)
  })

  it('never offers the card to an Indian store', async () => {
    server.stripe = true
    render(<CheckoutView />)
    expect(await screen.findByText('Test Person')).toBeTruthy()
    expect(screen.queryByTestId('stripe-pay-row')).toBeNull()
    expect(calls.some(c => c.url === '/api/stripe/status')).toBe(false)
  })

  it('pays on PayPal\'s page beside the card, still saying Order and pay', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, pathname: '/checkout', search: '', assign })
    cfg.region = GERMANY
    server.stripe = true
    server.paypal = true
    render(<CheckoutView />)
    expect(await screen.findByTestId('stripe-pay-row')).toBeTruthy()
    const row = await screen.findByTestId('paypal-pay-row')
    fireEvent.click(row.querySelector('input')!)
    const btn = await screen.findByRole('button', { name: 'Order and pay' })
    fireEvent.submit(btn.closest('form')!)
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://www.sandbox.paypal.com/checkoutnow?token=PPORDER1'))
    expect(calls.find(c => c.url === '/api/paypal/checkout')!.body).toMatchObject({ draftToken: 'dt1', ordersPath: '/account/orders' })
    expect(calls.some(c => c.url === '/api/orders/create')).toBe(false)
    expect(calls.some(c => c.url === '/api/stripe/checkout')).toBe(false)
  })

  it('never offers PayPal to an Indian store', async () => {
    server.paypal = true
    render(<CheckoutView />)
    expect(await screen.findByText('Test Person')).toBeTruthy()
    expect(screen.queryByTestId('paypal-pay-row')).toBeNull()
    expect(calls.some(c => c.url === '/api/paypal/status')).toBe(false)
  })

  it('says why the zones refuse an address, never a pincode', async () => {
    cfg.region = GERMANY
    server.address = LONDON
    server.rate = { serviceable: false, refusal: 'country' }
    render(<CheckoutView />)
    expect(await screen.findByText(/We don't deliver to this country/)).toBeTruthy()
    expect(screen.queryByText(/pincode/i)).toBeNull()
  })

  it('says an Indian store with no courier cannot deliver yet, not to try another address', async () => {
    server.rate = { serviceable: false, source: 'no_courier' }
    render(<CheckoutView />)
    expect(await screen.findByText(/This store can't deliver orders yet/)).toBeTruthy()
    expect(screen.queryByText(/use a different delivery address/)).toBeNull()
  })
})
