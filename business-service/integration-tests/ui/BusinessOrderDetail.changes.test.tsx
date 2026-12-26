// The store's change of a business order's items, answered in the portal as in the shop.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { INDIA_REGION } from '@/lib/region/store-region'

// The installed React has no `use`; the page reads its route params with it, so give it a pass-through.
vi.mock('react', async () => {
  const actual = await vi.importActual<any>('react')
  return { ...actual, use: (v: any) => v }
})
const m = vi.hoisted(() => ({ showToast: vi.fn(), region: undefined as any }))
vi.mock('@/contexts/StoreConfigContext', () => ({
  useStoreConfig: () => ({ flags: {}, orderAutoCancelMinutes: 30, identity: { name: 'Halo' }, region: m.region }),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', email: 'buyer@example.com' }, isLoading: false }) }))
vi.mock('@/contexts/CartContext', () => ({ useCart: () => ({ refreshCart: vi.fn() }) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: m.showToast }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn(async () => true) }))
vi.mock('@/components/business/AccountMobileHeader', () => ({ default: () => null }))
vi.mock('@/components/DelhiveryTracking', () => ({ default: () => null }))
vi.mock('@/components/shared/ProductWarningBadges', () => ({ default: () => null }))
vi.mock('@/components/shared/OrderAddressChange', () => ({ default: () => null }))
vi.mock('@/components/visitor/skeletons/account', () => ({ OrderDetailSkeleton: () => <div role="status">loading order</div> }))
vi.mock('@/lib/tenancy/forms-host', () => ({ documentUrlForLocation: () => 'https://docs.test/invoice' }))
vi.mock('@/components/payments', async () => ({
  PaymentSections: () => <div data-testid="payment-sections" />,
  BankTransferCard: (await vi.importActual<any>('@/components/payments/BankTransferCard')).default,
  ManualPayCard: () => null,
  UpiManualDialog: () => null,
  razorpayDisplayConfig: () => ({}),
  upiFlag: () => false,
  useUpiPayment: () => ({ start: vi.fn(), busy: false, error: null, manual: null, confirmUtr: vi.fn(), dismissManual: vi.fn() }),
}))
vi.mock('@/components/payments/razorpay-bank', () => ({ watchBankTransfer: vi.fn() }))

import BusinessOrderDetailPage from '@business/app/(business)/business/account/orders/[id]/page'

const change = {
  id: 'adj1', status: 'pending_customer', settlement_type: 'none', net_diff: '-1000.00', old_total: '2124.00', new_total: '1124.00', unpaid: true,
  lines: [{ action: 'quantity', old: { name: 'Halo Speaker', quantity: 2, unit: null }, new: { productName: 'Halo Speaker', quantity: 1, unit: null, total: 1000 } }],
}
const order = (over: Record<string, any> = {}) => ({
  id: 'o1', orderNumber: 'ORD-1001', invoiceNumber: null, viewToken: null, totalAmount: 2124, subtotal: 2124, taxAmount: 0, discountAmount: 0,
  businessDiscountAmount: 0, shippingAmount: 0, status: 'confirmed', paymentStatus: 'unpaid', paymentMode: 'credit', razorpayQrImageUrl: null,
  createdAt: '2026-12-20T10:00:00Z', updatedAt: '2026-12-20T10:00:00Z', deliveredAt: null, notes: null, trackingUrl: null, awbNumber: null,
  estimatedDeliveryDate: null, originalOrderId: null, originalOrderNumber: null, orderType: 'cart', isAllDigital: false,
  shippingAddress: { full_name: 'Asha Rao', address_line1: '12 MG Road', city: 'Pune', state: 'MH', postal_code: '411001', phone: '9876543210' },
  items: [{ id: 'i1', productId: 'p1', productName: 'Halo Speaker', productSku: null, variantName: null, subVariantName: null, subVariantSku: null, quantity: 2, unitPrice: 1062, totalPrice: 2124, products: { slug: 'halo-speaker', product_images: [] } }],
  pendingAdjustment: change,
  ...over,
})
const fetchMock = vi.fn()
const answer = (body: unknown, ok = true, status = 200) => ({ ok, status, json: async () => body })
const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')

describe("a business buyer answers the store's change of their order", () => {
  beforeEach(() => {
    m.region = INDIA_REGION
    m.showToast.mockReset()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('sees the lines and what they pay instead, and confirms it as a business buyer', async () => {
    let applied = false
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return (applied = true), answer({ success: true, settlement: 'none' })
      return answer({ order: applied ? order({ pendingAdjustment: null, totalAmount: 1124 }) : order() })
    })
    render(<BusinessOrderDetailPage params={{ id: 'o1' } as any} />)
    expect(await screen.findByRole('heading', { name: 'Changes to your order need your approval' })).toBeInTheDocument()
    expect(screen.getByText((_, el) => el?.tagName === 'LI' && el.textContent === 'Halo Speaker: 2 → 1')).toBeInTheDocument()
    expect(screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === 'You pay ₹1,124.00 instead of ₹2,124.00.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm changes' }))
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Changes to your order need your approval' })).not.toBeInTheDocument())
    const [url, init] = posts()[0]
    expect(url).toBe('/api/orders/o1/adjustments/adj1/confirm')
    expect(init.headers).toMatchObject({ 'X-Auth-Portal': 'business' })
  })

  it('is asked for the new amount by bank transfer after the yes', async () => {
    let total = 2124
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return (total = 1124), answer({ success: true, settlement: 'none' })
      if (url === '/api/orders/o1/bank-transfer') return answer({ order: { id: 'o1', number: 'ORD-1001', total, status: 'confirmed', paymentStatus: 'pending' }, proof: null, canSubmit: true })
      return answer({ order: order({ paymentMode: 'bank_transfer', paymentStatus: 'pending', totalAmount: total, pendingAdjustment: total === 2124 ? change : null }) })
    })
    render(<BusinessOrderDetailPage params={{ id: 'o1' } as any} />)
    const card = async () => (await screen.findByRole('link', { name: 'Send payment proof' })).parentElement!
    expect(await card()).toHaveTextContent('₹2,124.00')
    fireEvent.click(screen.getByRole('button', { name: 'Confirm changes' }))
    await waitFor(async () => expect(await card()).toHaveTextContent('₹1,124.00'))
  })

  it('declines it, and hears why when the store refuses', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      init?.method === 'POST' ? answer({ error: 'Order not found' }, false, 404) : answer({ order: order() })
    )
    render(<BusinessOrderDetailPage params={{ id: 'o1' } as any} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Decline' }))
    await waitFor(() => expect(m.showToast).toHaveBeenCalledWith('Order not found', 'error'))
    const [url, init] = posts()[0]
    expect(url).toBe('/api/orders/o1/adjustments/adj1/reject')
    expect(init.headers).toMatchObject({ 'X-Auth-Portal': 'business' })
    expect(screen.getByRole('button', { name: 'Decline' })).not.toBeDisabled()
  })
})
