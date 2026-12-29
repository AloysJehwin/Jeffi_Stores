import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
const addToCart = vi.fn()
let cartItems: any[] = []
vi.mock('@/contexts/CartContext', () => ({ useCart: () => ({ addToCart, cartItems }) }))
const flyToCart = vi.fn()
vi.mock('@/contexts/FlyToCartContext', () => ({ useFlyToCart: () => ({ flyToCart }) }))
const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }))
let user: any = null
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user }) }))
let gstEnabled = true
let region: any
let deliveryExtra: boolean | undefined
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ flags: { gstEnabled }, region, deliveryExtra }) }))
const trackAddToCart = vi.fn()
const trackViewItem = vi.fn()
vi.mock('@/lib/client/analytics', () => ({ trackAddToCart: (...a: any[]) => trackAddToCart(...a), trackViewItem: (...a: any[]) => trackViewItem(...a) }))
vi.mock('@/lib/shipping/edd-cache', () => ({ resolveEdd: vi.fn().mockResolvedValue(null) }))
vi.mock('@/components/shared/QuantityInput', () => ({
  default: ({ quantity, onChange }: any) => (
    <div>
      <output data-testid="qty">{quantity}</output>
      <button onClick={() => onChange(quantity + 1, String(quantity + 1))}>qty+</button>
    </div>
  ),
}))
vi.mock('@/components/shared/InCartQtyHint', async (orig: () => Promise<any>) => ({ ...(await orig()), default: ({ cap }: any) => (cap.inCart ? <p>{`${cap.inCart} already in cart`}</p> : null) }))
vi.mock('@/components/visitor/pdp/StickyAddToCartBar', () => ({ default: ({ name, adding, unitLabel }: any) => <div data-testid="sticky" data-unit={unitLabel ?? ''}>{`${name}:${adding}`}</div> }))
vi.mock('@/components/subscriptions/SubscribeOption', () => ({ default: ({ isSubscription, onModeChange }: any) => <div data-testid="subscribe">{String(isSubscription)}<button onClick={() => onModeChange('subscribe')}>each month</button></div> }))

import ProductActions, { useProductPurchase, PurchaseButtons, PurchaseNotices, PurchaseOptions, PurchasePrice } from '@/components/visitor/ProductActions'
import { resolveEdd } from '@/lib/shipping/edd-cache'

const fetchMock = vi.fn()
const variant = (id: string, over: Record<string, any> = {}) => ({
  id, variant_name: `Var ${id}`, sku: `SKU-${id}`, price: 1180, mrp: 1500, mrp_ex_gst: 1271, price_ex_gst: 1000, stock_status: 'In Stock', variant_type: 'Size', sub_variants: [], ...over,
})
const base = (over: Record<string, any> = {}) => ({
  productId: 'p1', productName: 'Halo Speaker', sku: 'BASE', stockStatus: 'In Stock', basePrice: 1180, basePriceExGst: 1000, salePrice: null, mrp: 1500, gstPercentage: 18,
  variants: [], variantType: 'Variant', ...over,
})
function Harness(props: any) {
  const s = useProductPurchase(props)
  return <ProductActions s={s} />
}
const mount = (over: Record<string, any> = {}) => render(<Harness {...base(over)} />)

afterEach(() => {
  vi.useRealTimers()
})

