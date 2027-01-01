import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

// Focused harness: the form's hooks and heavy sub-components are mocked; validation, the save
// request and the draft/lock notice are the real component.
const push = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/admin/products/new',
}))
const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast, showConfirm: vi.fn() }), useToastOptional: () => ({ showToast }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn().mockResolvedValue(true), usePrompt: () => vi.fn() }))
vi.mock('@/contexts/AdminScopesContext', () => ({
  RequireWrite: ({ children }: any) => <>{children}</>,
  RequireAi: ({ children }: any) => <>{children}</>,
  useCanWrite: () => true,
  useHasScope: () => true,
  // None to read: the product's list of sales channels has its own tests.
  useHasScopes: () => ({}),
  useCanUseAi: () => true,
}))
let lockState: any
vi.mock('@/hooks/useDraftLock', () => ({ useDraftLock: () => lockState, lockSummary: () => 'Draft by Priya' }))
const editSave = vi.fn().mockResolvedValue(true)
vi.mock('@/hooks/useEditSession', () => ({ useEditSession: () => ({ sessionId: null, status: 'idle', save: editSave, cancel: vi.fn().mockResolvedValue(true) }) }))
vi.mock('@/components/admin/kit', async () => {
  const actual = await vi.importActual<any>('@/components/admin/kit')
  return {
    ...actual,
    DraftLockBanner: ({ lock }: any) => (lock.readOnly ? <div role="status">Read-only draft held by Priya</div> : lock.isMine ? <div role="status">You are editing this draft</div> : null),
  }
})
vi.mock('@/components/admin/AutosaveStatusPill', () => ({ default: ({ status }: any) => <span data-testid="pill">{status}</span> }))
vi.mock('@/components/admin/ImageUpload', () => ({ default: () => <div data-testid="image-upload" /> }))
vi.mock('@/components/admin/ImageGalleryEditor', () => ({ default: () => null }))
vi.mock('@/components/admin/GalleryPicker', () => ({ default: () => null }))
vi.mock('@/components/admin/ProductSupplierList', () => ({ default: () => null }))
// The units part of each variant and sub-variant hands over the set given here for its id.
const unitSets = vi.hoisted(() => ({ of: {} as Record<string, any> }))
vi.mock('@/components/admin/UnitsManager', async () => {
  const { useEffect } = await import('react')
  return {
    default: ({ variantId, subVariantId, onLoaded }: any) => {
      const id = subVariantId ?? variantId
      useEffect(() => {
        if (unitSets.of[id]) onLoaded(unitSets.of[id])
      }, [id])
      return id ? <div>units part of {id}</div> : null
    },
  }
})
const screenIs = vi.hoisted(() => ({ phone: false }))
vi.mock('@/hooks/useIsMobile', () => ({ useIsMobile: () => screenIs.phone }))
vi.mock('@/components/admin/DigitalFilesPanel', () => ({ default: () => null }))
vi.mock('@/components/admin/ai/AiMediaButton', () => ({ default: () => null }))
vi.mock('@/components/admin/drafts/MergeDialog', () => ({ default: () => null }))
vi.mock('@/components/admin/product-form/MediaManager', () => ({ default: () => null }))
vi.mock('@/components/admin/product-form/ProductExtraSections', () => ({ AiInsightsPanel: () => null, ExtraFieldsGroup: () => null, FaqEditor: () => null }))
vi.mock('@/components/admin/SubVariantEditor', async () => {
  const actual = await vi.importActual<any>('@/components/admin/SubVariantEditor')
  return { ...actual, default: () => null }
})
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ id, value, options, onChange }: any) => (
    <select id={id} aria-label={id ?? 'select'} value={value} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))
vi.mock('@/components/admin/AIEnrichButton', () => ({ default: ({ children }: any) => <div>{children}</div> }))
vi.mock('@/components/ui/DatePicker', () => ({ default: () => <input aria-label="date" /> }))
// The store's region; unset reads as India, as in every case above the last block.
const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const orig = await importOriginal<any>()
  return { ...orig, useStoreConfig: () => ({ ...orig.useStoreConfig(), region: store.region }) }
})

import ProductForm from '@/components/admin/ProductForm'
import { defaultsForCountry } from '@/lib/region/store-region'

