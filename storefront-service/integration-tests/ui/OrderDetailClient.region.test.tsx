import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'
import { readerLocale } from '../../../infra/shared/store-core/tests/helpers/next-intl'

// The installed React has no `use`; the component reads its route params with it, so give it a pass-through.
vi.mock('react', async () => {
  const actual = await vi.importActual<any>('react')
  return { ...actual, use: (v: any) => v }
})
// The shipping address reads in its own country's order: India keeps "City, State PIN", Germany reads "10115 Berlin".
const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ flags: {}, orderAutoCancelMinutes: 30, identity: { name: 'Halo' }, region: store.region }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' }, isLoading: false }) }))
vi.mock('@/contexts/CartContext', () => ({ useCart: () => ({ refreshCart: vi.fn() }) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('@/lib/tenancy/forms-host', () => ({ documentUrlForLocation: () => 'https://docs.test/doc' }))
vi.mock('@/components/visitor/AccountMobileHeader', () => ({ default: () => null }))
vi.mock('@/components/visitor/CustomSelect', () => ({
  default: ({ id, value, options, placeholder, onChange }: any) => (
    <select id={id} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">{placeholder}</option>
      {options.map((o: any) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))
vi.mock('@/components/DelhiveryTracking', () => ({ default: () => null }))
vi.mock('@/components/shared/ProductWarningBadges', () => ({ default: () => null }))
vi.mock('@/components/shared/OrderAddressChange', () => ({ default: () => null }))
vi.mock('@/components/visitor/skeletons/account', () => ({ OrderDetailSkeleton: () => null }))
vi.mock('@storefront/app/(storefront)/account/orders/[id]/ReviewModal', () => ({ default: () => null }))
vi.mock('@/components/payments/ManualPayCard', () => ({ default: () => <p>pay card</p> }))
vi.mock('@/components/payments', () => ({
  PaymentSections: () => null,
  UpiManualDialog: () => null,
  razorpayDisplayConfig: () => ({}),
  upiFlag: () => false,
  useUpiPayment: () => ({ start: vi.fn(), state: null }),
}))

import OrderDetailClient from '@storefront/app/(storefront)/account/orders/[id]/OrderDetailClient'

const order = (shippingAddress: Record<string, any>) => ({
  id: 'o1', orderNumber: 'ORD-1001', invoiceNumber: 'INV-1', viewToken: 'tok', totalAmount: 2000, subtotal: 2000, taxAmount: 0, discountAmount: 0, shippingAmount: 0,
  status: 'confirmed', paymentStatus: 'paid', paymentMode: 'online', source: 'online', upiConfirmation: null,
  createdAt: '2026-03-05T10:00:00Z', updatedAt: '2026-03-05T10:00:00Z', deliveredAt: null, notes: null, trackingUrl: null, awbNumber: null, estimatedDeliveryDate: null,
  originalOrderId: null, originalOrderNumber: null, orderType: 'cart', hasDigital: false, isAllDigital: false,
  shippingAddress: { full_name: 'Asha Rao', phone: '', ...shippingAddress },
  items: [{
    id: 'i1', productId: 'p1', productName: 'Halo Speaker', productSku: null, variantName: null, subVariantName: null, subVariantSku: null, quantity: 2, unitPrice: 1000, totalPrice: 2000,
    buyMode: 'unit', buyUnit: null, returnAllowed: true, returnWindowDays: 7, replacementAllowed: false, replacementWindowDays: 0,
    products: { slug: 'halo-speaker', product_images: [{ thumbnail_url: '/t.png', image_url: '/i.png', is_primary: true }] },
  }],
})
const load = (o: any, ret: Record<string, unknown> = {}) => {
  const fetchMock = vi.fn(async (url: string, init?: any) => {
    if (url === '/api/orders/o1') return { ok: true, json: async () => ({ order: o }) }
    if (url.startsWith('/api/reviews')) return { ok: true, json: async () => ({ reviews: [] }) }
    if (url === '/api/orders/o1/return' && !init?.method) return { ok: true, json: async () => ({ returnRequest: null, monthlyLimitReached: false, ...ret }) }
    return { ok: true, json: async () => ({}) }
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}
const mount = () => render(<OrderDetailClient params={{ id: 'o1' } as any} />)

afterEach(() => readerLocale())

describe('OrderDetailClient shipping address by country', () => {
  beforeEach(() => {
    store.region = INDIA_REGION
  })

  it('an Indian store keeps the "City, State PIN" line and adds no country line', async () => {
    load(order({ address_line1: '12 MG Road', city: 'Pune', state: 'MH', postal_code: '411001', country: 'India', country_code: 'IN' }))
    mount()
    expect((await screen.findAllByText('Pune, MH 411001')).length).toBeGreaterThan(0)
    expect(screen.queryByText('India')).not.toBeInTheDocument()
  })

  it('a German store reads the address postcode first and names its country', async () => {
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    load(order({ address_line1: 'Invalidenstr. 1', city: 'Berlin', state: '', postal_code: '10115', country: 'Germany', country_code: 'DE' }))
    mount()
    expect((await screen.findAllByText('10115 Berlin')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Germany').length).toBeGreaterThan(0)
    expect(screen.queryByText(/Berlin,/)).not.toBeInTheDocument()
  })

  it("names the country in the reader's language", async () => {
    readerLocale('de')
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    load(order({ address_line1: 'Invalidenstr. 1', city: 'Berlin', state: '', postal_code: '10115', country: 'Germany', country_code: 'DE' }))
    mount()
    expect((await screen.findAllByText('Deutschland')).length).toBeGreaterThan(0)
    expect(screen.queryByText('Germany')).not.toBeInTheDocument()
  })

  it('names the tax a German order was charged, and adds it above the total where it came on top', async () => {
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    const taxed = { ...order({ address_line1: 'Invalidenstr. 1', city: 'Berlin', postal_code: '10115', country_code: 'DE' }), taxAmount: 319.33, taxLines: [{ name: 'VAT', rate: 19, taxable: 1680.67, amount: 319.33 }], pricesIncludeTax: true }
    load(taxed)
    const { unmount } = mount()
    expect((await screen.findByText('Including VAT 19%')).nextElementSibling).toHaveTextContent('€319.33')
    expect(screen.queryByText(/Incl\. (GST|tax)/)).not.toBeInTheDocument()
    expect(screen.queryByText('Price inclusive of all taxes')).not.toBeInTheDocument()
    unmount()
    load({ ...taxed, pricesIncludeTax: false })
    mount()
    expect((await screen.findByText('VAT 19%')).nextElementSibling).toHaveTextContent('€319.33')
  })

  it("prints an item's price in the return form with its paise or cents", async () => {
    const sent = { ...order({ address_line1: 'Invalidenstr. 1', city: 'Berlin', postal_code: '10115', country_code: 'DE' }), status: 'delivered', deliveredAt: new Date().toISOString() }
    sent.items[0].unitPrice = 1000.5
    load(sent)
    const { unmount } = mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Request Return' }))
    expect(screen.getByText(/Qty: 2 .* ₹1,000\.50/)).toBeInTheDocument()
    unmount()
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    load(sent)
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Request Return' }))
    expect(screen.getByText(/Qty: 2 .* €1,000\.50/)).toBeInTheDocument()
  })

  it('asks for a hand-made payment until the shopper wants to cancel', async () => {
    const unpaid = { ...order({ address_line1: 'Invalidenstr. 1', city: 'Berlin', postal_code: '10115', country_code: 'DE' }), paymentStatus: 'pending', paymentMode: 'manual_method' }
    load(unpaid)
    const { unmount } = mount()
    expect(await screen.findByText('pay card')).toBeInTheDocument()
    unmount()
    load({ ...unpaid, status: 'cancel_requested' })
    mount()
    expect((await screen.findAllByText(/ORD-1001/)).length).toBeGreaterThan(0)
    expect(screen.queryByText('pay card')).not.toBeInTheDocument()
  })

  const GERMANY_ADDRESS = { address_line1: 'Invalidenstr. 1', city: 'Berlin', postal_code: '10115', country_code: 'DE' }
  const reason = () => screen.getByRole('combobox') as HTMLSelectElement
  const reasons = () => Array.from(reason().options).map(o => o.textContent)

  it('in the 14 days money back is a withdrawal: no reason or photo needed, everything paid for every line, a link to the withdrawal page', async () => {
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    const sent = { ...order(GERMANY_ADDRESS), status: 'delivered', deliveredAt: new Date().toISOString(), totalAmount: 905.4, shippingAmount: 4.9 }
    sent.items[0].unitPrice = 450.25
    const fetchMock = load(sent, { returnableLines: { i1: 900.5 }, returnCharge: 0, wholeRefund: null, withdrawalUntil: '2099-01-01T00:00:00.000Z', withdrawalRefund: 905.4 })
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Request Return' }))
    expect(reason().value).toBe('withdrawal')
    expect(reasons()[1]).toBe('Withdrawal, no reason given')
    expect(screen.getByRole('link', { name: 'withdrawal form' })).toHaveAttribute('href', expect.stringMatching(/\/withdrawal$/))
    // Photos and the description are both optional.
    expect(screen.getAllByText('(optional)')).toHaveLength(2)
    fireEvent.click(screen.getByRole('checkbox'))
    expect(screen.getByText('Refund: €905.40')).toBeInTheDocument()
    expect(screen.getByText(/delivery included/)).toBeInTheDocument()
    // Another reason is a claim: a photo again, and the button says so.
    fireEvent.change(reason(), { target: { value: 'defective' } })
    expect(screen.getByText('Refund: €900.50')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add a photo of the item to send' })).toBeDisabled()
    fireEvent.change(reason(), { target: { value: 'withdrawal' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }))
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/orders/o1/return', expect.objectContaining({ method: 'POST' })))
    const post = fetchMock.mock.calls.find(([url, init]) => url === '/api/orders/o1/return' && init?.method === 'POST')!
    expect(JSON.parse(post[1].body)).toMatchObject({ type: 'refund', reason: 'withdrawal', image_urls: [], items: [{ order_item_id: 'i1', quantity: 2 }] })
  })

  it('an exchange is no withdrawal, and an Indian store offers none: a photo is needed and the grey button says so', async () => {
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    const sent = { ...order(GERMANY_ADDRESS), status: 'delivered', deliveredAt: new Date().toISOString() }
    sent.items[0].replacementAllowed = true
    sent.items[0].replacementWindowDays = 7
    load(sent, { returnableLines: { i1: 2000 }, returnCharge: 0, withdrawalUntil: '2099-01-01T00:00:00.000Z', withdrawalRefund: 2000 })
    const { unmount } = mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Request Return / Replacement' }))
    expect(reason().value).toBe('withdrawal')
    fireEvent.click(screen.getByRole('radio', { name: 'replacement' }))
    expect(reason().value).toBe('')
    expect(reasons()).not.toContain('Withdrawal, no reason given')
    expect(screen.queryByRole('link', { name: 'withdrawal form' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add a photo of the item to send' })).toBeDisabled()
    fireEvent.click(screen.getByRole('radio', { name: 'refund' }))
    expect(reason().value).toBe('withdrawal')
    unmount()

    store.region = INDIA_REGION
    load({ ...sent, items: [{ ...sent.items[0], replacementAllowed: false }] }, { returnableLines: { i1: 2000 }, returnCharge: 0, withdrawalUntil: null, withdrawalRefund: null })
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Request Return' }))
    expect(reason().value).toBe('')
    expect(reasons()).not.toContain('Withdrawal, no reason given')
    expect(screen.queryByRole('link', { name: 'withdrawal form' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add a photo of the item to send' })).toBeDisabled()
  })

  it('after a withdrawal the form gives back everything paid once every line goes back, and the return names what really went back', async () => {
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    const sent = { ...order({ address_line1: 'Invalidenstr. 1', city: 'Berlin', postal_code: '10115', country_code: 'DE' }), status: 'delivered', deliveredAt: new Date().toISOString(), totalAmount: 905.4, shippingAmount: 4.9 }
    sent.items[0].unitPrice = 450.25
    load(sent, { returnableLines: { i1: 900.5 }, returnCharge: 0, wholeRefund: 905.4 })
    const { unmount } = mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Request Return' }))
    fireEvent.click(screen.getByRole('checkbox'))
    expect(screen.getByText('Refund: €905.40')).toBeInTheDocument()
    expect(screen.getByText('You are withdrawing from the whole order, so everything you paid comes back, delivery included.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Decrease quantity' }))
    expect(screen.getByText('Refund: €450.25')).toBeInTheDocument()
    expect(screen.queryByText(/delivery included/)).not.toBeInTheDocument()
    unmount()

    const request = { id: 'rr1', type: 'refund', status: 'completed', reason: 'other', items: [{ id: 'ri1', product_name: 'Halo Speaker', quantity: 1, unit_price: 450.25, refund_amount: 450.25 }] }
    load({ ...sent, status: 'returned' }, { returnRequest: request, returnItems: request.items, refundSent: true, refundBreakdown: { grossRefund: 450.25, charge: 0, netRefund: 450.25 }, refundTotal: 454.9 })
    mount()
    expect(await screen.findByText('· €454.90 refund')).toBeInTheDocument()
    cleanup()

    // A whole amount is written as everywhere else on the page.
    const whole = { ...request, items: [{ ...request.items[0], unit_price: 899, refund_amount: 899 }] }
    load({ ...sent, status: 'returned' }, { returnRequest: whole, returnItems: whole.items, refundSent: true, refundBreakdown: { grossRefund: 899, charge: 0, netRefund: 899 } })
    mount()
    expect(await screen.findByText('€899.00', { selector: 'p' })).toBeInTheDocument()
  })
})