describe('ProductActions', () => {
  beforeEach(() => {
    for (const m of [push, addToCart, flyToCart, showToast, trackAddToCart, trackViewItem, fetchMock]) m.mockReset()
    cartItems = []
    user = null
    gstEnabled = true
    region = undefined
    deliveryExtra = undefined
    addToCart.mockResolvedValue(undefined)
    vi.stubGlobal('fetch', fetchMock)
    window.history.replaceState(null, '', '/products/halo')
  })

  it('a simple product shows its price and quantity and adds to the cart, flying the item and tracking it', async () => {
    mount()
    expect(screen.getAllByText('Rs. 1,180.00').length).toBeGreaterThan(0)
    expect(screen.queryByText(/Select/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'qty+' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add to Cart' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Item added to cart!', 'success'))
    expect(addToCart).toHaveBeenCalledWith('p1', 2, undefined, 'unit', 'unit', undefined, [])
    expect(flyToCart).toHaveBeenCalled()
    expect(trackAddToCart).toHaveBeenCalledWith(expect.objectContaining({ name: 'Halo Speaker', quantity: 2, price: 1180 }), undefined)
  })

  it('a product without a selling unit totals its items, with no empty place for a unit', () => {
    mount()
    expect(screen.getByText('Total for 1 item')).toBeInTheDocument()
    expect(screen.queryByText(/Total \(1\s*\):/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'qty+' }))
    expect(screen.getByText('Total for 2 items')).toBeInTheDocument()
  })

  it('with GST off the ex-GST price is shown', () => {
    gstEnabled = false
    mount()
    expect(screen.getAllByText('Rs. 1,000.00').length).toBeGreaterThan(0)
  })

  it('a store in Europe says under the price that delivery is extra, a compact price included; not for what nobody delivers', () => {
    region = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'simple', pricesIncludeTax: true, isIndia: false }
    const Price = ({ delivered }: { delivered?: boolean }) => <PurchasePrice s={useProductPurchase({ ...base(), delivered } as any)} compact />
    const text = (ui: React.ReactElement) => {
      const { container, unmount } = render(ui)
      const found = container.textContent
      unmount()
      return found
    }
    expect(text(<Harness {...base()} />)).toContain('Tax included')
    expect(text(<Price />)).not.toContain('Tax')
    deliveryExtra = true
    expect(text(<Harness {...base()} />)).toContain('Tax included, plus delivery')
    expect(text(<Price />)).toContain('Tax included, plus delivery')
    render(<Price />)
    expect(screen.getByRole('link', { name: 'delivery' })).toHaveAttribute('href', '/legal/shipping-policy')
    expect(text(<Harness {...base({ delivered: false })} />)).not.toContain('plus delivery')
    expect(text(<Price delivered={false} />)).not.toContain('plus delivery')
  })

  it('a cart failure is toasted and the button comes back', async () => {
    addToCart.mockRejectedValue(new Error('Only 1 left'))
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Add to Cart' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Only 1 left', 'error'))
    expect(screen.getByRole('button', { name: 'Add to Cart' })).toBeEnabled()
  })

  it('variants: lists them, preselects the first, and re-prices on a different choice', () => {
    mount({ variants: [variant('a'), variant('b', { price: 2360 })] })
    expect(screen.getByText('Select Size')).toBeInTheDocument()
    expect(screen.getAllByText('Rs. 1,180.00').length).toBeGreaterThan(0)
    // Its own direction, so "250 g" stays "250 g" on an Arabic page.
    expect(screen.getByRole('button', { name: 'Var b' }).querySelector('bdi')).toHaveTextContent('Var b')
    fireEvent.click(screen.getByRole('button', { name: 'Var b' }))
    expect(screen.getAllByText('Rs. 2,360.00').length).toBeGreaterThan(0)
  })

  it("shows the stored price the cart charges, not MRP less the product's discount", () => {
    const own = variant('a', { price: 1320, price_ex_gst: 1118.64, sub_variants: [] })
    const sub = { id: 's1', sub_variant_name: 'Red', sku: 'SUB', price: 1410, mrp: 1500, price_ex_gst: 1194.92, stock_status: 'In Stock', is_active: true }
    const { unmount } = mount({ discountPct: 20, variants: [own, variant('b', { sub_variant_type: 'Colour', sub_variants: [sub] })] })
    expect(screen.getAllByText('Rs. 1,320.00').length).toBeGreaterThan(0)
    expect(screen.queryByText('Rs. 1,200.00')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Var b' }))
    expect(screen.getAllByText('Rs. 1,410.00').length).toBeGreaterThan(0)
    unmount()
    gstEnabled = false
    mount({ discountPct: 20, variants: [own] })
    expect(screen.getAllByText('Rs. 1,118.64').length).toBeGreaterThan(0)
  })

  it('selecting a variant puts its SKU in the URL and view-tracks it once', async () => {
    mount({ variants: [variant('a'), variant('b')] })
    expect(window.location.search).toContain('sku=SKU-a')
    fireEvent.click(screen.getByRole('button', { name: 'Var b' }))
    expect(window.location.search).toContain('sku=SKU-b')
    await waitFor(() => expect(trackViewItem).toHaveBeenCalledWith(expect.objectContaining({ sku: 'SKU-a' }), undefined))
  })

  it('opens on the variant named in the sku param', () => {
    mount({ variants: [variant('a'), variant('b', { price: 3000 })], initialSkuParam: 'SKU-b' })
    expect(screen.getAllByText('Rs. 3,000.00').length).toBeGreaterThan(0)
  })

  it('preselects the first option that can be bought, with that option\'s sub-option', () => {
    const subs = [{ id: 's1', sub_variant_name: 'White', sku: 'S-W', price: 1300, mrp: null, price_ex_gst: null, stock_status: 'In Stock', is_active: true }]
    mount({ variants: [variant('a', { price: 900, stock_status: 'Out of Stock' }), variant('b', { price: 2360, sub_variant_type: 'Colour', sub_variants: subs })] })
    expect(screen.getByRole('button', { name: 'Add to Cart' })).toBeEnabled()
    expect(screen.getByText('Select Colour')).toBeInTheDocument()
    expect(screen.getAllByText('Rs. 1,300.00').length).toBeGreaterThan(0)
  })

  it('an out-of-stock selection disables both buy buttons', () => {
    mount({ variants: [variant('a', { stock_status: 'Out of Stock' })] })
    expect(screen.getByRole('button', { name: 'Add to Cart' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Buy Now' })).toBeDisabled()
  })

  it('sub-variants appear for the chosen variant, defaulting to the first available', () => {
    const subs = [
      { id: 's1', sub_variant_name: 'Black', sku: 'S-B', price: 1180, mrp: null, price_ex_gst: null, stock_status: 'Out of Stock', is_active: true },
      { id: 's2', sub_variant_name: 'White', sku: 'S-W', price: 1300, mrp: null, price_ex_gst: null, stock_status: 'In Stock', is_active: true },
    ]
    mount({ variants: [variant('a', { sub_variant_type: 'Colour', sub_variants: subs }), variant('b')] })
    expect(screen.getByText('Select Colour')).toBeInTheDocument()
    expect(screen.getAllByText('Rs. 1,300.00').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: /Black/ }))
    expect(screen.getAllByText('Rs. 1,180.00').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Var b' }))
    expect(screen.queryByText('Select Colour')).not.toBeInTheDocument()
  })

  it('Buy Now creates a checkout intent and goes to review', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ intent: 'abc 1' }) })
    mount({ variants: [variant('a')] })
    fireEvent.click(screen.getByRole('button', { name: 'Buy Now' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/checkout/review?intent=abc%201'))
    const call = fetchMock.mock.calls[0]
    expect(call[0]).toBe('/api/checkout/intents')
    expect(JSON.parse(call[1].body)).toEqual({ productId: 'p1', variantId: 'a', subVariantId: null, qty: 1, buyMode: 'unit', buyUnit: 'unit' })
  })

  it('Buy Now failures are toasted: server message, then network', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Not available' }) })
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Buy Now' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Not available', 'error'))
    fetchMock.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(screen.getByRole('button', { name: 'Buy Now' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Could not reach the server. Please try again.', 'error'))
    expect(push).not.toHaveBeenCalled()
  })

  it('a full cart line blocks adding and says so', () => {
    cartItems = [{ product_id: 'p1', variant_id: null, sub_variant_id: null, buy_mode: 'unit', quantity: 2 }]
    mount({ productUnits: [{ id: 'u', variant_id: null, sub_variant_id: null, unit: 'unit', factor: 1, is_base: true, is_purchase_default: true, display_label: null, dimension: 'count', max_qty: 2 }] })
    expect(screen.getByRole('button', { name: 'Max quantity already in cart' })).toBeDisabled()
    expect(screen.getByText('2 already in cart')).toBeInTheDocument()
  })

  const unit = (over: Record<string, any> = {}) => ({
    id: 'u', variant_id: null, sub_variant_id: null, unit: 'box', factor: 10, is_base: true, is_purchase_default: true, display_label: 'Box', dimension: 'count', ...over,
  })

  it('a box says what it costs, what it holds and what one piece costs, also in the bar at the foot', () => {
    const { container } = mount({ productUnits: [unit()] })
    expect(container).toHaveTextContent('Rs. 1,180.00/ pc')
    expect(container).toHaveTextContent('Rs. 11,800.00 / Box(1 Box = 10 pc × Rs. 1,180.00)')
    expect(container).toHaveTextContent('Total (1 Box):Rs. 11,800.00')
    expect(screen.getByTestId('sticky')).toHaveAttribute('data-unit', 'pc')
  })

  it('a product sold by the piece has no unit after its price', () => {
    const { container } = mount({ productUnits: [unit({ unit: 'pc', display_label: null, factor: 1 })] })
    expect(container).not.toHaveTextContent('/ pc')
    expect(container).not.toHaveTextContent('=')
    expect(screen.getByTestId('sticky')).toHaveAttribute('data-unit', '')
  })

  it('an option with units of its own shows them once it is picked', () => {
    const { container } = mount({
      variants: [variant('a'), variant('b', { price: 100, mrp: null })],
      productUnits: [unit(), unit({ id: 'v', variant_id: 'b', unit: 'pair', display_label: null, factor: 2 })],
    })
    expect(container).toHaveTextContent('1 Box = 10 pc')
    fireEvent.click(screen.getByRole('button', { name: 'Var b' }))
    expect(container).toHaveTextContent('Rs. 200.00 / pair(1 pair = 2 pc × Rs. 100.00)')
    expect(container).not.toHaveTextContent('Box')
    expect(screen.getByText('Quantity (pair)')).toBeInTheDocument()
  })

  it('a sheet sold whole is priced per m², in the numbers of the store', () => {
    region = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', isIndia: false }
    const { container } = mount({ mrp: null, basePrice: 50, productUnits: [unit({ unit: 'sheet', display_label: null, factor: '2.880000', dimension: 'area' })] })
    expect(container).toHaveTextContent('€50.00/ m²')
    expect(container).toHaveTextContent('€144.00 / sheet(1 sheet = 2.88 m² × €50.00)')
  })

  it('the short price of a design names the box too, and stays one line without one', () => {
    const Short = (props: any) => <PurchasePrice s={useProductPurchase(props)} compact />
    const box = render(<Short {...base({ productUnits: [unit()] })} />)
    expect(box.container).toHaveTextContent('Rs. 11,800.00 / Box(1 Box = 10 pc × Rs. 1,180.00)')
    expect(box.container).not.toHaveTextContent('Total')
    box.unmount()
    const single = render(<Short {...base({ mrp: null })} />)
    expect(single.container).toHaveTextContent(/^Rs\. 1,180\.00$/)
  })

  it('shows "View cart" once the product is in the cart', () => {
    cartItems = [{ product_id: 'p1', variant_id: null, sub_variant_id: null, buy_mode: 'unit', quantity: 1 }]
    mount()
    expect(screen.getByRole('link', { name: 'View cart' })).toHaveAttribute('href', '/cart')
  })

  it('digital: Buy Now only; an owner gets an "Open in vault" link instead', () => {
    const a = mount({ digital: true })
    expect(screen.getByRole('button', { name: 'Buy Now' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add to Cart' })).not.toBeInTheDocument()
    a.unmount()
    mount({ digital: true, alreadyOwned: true, vaultUrl: 'https://vault.test/x' })
    expect(screen.getByRole('link', { name: 'Open in vault' })).toHaveAttribute('href', 'https://vault.test/x')
    expect(screen.queryByRole('button', { name: 'Buy Now' })).not.toBeInTheDocument()
  })

  it("a product opens on its launch day in the store's own zone", () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T20:00:00Z') }) // 25 December in India
    const india = mount({ launchDate: '2026-12-25' })
    expect(screen.queryByText(/Coming Soon/)).not.toBeInTheDocument()
    india.unmount()
    region = { currency: 'USD', timeZone: 'America/New_York', isIndia: false }
    mount({ launchDate: '2026-12-25' })
    expect(screen.getByText(/Coming Soon/)).toHaveTextContent(/25/)
  })

  it('a pre-launch product shows "Coming Soon" and cannot be bought; a discontinued one says so', () => {
    const future = new Date(Date.now() + 10 * 86400000).toISOString()
    const a = mount({ launchDate: future })
    expect(screen.getByText(/Coming Soon/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add to Cart' })).toBeDisabled()
    a.unmount()
    mount({ discontinueDate: new Date(Date.now() - 86400000).toISOString() })
    expect(screen.getByText('This product has been discontinued')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Buy Now' })).toBeDisabled()
  })

  it('an inactive product cannot be bought', () => {
    mount({ is_active: false })
    expect(screen.getByRole('button', { name: 'Add to Cart' })).toBeDisabled()
  })

  it('mixed pricing modes offer a "Buy by" switch that selects that mode\'s first variant', () => {
    mount({ variants: [variant('a'), variant('b', { pricing_type: 'weight', price: 500, unit: 'kg', numeric_value: 1 })] })
    expect(screen.getByText('Buy by')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'weight' }))
    expect(screen.getByText('Select Weight')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Var b' })).toBeInTheDocument()
  })

  it('long variant lists are collapsed behind a "show more"', () => {
    const many = Array.from({ length: 15 }, (_, i) => variant(`v${i}`))
    mount({ variants: many })
    expect(screen.queryByRole('button', { name: 'Var v14' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show all 15 options' }))
    expect(screen.getByRole('button', { name: 'Var v14' })).toBeInTheDocument()
  })

  it('as a dropdown the options are a list of our own, one sold out named so, a long one with a search', () => {
    const Options = (props: any) => <PurchaseOptions s={useProductPurchase(props)} style="dropdown" />
    const field = () => screen.getByRole('combobox', { name: 'Select Size' })
    const few = render(<Options {...base({ variants: [variant('a'), variant('b', { stock_status: 'Out of Stock' })] })} />)
    expect(field()).toHaveTextContent('Var a')
    fireEvent.click(field())
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('option', { name: 'Var b (Out of Stock)' }))
    expect(field()).toHaveTextContent('Var b (Out of Stock)')
    few.unmount()
    render(<Options {...base({ variants: Array.from({ length: 12 }, (_, i) => variant(`v${i}`)) })} />)
    fireEvent.click(field())
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'v11' } })
    expect(screen.getAllByRole('option')).toHaveLength(1)
  })

  it('asks for an amount only where one can be chosen: not for a subscription, which counts per cycle, nor a download', () => {
    const page = mount({ isSubscription: true })
    expect(screen.getByText('Quantity')).toBeInTheDocument()
    fireEvent.click(screen.getByText('each month'))
    expect(screen.queryByText('Quantity')).not.toBeInTheDocument()
    expect(screen.getByText('In Stock')).toBeInTheDocument()
    page.unmount()
    mount({ digital: true })
    expect(screen.queryByText('Quantity')).not.toBeInTheDocument()
  })

  it('passes the subscription flag and the product name to the sticky bar', () => {
    mount({ isSubscription: true })
    expect(screen.getByTestId('subscribe')).toHaveTextContent('true')
    expect(screen.getByTestId('sticky')).toHaveTextContent('Halo Speaker:false')
  })

  it('the signed-in visitor\'s default address pincode drives the delivery estimate request', async () => {
    user = { id: 'u1' }
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ addresses: [{ postal_code: '411001', is_default: true }] }) })
    mount()
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/user/addresses'))
  })

  async function pickSecondAddress(addresses: Record<string, unknown>[], postcode: string) {
    user = { id: 'u1' }
    fetchMock.mockImplementation(async (url: string) => ({
      ok: true,
      json: async () => (url === '/api/user/addresses' ? { addresses } : { edd: '2027-01-08' }),
    }))
    vi.mocked(resolveEdd).mockResolvedValueOnce('2027-01-06')
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Change' }))
    fireEvent.click(screen.getByRole('button', { name: new RegExp(postcode) }))
  }

  it('abroad asks for the delivery date with the address country, on the first load and for another address picked', async () => {
    region = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', isIndia: false }
    await pickSecondAddress(
      [
        { full_name: 'Ana', city: 'Berlin', postal_code: '10117', country_code: 'DE', is_default: true },
        { full_name: 'Ana', city: 'Paris', postal_code: '75001', country_code: 'FR' },
      ],
      '75001'
    )
    expect(resolveEdd).toHaveBeenCalledWith(true, 2, 0, undefined, true)
    expect(fetchMock).toHaveBeenCalledWith('/api/products/edd?pin=75001&country=FR&handlingDays=2')
  })

  it('in India asks for the delivery date with the pincode only', async () => {
    await pickSecondAddress(
      [
        { full_name: 'Asha', city: 'Pune', state: 'Maharashtra', postal_code: '411001', is_default: true },
        { full_name: 'Asha', city: 'Chennai', state: 'Tamil Nadu', postal_code: '600001' },
      ],
      '600001'
    )
    expect(resolveEdd).toHaveBeenCalledWith(true, 2, 0, undefined, false)
    expect(fetchMock).toHaveBeenCalledWith('/api/products/edd?pin=600001&handlingDays=2')
  })
})

describe('exported parts', () => {
  it('PurchaseNotices renders nothing for an ordinary product', () => {
    const { container } = render(<PurchaseNotices s={{ isPreLaunch: false, isDiscontinued: false } as any} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('PurchaseButtons: buyNow="digital" hides Buy Now for physical goods, viewCart=false hides the cart link, labels apply', () => {
    const s: any = { digital: false, alreadyOwned: false, subscribing: false, is_active: true, effectiveStock: 3, isBuyingNow: false, isAddingToCart: false, isPreLaunch: false, isDiscontinued: false, addBlocked: false, cartCap: { full: false }, inCart: true, handleBuyNow: vi.fn(), handleAddToCart: vi.fn() }
    render(<PurchaseButtons s={s} buyNow="digital" viewCart={false} addLabel="Add it" />)
    expect(screen.queryByRole('button', { name: 'Buy Now' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'View cart' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add it' }))
    expect(s.handleAddToCart).toHaveBeenCalled()
  })

  it('PurchaseButtons shows nothing while the visitor is choosing a subscription', () => {
    const s: any = { digital: false, alreadyOwned: false, subscribing: true }
    render(<PurchaseButtons s={s} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