const fetchMock = vi.fn()
const mkLock = (o: any = {}) => ({ lock: null, loaded: true, isMine: true, claimable: false, readOnly: false, closed: false, viewers: [], epoch: 1, canTakeOver: false, canDiscard: true, busy: false, unsaved: null, setUnsaved: vi.fn(), markLocked: vi.fn(), refresh: vi.fn(), ...o })

const base = { categories: [{ id: 'c1', name: 'Fasteners', parent_category_id: null }], brands: [{ id: 'b1', name: 'Acme' }], backUrl: '/admin/products' }

beforeEach(() => {
  push.mockClear()
  showToast.mockClear()
  editSave.mockClear()
  lockState = mkLock()
  fetchMock.mockReset()
  fetchMock.mockResolvedValue({ ok: true, json: () => Promise.resolve({ suppliers: [], locations: [] }) })
  vi.stubGlobal('fetch', fetchMock)
  try {
    localStorage.clear()
  } catch {
    /* ignore */
  }
})
afterEach(() => vi.unstubAllGlobals())

const nameInput = () => screen.getByLabelText(/Product Name/)
const publish = () => screen.getByRole('button', { name: /Publish/ })

describe('ProductForm', () => {
  it('renders the tabs and the basics fields for a new product', () => {
    render(<ProductForm {...base} action={vi.fn()} />)
    for (const t of ['Basics', 'Pricing & stock', 'Images & media', 'Details & specs', 'SEO']) expect(screen.getByRole('tab', { name: t })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Variants' })).toBeNull()
    expect(screen.getByRole('tab', { name: 'Basics' })).toHaveAttribute('aria-selected', 'true')
    expect(nameInput()).toHaveValue('')
    expect(screen.getByRole('button', { name: /Save as Draft|Save Draft|Draft/i })).toBeInTheDocument()
    expect(publish()).toHaveTextContent('Save & Publish')
  })

  it('prefills an existing product and labels the publish button Update & Publish', () => {
    render(<ProductForm {...base} action={vi.fn()} productId="p1" product={{ name: 'Hex bolt', sku: 'HB-1', base_price: 1250, gst_percentage: '18', description: 'Steel' }} />)
    expect(nameInput()).toHaveValue('Hex bolt')
    expect(publish()).toHaveTextContent('Update & Publish')
    expect(screen.getByRole('tab', { name: 'Selling units' })).toBeInTheDocument()
  })

  it('says what a subscription to goods sold by the box bills, beneath each price typed for one piece', () => {
    const unit = (o: object) => ({ unit: 'box', factor: '10', dimension: 'count', is_base: true, variant_id: null, sub_variant_id: null, ...o })
    const nails = {
      name: 'Nails', sku: 'N-1', base_price: 23.6, gst_percentage: '18', is_subscription: true, subscription_intervals: ['monthly', 'yearly'],
      subscription_prices: { monthly: 20 }, product_units: [unit({})],
    }
    render(<ProductForm {...base} action={vi.fn()} productId="p1" product={nails} subscriptionsEnabled />)
    const table = within(screen.getByTestId('subscription-prices'))
    expect(table.getAllByText('₹236.00 per box')).toHaveLength(2) // once and, left blank, every year
    expect(table.getByText('₹200.00 per box')).toBeInTheDocument()
    fireEvent.change(table.getByDisplayValue('20'), { target: { value: '200' } })
    expect(table.getByText('₹2,000.00 per box')).toBeInTheDocument()
    expect(table.queryByText('Max ₹15,000 per cycle')).toBeNull()
    fireEvent.change(table.getByDisplayValue('200'), { target: { value: '2000' } })
    expect(table.getByText('Max ₹15,000 per cycle')).toBeInTheDocument()
  })

  it('switches tabs with the tab bar', () => {
    render(<ProductForm {...base} action={vi.fn()} />)
    fireEvent.click(screen.getByRole('tab', { name: 'SEO' }))
    expect(screen.getByRole('tab', { name: 'SEO' })).toHaveAttribute('aria-selected', 'true')
    expect(document.querySelector('[data-pf-tab="seo"]')).not.toHaveAttribute('hidden')
    expect(document.querySelector('[data-pf-tab="basics"]')).toHaveAttribute('hidden')
  })

  it('publishing without a selling price is blocked with an error banner and a toast, and never calls the action', async () => {
    const action = vi.fn()
    render(<ProductForm {...base} action={action} />)
    fireEvent.change(nameInput(), { target: { value: 'Hex bolt' } })
    fireEvent.click(publish())
    expect(await screen.findByText('Pricing: selling price is required to publish.')).toBeInTheDocument()
    expect(showToast).toHaveBeenCalledWith('Pricing: selling price is required to publish.', 'error')
    expect(action).not.toHaveBeenCalled()
    expect(screen.getByRole('tab', { name: /Pricing & stock/ })).toHaveTextContent('1')
  })

  it('makes a SKU from the name alone when no brand is chosen, without a leading dash', () => {
    render(<ProductForm {...base} action={vi.fn()} />)
    fireEvent.change(nameInput(), { target: { value: 'Walk Notebook A5' } })
    expect(document.querySelector('input[name="sku"]')).toHaveValue('WALK-NOTEBOOK-A5')
  })

  it('prices a product from the MRP alone when no discount is typed', () => {
    render(<ProductForm {...base} action={vi.fn()} />)
    fireEvent.change(document.getElementById('mrp_ex_gst')!, { target: { value: '100' } })
    expect(document.getElementById('base_price')).toHaveValue(118)
  })

  it('derives MRP and selling price (incl. GST) from the ex-GST MRP', () => {
    render(<ProductForm {...base} action={vi.fn()} />)
    fireEvent.change(document.getElementById('discount_pct')!, { target: { value: '0' } })
    fireEvent.change(document.getElementById('mrp_ex_gst')!, { target: { value: '100' } })
    expect(document.getElementById('mrp')).toHaveValue(118)
    expect(document.getElementById('base_price')).toHaveValue(118)
  })

  it("an earlier day's prices go back into the MRP and the discount, and the selling price follows", async () => {
    const at = (d: string, value: number, exTax: number | null, n: number) => ({ n, value, exTax, change: null, at: `${d}T00:00:00.000Z`, by: null, history: false })
    const line = (kind: string, versions: unknown[]) => ({ kind, scope: '', scopeName: null, currency: null, versions })
    const versions = {
      hasVariants: false,
      items: [{ key: 'product', variantId: null, subVariantId: null, variantName: null, subVariantName: null, active: true, changes: 1 }],
      item: 'product',
      lines: [
        line('selling', [at('2026-11-01', 212.4, 180, 1), at('2026-12-01', 177, 150, 2)]),
        line('mrp', [at('2026-11-01', 236, 200, 1)]),
        line('discount', [at('2026-11-01', 10, null, 1), at('2026-12-01', 25, null, 2)]),
        line('cost', [at('2026-11-01', 90, 90, 1), at('2026-12-01', 95, 95, 2)]),
      ],
      saves: [],
    }
    fetchMock.mockImplementation(async (url: string) => ({
      ok: true,
      json: async () => (url.includes('/price-versions') ? versions : url.includes('/price-history') ? { hasVariants: false, levels: [], changes: [] } : { suppliers: [], locations: [] }),
    }))
    const product = { name: 'Hex Bolt', sku: 'HB', gst_percentage: '18', mrp: 236, mrp_ex_gst: 200, base_price: 177, price_ex_gst: 150, discount_pct: 25, cost_price: 95 }
    const { container } = render(<ProductForm {...base} productId="p1" product={product} action={vi.fn()} />)
    fireEvent.click(screen.getAllByRole('tab', { name: /Pricing/ })[0])
    const field = (id: string) => (container.querySelector(`#${id}`) as HTMLInputElement).value
    fireEvent.click(await screen.findByRole('button', { name: 'Use the prices of this day again' }))
    expect([field('mrp_ex_gst'), field('discount_pct'), field('base_price')]).toEqual(['200', '10', '212.40'])
    // The cost stands for itself.
    expect(Number(field('cost_price'))).toBe(95)
    fireEvent.click(screen.getByRole('button', { name: 'Cost price' }))
    fireEvent.click(screen.getByRole('button', { name: 'Use the prices of this day again' }))
    expect(Number(field('cost_price'))).toBe(90)
  })

  it('saving a draft posts the form data with the draft intent and no price needed', async () => {
    const action = vi.fn().mockResolvedValue({ ok: true, redirectTo: '/admin/products' })
    render(<ProductForm {...base} action={action} draftId="d1" />)
    fireEvent.change(nameInput(), { target: { value: 'Hex bolt' } })
    fireEvent.click(screen.getByRole('button', { name: /Draft/i }))
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1))
    const fd: FormData = action.mock.calls[0][0]
    expect(fd.get('name')).toBe('Hex bolt')
    expect(fd.get('intent')).toBe('draft')
    expect(fd.get('_draft_id')).toBe('d1')
    expect(fd.get('_no_redirect')).toBe('1')
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Draft saved', 'success'))
    expect(push).toHaveBeenCalledWith('/admin/products')
    expect(editSave).not.toHaveBeenCalled()
  })

  it("a supplier's list price, discount and GST mark go out with the save as they came", async () => {
    const action = vi.fn().mockResolvedValue({ error: 'not now' })
    const from = (supplier_id: string, o: object) => ({ supplier_id, variant_id: null, sub_variant_id: null, currency: 'INR', ...o })
    const product_suppliers = [from('s1', { unit_cost: '60.00', list_price: '100.0000', discount_pct: '40.0000', is_preferred: true }), from('s2', { unit_cost: '118.00', gst_inclusive: true })]
    render(<ProductForm {...base} hasInventory action={action} productId="p1" product={{ name: 'Hex bolt', sku: 'HB-1', base_price: 118, gst_percentage: '18', product_suppliers }} />)
    fireEvent.click(screen.getByRole('button', { name: /Draft/i }))
    await waitFor(() => expect(action).toHaveBeenCalled())
    expect(JSON.parse(String(action.mock.calls[0][0].get('product_suppliers_json')))).toEqual([
      expect.objectContaining({ supplier_id: 's1', unit_cost: '60.00', list_price: '100', discount_pct: '40', gst_inclusive: false }),
      expect.objectContaining({ supplier_id: 's2', unit_cost: '118.00', list_price: null, discount_pct: null, gst_inclusive: true }),
    ])
  })

  it('made by us: no cost price to type, and the mark goes out with the save', async () => {
    const action = vi.fn().mockResolvedValue({ error: 'not now' })
    render(<ProductForm {...base} hasInventory action={action} product={{ name: 'Candle', sku: 'C-1', base_price: 118, cost_price: '60', gst_percentage: '18' }} />)
    fireEvent.click(screen.getByRole('tab', { name: /^Pric/ }))
    expect(screen.getByLabelText(/Cost Price/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('switch', { name: 'Made by us' }))
    expect(screen.queryByLabelText(/Cost Price/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Draft/i }))
    await waitFor(() => expect(action).toHaveBeenCalled())
    expect(action.mock.calls[0][0].get('made_by_us')).toBe('true')
  })

  it('what is typed under Channels goes out with the save, an empty tab posts nothing', async () => {
    const action = vi.fn().mockResolvedValue({ error: 'not now' })
    render(<ProductForm {...base} action={action} />)
    const save = async (times: number): Promise<FormData> => {
      fireEvent.click(screen.getByRole('button', { name: /Draft/i }))
      await waitFor(() => expect(action).toHaveBeenCalledTimes(times))
      return action.mock.calls[times - 1][0]
    }
    const keys = ['standard_attributes', 'variant_axis', 'sub_variant_axis']
    const empty = await save(1)
    expect(keys.map(k => empty.has(k))).toEqual([false, false, false])

    fireEvent.click(screen.getByRole('tab', { name: 'Channels' }))
    if (!document.getElementById('pf_attr_handle_material')) fireEvent.click(screen.getByRole('button', { name: /more/i }))
    fireEvent.change(document.getElementById('pf_attr_item_type_keyword')!, { target: { value: 'sharpener' } })
    fireEvent.change(document.getElementById('pf_attr_handle_material')!, { target: { value: 'steel' } })
    const typed = await save(2)
    expect(JSON.parse(String(typed.get('standard_attributes')))).toEqual({ item_type_keyword: 'sharpener', handle_material: 'steel' })
    expect([typed.get('variant_axis'), typed.get('sub_variant_axis')]).toEqual(['', ''])
  })

  it('shows the server error from the action and re-enables the buttons', async () => {
    const action = vi.fn().mockResolvedValue({ error: 'SKU already exists', details: [] })
    render(<ProductForm {...base} action={action} />)
    fireEvent.click(screen.getByRole('button', { name: /Draft/i }))
    expect(await screen.findByText('SKU already exists')).toBeInTheDocument()
    expect(showToast).toHaveBeenCalledWith('SKU already exists', 'error')
    expect(publish()).toBeEnabled()
  })

  it('shows a thrown failure as a generic error', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const action = vi.fn().mockRejectedValue(new Error('Network down'))
    render(<ProductForm {...base} action={action} />)
    fireEvent.click(screen.getByRole('button', { name: /Draft/i }))
    expect(await screen.findByText('Network down')).toBeInTheDocument()
    spy.mockRestore()
  })
})

