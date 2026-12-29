import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

// The installed React has no `use`; the component reads its route params with it, so give it a pass-through.
vi.mock('react', async () => {
  const actual = await vi.importActual<any>('react')
  return { ...actual, use: (v: any) => v }
})

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
let auth: any = { user: { id: 'u1' }, isLoading: false }
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }))
const refreshCart = vi.fn()
vi.mock('@/contexts/CartContext', () => ({ useCart: () => ({ refreshCart }) }))
const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }))
let cfg: any
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => cfg }))
vi.mock('@/lib/tenancy/forms-host', () => ({ documentUrlForLocation: (kind: string, _loc: any, token: string) => `https://docs.test/${kind}/${token}` }))
vi.mock('@/components/visitor/AccountMobileHeader', () => ({ default: () => <div data-testid="mobile-header" /> }))
vi.mock('@/components/visitor/CustomSelect', () => ({ default: () => <div data-testid="select" /> }))
vi.mock('@/components/DelhiveryTracking', () => ({ default: ({ trackPath }: any) => <div data-testid="tracking">{trackPath ?? 'fwd'}</div> }))
vi.mock('@/components/shared/ProductWarningBadges', () => ({ default: () => null }))
vi.mock('@/components/shared/OrderAddressChange', () => ({ default: () => <div data-testid="address-change" /> }))
vi.mock('@/components/visitor/skeletons/account', () => ({ OrderDetailSkeleton: () => <div role="status">loading order</div> }))
vi.mock('@storefront/app/(storefront)/account/orders/[id]/ReviewModal', () => ({
  default: ({ onClose }: any) => (
    <div role="dialog" aria-label="review modal">
      <button onClick={onClose}>close review</button>
    </div>
  ),
}))
vi.mock('@/components/payments', () => ({
  PaymentSections: () => <div data-testid="payment-sections" />,
  UpiManualDialog: () => null,
  razorpayDisplayConfig: () => ({}),
  upiFlag: () => false,
  useUpiPayment: () => ({ start: vi.fn(), state: null }),
}))

import OrderDetailClient from '@storefront/app/(storefront)/account/orders/[id]/OrderDetailClient'

const fetchMock = vi.fn()
const orderBody = (over: Record<string, any> = {}) => ({
  id: 'o1', orderNumber: 'ORD-1001', invoiceNumber: 'INV-1', viewToken: 'tok', totalAmount: 2124, subtotal: 2000, taxAmount: 324, discountAmount: 200, shippingAmount: 0,
  status: 'confirmed', paymentStatus: 'paid', paymentMode: 'online', source: 'online', upiConfirmation: null,
  createdAt: '2026-03-05T10:00:00Z', updatedAt: '2026-03-05T10:00:00Z', deliveredAt: null, notes: null, trackingUrl: null, awbNumber: null, estimatedDeliveryDate: null,
  originalOrderId: null, originalOrderNumber: null, orderType: 'cart', hasDigital: false, isAllDigital: false,
  shippingAddress: { full_name: 'Asha Rao', address_line1: '12 MG Road', city: 'Pune', state: 'MH', postal_code: '411001', phone: '9876543210' },
  items: [{
    id: 'i1', productId: 'p1', productName: 'Halo Speaker', productSku: 'SKU1', variantName: 'Black', subVariantName: null, subVariantSku: null, quantity: 2, unitPrice: 1000, totalPrice: 2000,
    buyMode: 'unit', buyUnit: null, returnAllowed: true, returnWindowDays: 7, replacementAllowed: false, replacementWindowDays: 0,
    products: { slug: 'halo-speaker', product_images: [{ thumbnail_url: '/t.png', image_url: '/i.png', is_primary: true }] },
  }],
  ...over,
})
const routes = (order: any, extra: Record<string, any> = {}) =>
  fetchMock.mockImplementation(async (url: string, init?: any) => {
    if (extra[url]) return extra[url](init)
    if (url === '/api/orders/o1') return { ok: true, json: async () => ({ order }) }
    if (url.startsWith('/api/reviews')) return { ok: true, json: async () => ({ reviews: [] }) }
    if (url === '/api/orders/o1/return' && !init) return { ok: true, json: async () => ({ returnRequest: null, monthlyLimitReached: false }) }
    return { ok: true, json: async () => ({}) }
  })
