import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { INDIA_REGION } from '@/lib/region/store-region'

// A cart that changed since the page was opened is refused once: the page then shows it as it is, before it can be ordered.
const store = vi.hoisted(() => ({
  cart: {} as any,
  upi: false,
  router: { push: vi.fn(), replace: vi.fn() },
  search: new URLSearchParams('intent=tok&addressId=a1'),
}))
vi.mock('next/navigation', () => ({ useRouter: () => store.router, useSearchParams: () => store.search }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ flags: { gstEnabled: true, upiEnabled: store.upi }, identity: { name: 'Halo' }, region: INDIA_REGION }) }))
vi.mock('@/contexts/CartContext', () => ({ useCart: () => store.cart }))
const user = vi.hoisted(() => ({ id: 'u1' }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user, isLoading: false }) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('@/components/visitor/FeaturedForYou', () => ({ default: () => null }))
vi.mock('@/components/visitor/skeletons/commerce', () => ({ CheckoutSkeleton: () => null }))
vi.mock('@/components/ui/ImgWithSkeleton', () => ({ default: () => null }))
vi.mock('@/components/payments/razorpay-bank', () => ({ watchBankTransfer: vi.fn() }))
vi.mock('@/components/payments', () => ({
  PaymentSections: () => null,
  UpiManualDialog: () => null,
  razorpayDisplayConfig: () => ({}),
  upiFlag: (f: any) => f.upiEnabled === true,
  useUpiPayment: () => ({ error: null, manual: null, clearError: vi.fn(), start: vi.fn() }),
}))

import CheckoutPage from '@business/app/(business)/business/checkout/page'

const address = { id: 'a1', full_name: 'Priya Shah', address_line1: '12 MG Road', city: 'Pune', state: 'MH', postal_code: '411001', country: 'IN', phone: '9800000000' }
const nails = {
  id: 'l1', product_id: 'p1', variant_id: null, sub_variant_id: null, quantity: '3', buy_mode: 'unit', price_at_addition: 23.6,
  products: { id: 'p1', name: 'Nails', slug: 'nails', sku: 'N', base_price: 23.6, mrp: null, gst_percentage: 18, product_images: [] },
}
const answer = (data: unknown, status = 200) => ({ ok: status === 200, status, json: async () => data })

describe('business checkout of a cart that changed', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    store.cart = {
      cartItems: [nails], cartCount: 1, isLoading: false, clearCart: vi.fn(), refreshCart: vi.fn(),
      getCartTotal: () => 70.8, getCartTax: () => 10.8, getAddonsTotal: () => 0,
    }
  })

  it.each([
    ['paid online', true, '/api/orders/draft'],
    ['paid later', false, '/api/orders/create'],
  ])('%s: loads the cart again and orders nothing', async (_name, upi, url) => {
    store.upi = upi
    const fetched = vi.fn(async (asked: string, _init?: RequestInit) => {
      if (asked.startsWith('/api/checkout/intents/')) return answer({ mode: 'cart', addressId: 'a1' })
      if (asked === '/api/user/addresses') return answer({ addresses: [address] })
      if (asked === '/api/shipping/rate') return answer({ charge: 0, serviceable: true })
      if (asked === url) return answer({ error: 'Your cart changed', code: 'CART_CHANGED' }, 409)
      return answer({})
    })
    vi.stubGlobal('fetch', fetched)
    render(<CheckoutPage />)
    const [place] = await screen.findAllByRole('button', { name: /Place Order|Pay/i })
    await waitFor(() => expect(place).toBeEnabled())
    fireEvent.submit(place.closest('form')!)
    expect((await screen.findAllByText('Your cart changed')).length).toBeGreaterThan(0)
    expect(fetched.mock.calls.filter(c => c[0] === url)).toHaveLength(1)
    expect(store.cart.refreshCart).toHaveBeenCalledTimes(1)
    expect(store.cart.clearCart).not.toHaveBeenCalled()
  })
})