describe('ProductForm draft and lock notices', () => {
  it('shows the lock banner for the holder', () => {
    render(<ProductForm {...base} action={vi.fn()} productId="p1" draftId="d1" isDraft product={{ name: 'Hex bolt' }} />)
    expect(screen.getByRole('status')).toHaveTextContent('You are editing this draft')
  })

  it('locks every field when someone else holds the draft', () => {
    lockState = mkLock({ readOnly: true, isMine: false })
    render(<ProductForm {...base} action={vi.fn()} productId="p1" draftId="d1" isDraft product={{ name: 'Hex bolt' }} />)
    expect(screen.getByRole('status')).toHaveTextContent('Read-only draft held by Priya')
    expect(nameInput().closest('fieldset')).toBeDisabled()
    expect(nameInput()).toBeDisabled()
  })

  it('tells the owner a digital product cannot be ordered while the store takes no online payment', () => {
    const digital = { name: 'Field guide', sku: 'FG-1', base_price: 500, gst_percentage: '18', is_digital: true }
    const notice = () => screen.queryByRole('link', { name: 'Set up an online payment', hidden: true })
    const { rerender } = render(<ProductForm {...base} action={vi.fn()} productId="p1" product={digital} onlinePaymentReady={false} />)
    expect(notice()).toHaveAttribute('href', expect.stringContaining('/admin/settings/site-controls?tab=payments'))
    expect(notice()!.parentElement).toHaveTextContent("Your store can't take an online payment yet, so shoppers can't order digital products.")
    rerender(<ProductForm {...base} action={vi.fn()} productId="p1" product={digital} />)
    expect(notice()).toBeNull()
  })
})