const mount = () => render(<OrderDetailClient params={{ id: 'o1' } as any} />)

describe('OrderDetailClient', () => {
  beforeEach(() => {
    for (const m of [push, refreshCart, showToast, fetchMock]) m.mockReset()
    auth = { user: { id: 'u1' }, isLoading: false }
    cfg = { flags: { razorpayEnabled: true }, orderAutoCancelMinutes: 30, identity: { name: 'Halo' } }
    vi.stubGlobal('fetch', fetchMock)
  })

  it('redirects a signed-out visitor to login with a way back', async () => {
    auth = { user: null, isLoading: false }
    mount()
    await waitFor(() => expect(push).toHaveBeenCalledWith('/login?redirect=/account/orders/o1'))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('shows "Order Not Found" with the reason when the order cannot be loaded', async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) })
    mount()
    expect(await screen.findByRole('heading', { name: 'Order Not Found' })).toBeInTheDocument()
    expect(screen.getByText('Failed to fetch order details')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View All Orders' })).toHaveAttribute('href', '/account/orders')
  })

  it('draws the header, items and totals', async () => {
    routes(orderBody())
    mount()
    expect(await screen.findByRole('heading', { name: 'Order #ORD-1001' })).toBeInTheDocument()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/orders/o1')
    expect(screen.getByText('Confirmed')).toBeInTheDocument()
    expect(screen.getByText('Payment: paid')).toBeInTheDocument()
    expect(screen.getByText('Halo Speaker')).toBeInTheDocument()
    expect(screen.getByText(/₹1,000\.00.*x 2.*= ₹2,000\.00/)).toBeInTheDocument()
    expect(screen.getByText('Subtotal').nextSibling).toHaveTextContent('₹2,000.00')
    expect(screen.getByText('Incl. GST').nextSibling).toHaveTextContent('₹324.00')
    expect(screen.getByText('Discount').nextSibling).toHaveTextContent('−₹200.00')
    expect(screen.queryByText('Delivery', { selector: 'span' })).not.toBeInTheDocument()
    expect(screen.getByText('Total', { selector: 'span' }).nextSibling).toHaveTextContent('₹2,124.00')
    expect(screen.getByText('Price inclusive of all taxes')).toBeInTheDocument()
    expect(screen.getByText('Shipping Address')).toBeInTheDocument()
    expect(screen.getByText('12 MG Road')).toBeInTheDocument()
  })

  it('links the invoice for a paid order and the vault for digital goods', async () => {
    routes(orderBody({ hasDigital: true, vaultUrl: 'https://vault.test/v' }))
    mount()
    await screen.findByRole('heading', { name: 'Order #ORD-1001' })
    expect(screen.getByRole('link', { name: 'View Invoice' })).toHaveAttribute('href', 'https://docs.test/invoice/tok')
    expect(screen.getByRole('link', { name: 'Open my vault' })).toHaveAttribute('href', 'https://vault.test/v')
    expect(screen.queryByRole('button', { name: /Cancel/ })).not.toBeInTheDocument()
  })

  it('keeps the invoice link after a return refunded part of the order', async () => {
    routes(orderBody({ status: 'returned', paymentStatus: 'refunded', deliveredAt: '2026-12-20T09:30:00Z' }))
    mount()
    await screen.findByRole('heading', { name: 'Order #ORD-1001' })
    expect(screen.getByRole('link', { name: 'View Invoice' })).toHaveAttribute('href', 'https://docs.test/invoice/tok')
  })

  it('a replacement order points back to the original', async () => {
    routes(orderBody({ originalOrderId: 'o0', originalOrderNumber: 'ORD-0999' }))
    mount()
    const link = await screen.findByRole('link', { name: '#ORD-0999' })
    expect(link).toHaveAttribute('href', '/account/orders/o0')
  })

  it('cancelling a confirmed order asks first, sends the request, refetches and refreshes the cart', async () => {
    routes(orderBody(), { '/api/orders/o1/cancel': () => ({ ok: true, json: async () => ({}) }) })
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Request Cancellation' }))
    expect(screen.getByText('Request cancellation for this order?')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Keep Order' }))
    expect(screen.queryByText('Request cancellation for this order?')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Request Cancellation' }))
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Request Cancellation' }))
    await waitFor(() => expect(refreshCart).toHaveBeenCalled())
    const call = fetchMock.mock.calls.find(c => c[0] === '/api/orders/o1/cancel')!
    expect(call[1].method).toBe('POST')
    expect(JSON.parse(call[1].body)).toEqual({ restoreToCart: true })
    await waitFor(() => expect(screen.queryByText('Request cancellation for this order?')).not.toBeInTheDocument())
  })

  it('an unpaid pending order offers "Cancel Order" with immediate wording, and a failure is toasted', async () => {
    routes(orderBody({ status: 'pending', paymentStatus: 'unpaid', createdAt: new Date().toISOString() }), {
      '/api/orders/o1/cancel': () => ({ ok: false, json: async () => ({ error: 'Already shipped' }) }),
    })
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel Order' }))
    expect(screen.getByText('Cancel this order?')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Cancel Order' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Already shipped', 'error'))
  })

  it('a pending-cancellation order shows the review banner and no cancel button', async () => {
    routes(orderBody({ status: 'cancel_requested' }))
    mount()
    expect(await screen.findByText('Cancellation Requested')).toBeInTheDocument()
    expect(screen.getByText(/pending review by our team/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Request Cancellation' })).not.toBeInTheDocument()
  })

  it('a delivered order offers reviews, which open the review modal', async () => {
    routes(orderBody({ status: 'delivered', deliveredAt: new Date().toISOString() }))
    mount()
    expect(await screen.findByText('Rate Your Order')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Write Reviews' }))
    expect(screen.getByRole('dialog', { name: 'review modal' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'close review' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows existing reviews as done', async () => {
    routes(orderBody({ status: 'delivered', deliveredAt: new Date().toISOString() }), {})
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/orders/o1') return { ok: true, json: async () => ({ order: orderBody({ status: 'delivered', deliveredAt: new Date().toISOString() }) }) }
      if (url.startsWith('/api/reviews')) return { ok: true, json: async () => ({ reviews: [{ product_id: 'p1', rating: 5, title: 'Great' }] }) }
      return { ok: true, json: async () => ({ returnRequest: null }) }
    })
    mount()
    expect(await screen.findByText('You have reviewed all items in this order.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit Reviews' })).toBeInTheDocument()
  })

  it('a delivered order inside its return window offers a return, and the form can be opened and cancelled', async () => {
    routes(orderBody({ status: 'delivered', deliveredAt: new Date().toISOString() }))
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Request Return' }))
    expect(screen.getByText('Select items to return')).toBeInTheDocument()
    expect(screen.getByTestId('select')).toBeInTheDocument()
    // Grey until a photo is added, and it says so.
    expect(screen.getByRole('button', { name: 'Add a photo of the item to send' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText('Select items to return')).not.toBeInTheDocument()
  })

  it('a return can send back part of a line, and the refund follows the quantity', async () => {
    routes(orderBody({ status: 'delivered', deliveredAt: new Date().toISOString() }), {
      '/api/orders/o1/return': () => ({ ok: true, json: async () => ({ returnRequest: null, monthlyLimitReached: false, returnableLines: { i1: 1800 } }) }),
    })
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Request Return' }))
    fireEvent.click(screen.getByRole('checkbox'))
    const line = screen.getByRole('group', { name: 'Halo Speaker' })
    expect(line).toHaveTextContent('2')
    expect(screen.getByText('Refund: ₹1,800.00')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Increase quantity' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Decrease quantity' }))
    expect(line).toHaveTextContent('1')
    expect(screen.getByText('₹900.00')).toBeInTheDocument()
    expect(screen.getByText('Refund: ₹900.00')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Decrease quantity' })).toBeDisabled()
  })

  it('the return form and the items being returned name the return charge kept back from the refund', async () => {
    routes(orderBody({ status: 'delivered', deliveredAt: new Date().toISOString() }), {
      '/api/orders/o1/return': () => ({ ok: true, json: async () => ({ returnRequest: null, monthlyLimitReached: false, returnableLines: { i1: 2000 }, returnCharge: 100 }) }),
    })
    const { unmount } = mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Request Return' }))
    fireEvent.click(screen.getByRole('checkbox'))
    expect(screen.getByText('Refund: ₹2,000.00 less a return charge of ₹100.00: ₹1,900.00')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Decrease quantity' }))
    expect(screen.getByText('Refund: ₹1,000.00 less a return charge of ₹100.00: ₹900.00')).toBeInTheDocument()
    unmount()

    const request = { id: 'rr1', type: 'refund', status: 'pending', reason: 'defective', items: [{ id: 'ri1', product_name: 'Halo Speaker', quantity: 2, unit_price: 899, refund_amount: 1798 }] }
    routes(orderBody({ status: 'return_requested', deliveredAt: '2026-12-20T09:30:00Z' }), {
      '/api/orders/o1/return': () => ({
        ok: true,
        json: async () => ({ returnRequest: request, returnItems: request.items, monthlyLimitReached: false, refundBreakdown: { grossRefund: 1798, charge: 100, netRefund: 1698 } }),
      }),
    })
    mount()
    expect(await screen.findByText('· Refund: ₹1,798.00 less a return charge of ₹100.00: ₹1,698.00')).toBeInTheDocument()
  })

  it('an expired return window shows a closed badge instead of the button', async () => {
    const old = new Date(Date.now() - 40 * 86400000).toISOString()
    routes(orderBody({ status: 'delivered', deliveredAt: old, updatedAt: old }))
    mount()
    expect(await screen.findByText('Return window closed')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Request Return' })).not.toBeInTheDocument()
  })

  it('shows the monthly return limit when it has been reached', async () => {
    routes(orderBody({ status: 'delivered', deliveredAt: new Date().toISOString() }), {
      '/api/orders/o1/return': () => ({ ok: true, json: async () => ({ returnRequest: null, monthlyLimitReached: true }) }),
    })
    mount()
    expect(await screen.findByText('Monthly return limit reached')).toBeInTheDocument()
  })

  it('after a refused return the shopper reads why and may ask again in the return window', async () => {
    const request = { id: 'rr1', type: 'refund', status: 'rejected', reason: 'defective', admin_notes: 'Works as described.', items: [] }
    const answer = (over: Record<string, any> = {}) => ({ ok: true, json: async () => ({ returnRequest: request, returnItems: [], monthlyLimitReached: false, ...over }) })
    routes(orderBody({ status: 'return_rejected', deliveredAt: new Date().toISOString() }), { '/api/orders/o1/return': () => answer() })
    const { unmount } = mount()
    expect(await screen.findByText('Works as described.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Request Return' })).toBeInTheDocument()
    unmount()
    // The refused request doesn't count towards the month; another one does.
    routes(orderBody({ status: 'return_rejected', deliveredAt: new Date().toISOString() }), { '/api/orders/o1/return': () => answer({ monthlyLimitReached: true }) })
    mount()
    expect(await screen.findByText('Monthly return limit reached')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Request Return' })).not.toBeInTheDocument()
  })

  it('a delivered order stays delivered once a return is asked for, with no estimated day', async () => {
    routes(orderBody({ status: 'return_requested', deliveredAt: '2026-12-23T09:30:00Z', estimatedDeliveryDate: '2026-12-30' }))
    mount()
    expect(await screen.findByText('Delivered')).toBeInTheDocument()
    expect(screen.queryByText('Estimated Delivery')).not.toBeInTheDocument()
    expect(screen.queryByText(/30 December 2026/)).not.toBeInTheDocument()
  })

  it('a closed refund the store still owes says so, not that it was processed', async () => {
    const request = { id: 'rr1', type: 'refund', status: 'completed', reason: 'defective', items: [{ id: 'ri1', product_name: 'Halo Speaker', quantity: 1, unit_price: 1000, refund_amount: 1000 }] }
    const answer = (refundSent: boolean, charge: number) => ({
      '/api/orders/o1/return': () => ({
        ok: true,
        json: async () => ({ returnRequest: request, returnItems: request.items, monthlyLimitReached: false, refundSent, refundBreakdown: { grossRefund: 1000, charge, netRefund: 1000 - charge } }),
      }),
    })
    routes(orderBody({ status: 'returned', paymentStatus: 'cod_collected', deliveredAt: '2026-12-20T09:30:00Z' }), answer(false, 0))
    const { unmount } = mount()
    expect(await screen.findByText('Your return is complete. The store owes you ₹1,000.00 and will send it to you directly.')).toBeInTheDocument()
    expect(screen.queryByText(/has been processed/)).not.toBeInTheDocument()
    unmount()

    routes(orderBody({ status: 'returned', paymentStatus: 'paid', deliveredAt: '2026-12-20T09:30:00Z' }), answer(false, 100))
    const second = mount()
    expect(await screen.findByText('Your return is complete. The store owes you ₹900.00 (₹1,000.00 less a ₹100.00 return charge) and will send it to you directly.')).toBeInTheDocument()
    second.unmount()

    routes(orderBody({ status: 'returned', paymentStatus: 'refunded', deliveredAt: '2026-12-20T09:30:00Z' }), answer(true, 0))
    mount()
    expect(await screen.findByText('Your refund has been processed. It may take 5–7 business days to reflect in your account.')).toBeInTheDocument()
  })

  it('a closed refund on an order nothing was paid for says nothing is owed', async () => {
    const request = { id: 'rr1', type: 'refund', status: 'completed', reason: 'defective', items: [{ id: 'ri1', product_name: 'Halo Speaker', quantity: 1, unit_price: 1000, refund_amount: 1000 }] }
    routes(orderBody({ status: 'returned', paymentStatus: 'unpaid', deliveredAt: '2026-12-20T09:30:00Z' }), {
      '/api/orders/o1/return': () => ({
        ok: true,
        json: async () => ({ returnRequest: request, returnItems: request.items, monthlyLimitReached: false, refundSent: false, nothingPaid: true, refundBreakdown: { grossRefund: 1000, charge: 0, netRefund: 1000 } }),
      }),
    })
    mount()
    expect(await screen.findByText('Your return is complete. Nothing was paid for this order, so nothing is owed.')).toBeInTheDocument()
    expect(screen.queryByText(/owes you/)).not.toBeInTheDocument()
  })

  it('shows shipment tracking when there is an AWB', async () => {
    routes(orderBody({ status: 'shipped', awbNumber: 'AWB123' }))
    mount()
    expect(await screen.findByText('Shipment Tracking')).toBeInTheDocument()
    expect(screen.getByTestId('tracking')).toHaveTextContent('fwd')
  })

  it('an unpaid online order shows the pay-now countdown', async () => {
    routes(orderBody({ status: 'pending', paymentStatus: 'unpaid', createdAt: new Date().toISOString() }))
    mount()
    expect(await screen.findByText(/Payment is pending for this order/)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Pay ₹2,124/ }).length).toBeGreaterThan(0)
  })

  it('a COD order never shows the pay-now prompt', async () => {
    routes(orderBody({ status: 'pending', paymentStatus: 'unpaid', paymentMode: 'cod' }))
    mount()
    await screen.findByRole('heading', { name: 'Order #ORD-1001' })
    expect(screen.queryByText(/Payment is pending for this order/)).not.toBeInTheDocument()
  })

  it("a change to an order not paid yet says what the customer pays instead, never that nothing changes", async () => {
    const change = {
      id: 'adj1', status: 'pending_customer', settlement_type: 'none', net_diff: '-1000.00', old_total: '2124.00', new_total: '1124.00', unpaid: true,
      lines: [{ action: 'quantity', old: { name: 'Halo Speaker', quantity: 2, unit: null }, new: { productName: 'Halo Speaker', quantity: 1, unit: null, total: 1000 } }],
    }
    routes(orderBody({ paymentStatus: 'unpaid', paymentMode: 'credit', pendingAdjustment: change }))
    mount()
    expect(await screen.findByText('Changes to your order need your approval')).toBeInTheDocument()
    expect(screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === 'You pay ₹1,124.00 instead of ₹2,124.00.')).toBeInTheDocument()
    expect(screen.queryByText('No change to what you pay.')).not.toBeInTheDocument()
  })

  it('after the yes to a change the pay card asks for the new amount', async () => {
    const change = {
      id: 'adj1', status: 'pending_customer', settlement_type: 'none', net_diff: '-1000.00', old_total: '2124.00', new_total: '1124.00', unpaid: true,
      lines: [{ action: 'quantity', old: { name: 'Halo Speaker', quantity: 2, unit: null }, new: { productName: 'Halo Speaker', quantity: 1, unit: null, total: 1000 } }],
    }
    const owed = { paymentStatus: 'pending', paymentMode: 'manual_method' }
    let total = 2124
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (init?.method === 'POST') return (total = 1124), { ok: true, status: 200, json: async () => ({ success: true, settlement: 'none' }) }
      if (url === '/api/orders/o1') return { ok: true, json: async () => ({ order: orderBody({ ...owed, totalAmount: total, pendingAdjustment: total === 2124 ? change : null }) }) }
      if (url === '/api/orders/o1/manual-payment')
        return { ok: true, json: async () => ({ order: { id: 'o1', number: 'ORD-1001', total, status: 'confirmed', paymentStatus: 'pending' }, method: { id: 'paypal', type: 'paypal', name: 'PayPal' }, proof: null, canSubmit: true, limits: { files: 5, bytes: 1 } }) }
      return { ok: true, json: async () => (url.startsWith('/api/reviews') ? { reviews: [] } : { returnRequest: null }) }
    })
    mount()
    const card = async () => (await screen.findByRole('link', { name: 'Send payment details' })).parentElement!
    expect(await card()).toHaveTextContent('₹2,124.00')
    fireEvent.click(screen.getByRole('button', { name: 'Confirm changes' }))
    await waitFor(async () => expect(await card()).toHaveTextContent('₹1,124.00'))
    expect(await card()).not.toHaveTextContent('₹2,124.00')
  })

  it('keeps one status on the phone line, "+n" opens the rest, and a closed note stays closed', async () => {
    localStorage.clear()
    routes(orderBody())
    const { unmount } = mount()
    const line = (await screen.findByText('Confirmed')).closest('[data-status-line]') as HTMLElement
    expect(screen.getByText('Payment: paid').closest('span')?.parentElement?.className).toContain('max-md:hidden')
    const more = within(line).getByRole('button', { name: 'Details: 1 more' })
    fireEvent.click(more)
    expect(more).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getAllByText('Payment: paid')).toHaveLength(2)
    expect(screen.getAllByText(/^Placed on/)).toHaveLength(2)
    const note = screen.getByText(/Payment received/).closest('[role="note"]') as HTMLElement
    fireEvent.click(within(note).getByRole('button', { name: 'Close note' }))
    expect(screen.queryByText(/Payment received/)).not.toBeInTheDocument()
    unmount()
    mount()
    await screen.findByRole('heading', { name: 'Order #ORD-1001' })
    expect(screen.queryByText(/Payment received/)).not.toBeInTheDocument()
  })
})