describe("ProductForm: what a variant's card says about its units", () => {
  const row = (o: any) => ({ stock_status: 'In Stock', pricing_type: 'unit', price: 23.6, price_ex_gst: 20, mrp: 23.6, mrp_ex_gst: 20, is_active: true, sub_variants: [], ...o })
  const subs = [
    { id: 's1', sub_variant_name: '20 mm', price: 5, mrp: 5, stock_status: 'In Stock' },
    { id: 's2', sub_variant_name: '40 mm', price: 6, mrp: 6, stock_status: 'In Stock' },
  ]
  const product = {
    name: 'Hex bolt', sku: 'HB-1', base_price: 23.6, gst_percentage: '18', has_variants: true,
    product_variants: [row({ id: 'v1', sku: 'HB-M6', variant_name: 'M6' }), row({ id: 'v2', sku: 'HB-M8', variant_name: 'M8' }), row({ id: 'v3', sku: 'HB-M10', variant_name: 'M10', sub_variant_type: 'Length', sub_variants: subs })],
  }
  const unit = (o: any = {}) => ({ id: 'u1', unit: 'box', factor: '10.000000', dimension: 'count', is_base: true, display_label: null, conversion_meta: null, min_qty: 1, max_qty: null, qty_step: 1, ...o })
  let wentTo: string | null

  beforeEach(() => {
    wentTo = null
    unitSets.of = {
      v1: { from: 'product', units: [unit()] },
      v2: { from: 'own', units: [unit({ factor: 25 }), unit({ id: 'u2', unit: 'dozen', factor: 12, is_base: false })] },
      v3: { from: 'product', units: [unit()] },
      s1: { from: 'variant', units: [unit()] },
      s2: { from: 'own', units: [unit({ unit: 'm', factor: 1, dimension: 'length' })] },
    }
    fetchMock.mockImplementation(async (url: string) => ({ ok: true, json: async () => (/sub-variants$/.test(url) ? { sub_variants: url.includes('/v3/') ? subs : [] } : { suppliers: [], locations: [], images: [] }) }))
    Element.prototype.scrollIntoView = function () {
      wentTo = this.getAttribute('data-units-of')
    }
  })
  afterEach(() => {
    screenIs.phone = false
  })

  const open = (tab = 'Variants') => {
    render(<ProductForm {...base} action={vi.fn()} productId="p1" product={product} />)
    fireEvent.click(screen.getByRole('tab', { name: new RegExp(`^${tab}`) }))
  }
  const card = (id: string) => within(document.querySelector<HTMLElement>(`[data-variant-card="${id}"]`)!)
  const subCard = (id: string) => within(document.querySelector<HTMLElement>(`[data-sub-variant-card="${id}"]`)!)

  it("a variant without units of its own sells in the product's, and leads to where it gets its own", async () => {
    open()
    expect(await card('v1').findByText("Sells in the product's units · ₹236.00 per box · ₹23.60 per piece")).toBeInTheDocument()
    fireEvent.click(card('v1').getByRole('button', { name: 'Set its own units' }))
    expect(wentTo).toBe('v1')
    expect(card('v1').getByText('units part of v1')).toBeInTheDocument()
  })

  it('a variant with units of its own names them, and says which price the typed one is', async () => {
    open()
    expect(await card('v2').findByText('Box of 25 pieces · Dozen (12 pieces) · ₹590.00 per box · ₹23.60 per piece')).toBeInTheDocument()
    expect(card('v2').getByRole('button', { name: 'Edit unit' })).toBeInTheDocument()
    // Typed for one piece, not for one box.
    expect(card('v2').getByText('1 piece')).toBeInTheDocument()
    expect(card('v2').queryByText('1 box')).toBeNull()
  })

  it('a sub-variant says it on its own card, also while it is being edited', async () => {
    open('Sub-variants')
    expect(await subCard('s1').findByText("Sells in the variant's units · ₹50.00 per box · ₹5.00 per piece")).toBeInTheDocument()
    expect(await subCard('s2').findByText('Per metre')).toBeInTheDocument()
    expect(subCard('s2').getByText('Per BASE unit (metre). Click Edit to change.')).toBeInTheDocument()
    fireEvent.click(subCard('s2').getByRole('button', { name: 'Edit' }))
    expect(subCard('s2').queryByText('units part of s2')).toBeNull()
    expect(subCard('s2').getByText('Per metre')).toBeInTheDocument()
  })

  it('on a phone the card says it too, and its units open in place', async () => {
    screenIs.phone = true
    open()
    const cards = within(document.querySelector<HTMLElement>('[data-pf-tab="variants"] .md\\:hidden')!)
    expect(await cards.findByText("Sells in the product's units · ₹236.00 per box · ₹23.60 per piece")).toBeInTheDocument()
    // Only the list on screen loads them.
    expect(screen.getAllByText('units part of v1')).toHaveLength(1)
    const part = cards.getByText('units part of v1').closest('[hidden]')!
    const [set] = cards.getAllByRole('button', { name: 'Set its own units' })
    expect(set).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(set)
    expect(part).not.toHaveAttribute('hidden')
    fireEvent.click(cards.getByRole('button', { name: 'Close' }))
    expect(part).toHaveAttribute('hidden')
  })

  it('a variant that is not saved yet will sell in the units of the product', async () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: '+ Add variant' }))
    const added = [...document.querySelectorAll<HTMLElement>('[data-variant-card]')].at(-1)!
    expect(within(added).getByText("Sells in the product's units")).toBeInTheDocument()
    expect(within(added).queryByRole('button', { name: 'Set its own units' })).toBeNull()
  })
})

describe('ProductForm: a new GST rate', () => {
  const type = (id: string, value: string) => fireEvent.change(document.getElementById(id)!, { target: { value } })
  const prices = () => ['mrp_ex_gst', 'price_ex_gst', 'mrp', 'base_price'].map(id => (document.getElementById(id) as HTMLInputElement).valueAsNumber)
  // The walk's own numbers: MRP 100 before GST, 10 % off.
  const at18 = [100, 90, 118, 106.2]
  const at5 = [100, 90, 105, 94.5]
  const typePrices = () => {
    type('mrp_ex_gst', '100')
    type('discount_pct', '10')
  }
  const cats = [
    { id: 'c5', name: 'Notebooks', parent_category_id: null, default_gst_rate: '5.00' },
    { id: 'c18', name: 'Sharpeners', parent_category_id: null, default_gst_rate: '18.00' },
  ]
  const posted = async (action: any): Promise<FormData> => {
    fireEvent.click(screen.getByRole('button', { name: /Draft/i }))
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1))
    return action.mock.calls[0][0]
  }

  it('picked after the prices: those before GST stay as typed, those with GST follow, both ways', () => {
    render(<ProductForm {...base} action={vi.fn()} />)
    typePrices()
    expect(prices()).toEqual(at18)
    type('gst_percentage', '5')
    expect(prices()).toEqual(at5)
    type('gst_percentage', '18')
    expect(prices()).toEqual(at18)
  })

  it('picked before the prices', () => {
    for (const [rates, expected] of [[['5'], at5], [['5', '18'], at18]] as const) {
      const { unmount } = render(<ProductForm {...base} action={vi.fn()} />)
      for (const rate of rates) type('gst_percentage', rate)
      typePrices()
      expect(prices()).toEqual(expected)
      unmount()
    }
  })

  it('that comes with the category after the prices, both ways', () => {
    render(<ProductForm {...base} categories={cats} action={vi.fn()} />)
    typePrices()
    type('category_id', 'c5')
    expect(document.getElementById('gst_percentage')).toHaveValue('5')
    expect(prices()).toEqual(at5)
    type('category_id', 'c18')
    expect(document.getElementById('gst_percentage')).toHaveValue('18')
    expect(prices()).toEqual(at18)
  })

  const row = (o: any) => ({ stock_status: 'In Stock', pricing_type: 'unit', is_active: true, sub_variants: [], ...o })
  const sub = { id: 's1', sub_variant_name: '20 mm', price: 53.1, price_ex_gst: 45, mrp: 59, mrp_ex_gst: 50, stock_status: 'In Stock' }
  const saved = {
    name: 'Hex bolt', sku: 'HB-1', category_id: 'c5', base_price: 106.2, price_ex_gst: 90, mrp: 118, mrp_ex_gst: 100, gst_percentage: '18', has_variants: true,
    product_variants: [
      row({ id: 'v1', sku: 'HB-M6', variant_name: 'M6', price: 21.24, price_ex_gst: 18, mrp: 23.6, mrp_ex_gst: 20 }),
      row({ id: 'v2', sku: 'HB-M8', variant_name: 'M8', price: 53.1, price_ex_gst: 45, mrp: 59, mrp_ex_gst: 50, sub_variant_type: 'Length', sub_variants: [sub] }),
    ],
  }
  const options = (fd: FormData) => JSON.parse(String(fd.get('variants_json'))).map((v: any) => [v.mrp_ex_gst, v.price_ex_gst, v.mrp, v.price].map(Number))
  const subOptions = (fd: FormData) => JSON.parse(String(fd.get('sub_variant_subscription_prices')))

  it('reaches the options and sub-options of a saved product, both ways', async () => {
    const answer = async (url: string) => ({ ok: true, json: async () => (/sub-variants$/.test(url) ? { sub_variants: url.includes('/v2/') ? [sub] : [] } : { suppliers: [], locations: [], images: [] }) })
    fetchMock.mockImplementation(answer)
    const action = vi.fn().mockResolvedValue({ error: 'not now' })
    render(<ProductForm {...base} categories={cats} action={action} productId="p1" draftId="d1" product={saved} />)
    type('gst_percentage', '5')
    let fd = await posted(action)
    expect([fd.get('mrp_ex_gst'), fd.get('mrp')].map(Number)).toEqual([100, 105])
    expect(options(fd)).toEqual([
      [20, 18, 21, 18.9],
      [50, 45, 52.5, 47.25],
    ])
    expect(subOptions(fd)).toEqual([expect.objectContaining({ variant_id: 'v2', id: 's1', mrp: '52.50', price: '47.25' })])

    // The list of sub-variants loads the stored prices again: they come up at the new rate.
    fireEvent.click(screen.getByRole('tab', { name: /^Sub-variants/ }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => /v2\/sub-variants$/.test(String(c[0])))).toBe(true))
    expect(await screen.findByText(/47\.25/)).toBeInTheDocument()

    action.mockClear()
    type('gst_percentage', '18')
    fd = await posted(action)
    expect(options(fd)).toEqual([
      [20, 18, 23.6, 21.24],
      [50, 45, 59, 53.1],
    ])
    expect(subOptions(fd)).toEqual([expect.objectContaining({ id: 's1', mrp: '59.00', price: '53.10' })])
  })

  it('opening and saving a product whose prices do not fit its rate changes none of them', async () => {
    const action = vi.fn().mockResolvedValue({ error: 'not now' })
    const odd = { ...saved, mrp: 105, base_price: 94.5, product_variants: saved.product_variants.map(v => ({ ...v, mrp: 21, price: 18.9 })) }
    render(<ProductForm {...base} categories={cats} action={action} productId="p1" draftId="d1" product={odd} />)
    expect(document.getElementById('gst_percentage')).toHaveValue('18')
    const fd = await posted(action)
    expect([fd.get('mrp_ex_gst'), fd.get('mrp')].map(Number)).toEqual([100, 105])
    expect(options(fd).map((v: number[]) => v.slice(2))).toEqual([
      [21, 18.9],
      [21, 18.9],
    ])
    expect(subOptions(fd)[0]).not.toHaveProperty('price')
  })
})

describe('ProductForm outside India', () => {
  beforeEach(() => {
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
  })
  afterEach(() => {
    store.region = undefined
  })

  it('has one list price and one price, and no GST rate, HSN or ex-GST fields', () => {
    render(<ProductForm {...base} action={vi.fn()} />)
    expect(document.querySelector('label[for="mrp_ex_gst"]')).toHaveTextContent(/^List price \*$/)
    expect(document.querySelector('label[for="base_price"]')).toHaveTextContent(/^Price$/)
    for (const id of ['mrp', 'price_ex_gst', 'gst_percentage', 'hsn_code']) expect(document.getElementById(id)).toBeNull()
    expect(screen.queryByText('GST Rate *')).toBeNull()
    expect(screen.getByText('Cost price (€)')).toBeInTheDocument()
  })

  it('keeps the typed price: no GST is added to it', () => {
    render(<ProductForm {...base} action={vi.fn()} />)
    fireEvent.change(document.getElementById('discount_pct')!, { target: { value: '0' } })
    fireEvent.change(document.getElementById('mrp_ex_gst')!, { target: { value: '100' } })
    expect(document.getElementById('base_price')).toHaveValue(100)
  })

  it("a category's GST rate moves neither the price as typed nor its copy without tax", async () => {
    const action = vi.fn().mockResolvedValue({ error: 'not now' })
    const categories = [{ id: 'c5', name: 'Notizbücher', parent_category_id: null, default_gst_rate: '5.00' }]
    render(<ProductForm {...base} categories={categories} action={action} />)
    fireEvent.change(document.getElementById('mrp_ex_gst')!, { target: { value: '100' } })
    fireEvent.change(document.getElementById('discount_pct')!, { target: { value: '10' } })
    fireEvent.change(document.getElementById('category_id')!, { target: { value: 'c5' } })
    fireEvent.click(screen.getByRole('button', { name: /Draft/i }))
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1))
    const fd: FormData = action.mock.calls[0][0]
    expect(['mrp', 'mrp_ex_gst', 'base_price', 'price_ex_gst', 'gst_percentage'].map(k => Number(fd.get(k)))).toEqual([100, 100, 90, 90, 0])
  })

  it('saves a rate of 0 and the stored HSN code whatever the product held', async () => {
    const action = vi.fn().mockResolvedValue({ ok: true, redirectTo: '/admin/products' })
    const product = { name: 'Kopfhörer', gst_percentage: '18', hsn_code: '8518', base_price: 118, price_ex_gst: 100, mrp: 141.6, mrp_ex_gst: 120 }
    render(<ProductForm {...base} action={action} draftId="d1" product={product} />)
    expect(document.getElementById('base_price')).toHaveValue(100)
    fireEvent.click(screen.getByRole('button', { name: /Draft/i }))
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1))
    const fd: FormData = action.mock.calls[0][0]
    expect(fd.get('gst_percentage')).toBe('0')
    expect(fd.get('hsn_code')).toBe('8518')
  })
})
