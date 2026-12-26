import { describe, it, expect, vi, beforeEach } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { asAdmin } from '../_support'

const push = vi.fn()
let sp: URLSearchParams
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  usePathname: () => '/admin/purchase-orders/new',
  useSearchParams: () => sp,
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
const confirm = vi.fn()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
vi.mock('@/components/admin/MobileEditBlock', () => ({ default: ({ children }: any) => <>{children}</> }))
vi.mock('@/components/admin/AutosaveStatusPill', () => ({ default: ({ status }: any) => <span>autosave:{status}</span> }))
vi.mock('@admin/app/(admin)/admin/purchase-orders/new/actions', () => ({ resnapshotPurchaseOrderSession: vi.fn() }))
vi.mock('@/lib/client/draft-lock-client', async orig => ({ ...(await orig<any>()), assertDraftResponse: vi.fn(async () => {}), lockHeaders: () => ({}) }))
const autosave = { trigger: vi.fn(), flush: vi.fn(), resume: vi.fn(), status: 'idle' }
vi.mock('@/hooks/useAutosaveDraft', () => ({ useAutosaveDraft: () => autosave }))
const lockState: any = {}
vi.mock('@/hooks/useDraftLock', async orig => ({ ...(await orig<any>()), useDraftLock: () => ({ ...lockState, markLocked: vi.fn() }) }))
const editSession: any = { sessionId: 'sess1', save: vi.fn(), cancel: vi.fn() }
vi.mock('@/hooks/useEditSession', () => ({ useEditSession: () => editSession }))

import NewPOPage from '@admin/app/(admin)/admin/purchase-orders/new/page'
import SupplierProductsPanel from '@admin/app/(admin)/admin/purchase-orders/new/_components/SupplierProductsPanel'
import CategoryProductPicker from '@admin/app/(admin)/admin/purchase-orders/new/_components/CategoryProductPicker'
import { poLeafKey, poSuggestionId } from '@/lib/purchasing/prefill'

const json = (ok: boolean, body: unknown = {}) => ({ ok, status: ok ? 200 : 500, json: async () => body })
const fetchMock = vi.fn()
const line = (over: Record<string, unknown> = {}) => ({
  id: 'l1', product_id: 'p1', variant_id: '', sub_variant_id: '', product_name: 'Hex bolt', sku: 'HB-1', quantity: '2', tax_rate: '18', hsn_code: '7318',
  mrp: 0, sell_unit_label: '', sell_unit_dimension: 'count', purchase_unit: '', purchase_unit_factor: '1', line_total_incl_gst: '100', gst_inclusive: true, ...over,
})
const blank = { product_id: '', product_name: '', sku: '', quantity: '1', line_total_incl_gst: '' }
let draftLines: any[]
let mail: object

/** One of the supplier's products, as their list names it. */
const product = (over: Record<string, unknown> = {}): any => ({
  product_id: 'p1', variant_id: null, sub_variant_id: null, line_variant_id: null, product_name: 'Hex bolt', variant_name: null, sub_variant_name: null, sku: 'HB-1', supplier_sku: null,
  image_url: null, live: true, unit_cost: 10, gst_inclusive: false, moq: null, lead_time_days: null, purchase_unit: null, purchase_unit_factor: 1, gst: 18, hsn_code: '7318', mrp: 20,
  sell_unit_label: null, sell_unit_dimension: 'count', stock: 5, inbound: 0, sold: 3, suggested_qty: null, days_of_cover: null, last_bought_on: '2026-10-14', ...over,
})
let theirs: any[]
function products(q: URLSearchParams) {
  if (q.get('count')) return json(true, { total: theirs.length })
  if (q.get('suggested')) return json(true, { rows: theirs.filter(p => p.suggested_qty) })
  const found = theirs.filter(p => p.product_name.toLowerCase().includes(q.get('q')!.toLowerCase()))
  const page = Number(q.get('page'))
  return json(true, { rows: found.slice((page - 1) * 10, page * 10), total: found.length, days: 30 })
}
/** Twelve chisels, all in one category. */
function chisels(q: URLSearchParams) {
  const all = Array.from({ length: 12 }, (_, i) => ({ product_id: `c${i}`, variant_id: null, sub_variant_id: null, name: `Chisel ${i}`, variant_name: null, sku: `CH-${i}`, base_price: 250, gst_percentage: 18, mrp: 300 }))
  const found = all.filter(p => p.name.toLowerCase().includes((q.get('q') ?? '').toLowerCase()))
  const at = Number(q.get('offset'))
  return json(true, { products: found.slice(at, at + 10), hasMore: at + 10 < found.length })
}

function route(url: string, init?: any) {
  const method = init?.method || 'GET'
  const u = new URL(url, 'http://localhost')
  if (/^\/api\/admin\/suppliers\/sup\d\/products$/.test(u.pathname)) return products(u.searchParams)
  if (u.pathname === '/api/admin/labels/products') return chisels(u.searchParams)
  if (url === '/api/admin/inventory/po/draft/d1' && method === 'GET') {
    return json(true, { draft: { supplier_id: 'sup1', order_date: '2026-03-01', expected_date: null, notes: '', status: 'draft', line_items: draftLines } })
  }
  if (url.startsWith('/api/admin/inventory/suppliers')) return json(true, { suppliers: [{ id: 'sup1', name: 'Acme Tools' }, { id: 'sup2', name: 'Bolt House' }] })
  if (url === '/api/categories') return json(true, { categories: [{ id: 'cat1', name: 'Chisels' }] })
  if (url === '/api/admin/inventory/po' && method === 'POST') return json(true, { success: true, id: 'po1', po_number: 'PO-1', ...mail })
  return json(true)
}

describe('new purchase order page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sp = new URLSearchParams('draftId=d1')
    draftLines = []
    theirs = []
    mail = {}
    confirm.mockResolvedValue(true)
    Object.assign(lockState, {
      lock: null, loaded: true, isMine: true, claimable: false, readOnly: false, closed: false, viewers: [], canTakeOver: false,
      canDiscard: true, busy: false, unsaved: null, setUnsaved: vi.fn(), release: vi.fn(), claim: vi.fn(), requestAccess: vi.fn(),
      handover: vi.fn(), takeover: vi.fn(), candidates: vi.fn(), refresh: vi.fn(),
    })
    editSession.save.mockResolvedValue(true)
    editSession.cancel.mockResolvedValue(true)
    autosave.flush.mockResolvedValue(undefined)
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string, init?: any) => route(url, init))
    vi.stubGlobal('fetch', fetchMock)
  })

  /** Opens the draft with these lines and submits it. */
  async function submit(...lines: any[]) {
    draftLines = lines
    render(asAdmin(<NewPOPage />, ['inventory:read', 'inventory:write']))
    const create = await screen.findByRole('button', { name: 'Create PO' })
    await waitFor(() => expect(create).toBeEnabled())
    fireEvent.submit(create.closest('form')!)
  }
  const posted = () => fetchMock.mock.calls.filter(c => c[0] === '/api/admin/inventory/po' && c[1]?.method === 'POST')
  const open = () => render(asAdmin(<NewPOPage />, ['inventory:read', 'inventory:write']))
  const row = (name: string) => screen.findByRole('row', { name: new RegExp(name) })
  /** What was asked of this address, by the query strings. */
  const asked = (path: string) => fetchMock.mock.calls.map(c => String(c[0]).split('?')).filter(([p]) => p === path).map(([, q]) => q)

  it('names the item and what it lacks, and sends nothing', async () => {
    await submit(line(), line({ id: 'l2', product_name: 'Washer', quantity: '' }))
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith('Item 2: Quantity must be greater than 0', 'error'))
    expect(posted()).toHaveLength(0)
  })

  it('asks for a line total left empty instead of ordering for 0, and takes a typed 0', async () => {
    await submit(line({ line_total_incl_gst: '' }))
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith('Item 1: Enter the line total (0 if the goods are free)', 'error'))
    expect(posted()).toHaveLength(0)
    cleanup()
    await submit(line({ line_total_incl_gst: '0' }))
    await waitFor(() => expect(posted()).toHaveLength(1))
  })

  it('asks for an item when none is picked, and for one whose product is gone to be picked again', async () => {
    await submit(line(blank))
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith('Add at least one line item', 'error'))
    cleanup()
    await submit(line({ product_id: null }))
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith('Item 1: Pick the product again', 'error'))
    expect(posted()).toHaveLength(0)
  })

  it("puts the server's refusal in words, by the items' numbers on the page", async () => {
    const answers = [
      { 'items.0.sub_variant_id': 'Invalid UUID', 'items.0.variant_id': 'Invalid UUID', 'items.1.line_total_incl_gst': 'Too small' },
      { supplier_id: 'Invalid UUID' },
    ]
    fetchMock.mockImplementation(async (url: string, init?: any) =>
      url === '/api/admin/inventory/po' && init?.method === 'POST' ? { ok: false, status: 400, json: async () => ({ error: 'Validation failed', fields: answers.shift() }) } : route(url, init)
    )
    // The untouched first item is left out, so what the server calls 0 is item 2 here.
    await submit(line(blank), line({ id: 'l2' }), line({ id: 'l3', product_id: 'p2' }))
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith('Item 2: Pick the product again; Item 3 Line total: Too small', 'error'))
    fireEvent.submit(screen.getByRole('button', { name: 'Create PO' }).closest('form')!)
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith('Please select a supplier', 'error'))
  })

  it('creates the PO from its draft and leaves the edit session alone: publishing closed it on the server', async () => {
    await submit(line())
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringContaining('/purchase-orders?tab=orders')))
    expect(JSON.parse(posted()[0][1].body)).toMatchObject({ supplier_id: 'sup1', draft_id: 'd1', items: [{ product_id: 'p1', quantity: 2 }] })
    expect(editSession.save).not.toHaveBeenCalled()
  })

  it('says so when the order was made as sent and the mail to the supplier did not go', async () => {
    mail = { emailed: false, emailError: 'Top up the wallet.' }
    await submit(line())
    await waitFor(() => expect(push).toHaveBeenCalled())
    expect(showToast).toHaveBeenLastCalledWith(expect.stringContaining('Top up the wallet.'), 'warning')
  })

  it('orders the very sub-variant picked by name, two of one variant on two lines, and says which product still needs one', async () => {
    const found = ['Ruled', 'Plain'].map((sub, i) => ({
      id: poSuggestionId({ product_id: 'p1', variant_id: 'v1', sub_variant_id: `s${i}`, gst_percentage: 18, hsn_code: '4820', mrp: 100, sell_unit_dimension: 'count', sell_unit_label: 'pcs' }),
      label: `Notebook — Red — ${sub}`,
      sublabel: `NB-${i} · ₹80`,
    }))
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (url.startsWith('/api/admin/suggest')) return json(true, { items: found })
      if (url === '/api/admin/inventory/po' && init?.method === 'POST') return { ok: false, status: 400, json: async () => ({ error: 'x', code: 'po_option_missing', product: 'Notebook' }) }
      return route(url, init)
    })
    render(asAdmin(<NewPOPage />, ['inventory:read', 'inventory:write']))
    const create = await screen.findByRole('button', { name: 'Create PO' })
    await waitFor(() => expect(create).toBeEnabled())
    const pick = async (label: string) => {
      fireEvent.click(screen.getByRole('button', { name: 'Name' }))
      const box = screen.getByPlaceholderText('Search by product name...')
      fireEvent.focus(box)
      fireEvent.change(box, { target: { value: 'note' } })
      // The words typed are marked inside the name.
      fireEvent.mouseDown(await screen.findByText((_, el) => el?.tagName === 'BUTTON' && !!el.textContent?.startsWith(label)))
      await waitFor(() => expect(screen.queryByPlaceholderText('Search by product name...')).toBeNull())
      const totals = screen.getAllByPlaceholderText('0.00')
      fireEvent.change(totals[totals.length - 1], { target: { value: '80' } })
    }
    await pick('Notebook — Red — Ruled')
    fireEvent.click(screen.getAllByRole('button', { name: 'Add Item' })[0])
    await pick('Notebook — Red — Plain')
    fireEvent.submit(create.closest('form')!)
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Notebook has variants. Pick the one you are ordering.', 'error'))
    const post = fetchMock.mock.calls.find(c => c[0] === '/api/admin/inventory/po' && c[1]?.method === 'POST')!
    expect(JSON.parse(post[1].body).items).toMatchObject([
      { product_id: 'p1', variant_id: 'v1', sub_variant_id: 's0', sku: 'NB-0', quantity: 1 },
      { product_id: 'p1', variant_id: 'v1', sub_variant_id: 's1', sku: 'NB-1', quantity: 1 },
    ])
  })

  it("fills lines from the supplier's own products: closed at first, a page at a time, none twice", async () => {
    draftLines = [line()]
    theirs = [
      product(),
      product({ product_id: 'p2', line_variant_id: 'v1', sub_variant_id: 's1', product_name: 'Washer', variant_name: 'Steel', sub_variant_name: 'M8', unit_cost: 2, purchase_unit: 'box', purchase_unit_factor: 100, moq: 3, supplier_sku: 'AC-7' }),
      ...Array.from({ length: 10 }, (_, i) => product({ product_id: `n${i}`, product_name: `Nail ${i}` })),
    ]
    open()
    expect(await screen.findByText('Products from Acme Tools (12)')).toBeInTheDocument()
    const api = '/api/admin/suppliers/sup1/products'
    expect(asked(api)).toEqual(['count=1'])
    expect(screen.getByRole('button', { name: 'Show products' })).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(screen.getByRole('button', { name: 'Show products' }))

    const bolt = await row('Hex bolt')
    expect(bolt).toHaveTextContent('In this order')
    expect(within(bolt).getByRole('checkbox', { name: 'Select row' })).toBeDisabled()
    const washer = await row('Washer')
    for (const text of ['Steel / M8', '₹2.00', 'box of 100 pc', 'Last bought 14 Oct 2026']) expect(washer).toHaveTextContent(text)
    expect(within(washer).getByLabelText('Quantity of Washer')).toHaveValue(3)
    fireEvent.change(within(washer).getByLabelText('Quantity of Washer'), { target: { value: '5' } })
    fireEvent.click(within(washer).getByRole('button', { name: 'Add Washer' }))
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith('1 product added', 'success'))
    expect(await row('Washer')).toHaveTextContent('In this order')

    const tick = async (name: string) => fireEvent.click(within(await row(name)).getByRole('checkbox', { name: 'Select row' }))
    await tick('Nail 0')
    expect(screen.queryByText('Nail 9')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    await tick('Nail 9')
    fireEvent.click(screen.getByRole('button', { name: 'Add selected (2)' }))
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith('2 products added', 'success'))
    expect(asked(api)).toEqual(expect.arrayContaining(['page=1&limit=10&q=', 'page=2&limit=10&q=']))
    fireEvent.click(screen.getByRole('button', { name: 'Hide products' }))
    expect(screen.queryByRole('row', { name: /Nail 9/ })).not.toBeInTheDocument()

    fireEvent.submit(screen.getByRole('button', { name: 'Create PO' }).closest('form')!)
    await waitFor(() => expect(posted()).toHaveLength(1))
    expect(JSON.parse(posted()[0][1].body).items).toMatchObject([
      { product_id: 'p1', quantity: 2 },
      { product_id: 'p2', variant_id: 'v1', sub_variant_id: 's1', product_name: 'Washer — Steel / M8', supplier_sku: 'AC-7', quantity: 5, purchase_unit: 'box', purchase_unit_factor: 100, tax_rate: 18, line_total_incl_gst: 1180 },
      { product_id: 'n0', quantity: 1, line_total_incl_gst: 11.8 },
      { product_id: 'n9', quantity: 1, line_total_incl_gst: 11.8 },
    ])
  })

  it('adds what is due to be ordered again at once, and searches the list without sending the order', async () => {
    theirs = [product(), product({ product_id: 'p2', product_name: 'Washer', suggested_qty: 4, unit_cost: 0 }), product({ product_id: 'p3', product_name: 'Rivet', suggested_qty: 6 })]
    const onAdd = vi.fn()
    render(asAdmin(<SupplierProductsPanel supplierId="sup1" supplierName="Acme Tools" onPo={new Set([poLeafKey('p3')])} onAdd={onAdd} />))
    fireEvent.click(await screen.findByRole('button', { name: 'Show products' }))
    expect(await row('Washer')).toHaveTextContent('No price yet')
    fireEvent.click(await screen.findByRole('button', { name: 'Add suggested (1)' }))
    expect(onAdd).toHaveBeenCalledWith([{ row: expect.objectContaining({ product_id: 'p2' }), qty: 4 }])
    const search = screen.getByLabelText('Search product, SKU or supplier code')
    // A cancelled Enter: the order's form around the card stays unsent.
    expect(fireEvent.keyDown(search, { key: 'Enter' })).toBe(false)
    fireEvent.change(search, { target: { value: 'riv' } })
    await waitFor(() => expect(screen.queryByText('Washer')).not.toBeInTheDocument())
    expect(await row('Rivet')).toHaveTextContent('In this order')
    fireEvent.change(search, { target: { value: 'saw' } })
    expect(await screen.findByText("No product in this supplier's catalogue matches your search")).toBeInTheDocument()
  })

  it('has one quiet line for a supplier without products, and a card without a number when they cannot be counted', async () => {
    const panel = <SupplierProductsPanel supplierId="sup1" supplierName="Acme Tools" onPo={new Set()} onAdd={vi.fn()} />
    render(asAdmin(panel))
    expect(await screen.findByRole('link', { name: 'Open catalogue' })).toHaveAttribute('href', '/admin/suppliers/sup1/view?tab=products')
    expect(screen.queryByRole('button', { name: 'Show products' })).not.toBeInTheDocument()
    cleanup()
    fetchMock.mockImplementation(async () => json(false, { error: 'down' }))
    render(asAdmin(panel))
    expect(await screen.findByText('Products from Acme Tools')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show products' })).toBeInTheDocument()
  })

  it("opens for the supplier in the address, and empties another supplier's draft only after a yes", async () => {
    sp = new URLSearchParams('draftId=d1&supplier=sup2')
    theirs = [product({ product_name: 'Rivet' })]
    draftLines = [line()]
    confirm.mockResolvedValueOnce(false)
    open()
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ message: 'Your open PO draft has lines for Acme Tools. Empty it and start an order to Bolt House?' }))
    )
    expect(await screen.findByText('Products from Acme Tools (1)')).toBeInTheDocument()
    expect(screen.getByText('Hex bolt')).toBeInTheDocument()
    cleanup()
    open()
    expect(await screen.findByText('Products from Bolt House (1)')).toBeInTheDocument()
    expect(screen.queryByText('Hex bolt')).not.toBeInTheDocument()
    cleanup()
    confirm.mockClear()
    draftLines = []
    open()
    expect(await screen.findByText('Products from Bolt House (1)')).toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('puts a product picked from its category on the line', async () => {
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Category' }))
    fireEvent.click(screen.getByText('— Select category —'))
    fireEvent.click(await screen.findByRole('option', { name: 'Chisels' }))
    fireEvent.click(screen.getByRole('button', { name: 'Select Product' }))
    expect(await screen.findByRole('dialog', { name: 'Select Product' })).toBeInTheDocument()
    fireEvent.click(await row('Chisel 0'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByText('Chisel 0')).toBeInTheDocument()
    expect(asked('/api/admin/inventory/po/purchase-unit')).toEqual(['product_id=c0&supplier_id=sup1'])
  })

  it('shows a category ten products at a time and finds one by search', async () => {
    const onPick = vi.fn()
    render(asAdmin(<CategoryProductPicker categoryId="cat1" onPick={onPick} />))
    expect(await row('Chisel 0')).toHaveTextContent('₹250.00')
    expect(screen.queryByText('Chisel 11')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    fireEvent.click(await row('Chisel 11'))
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ product_id: 'c11', sku: 'CH-11' }))
    fireEvent.change(screen.getByLabelText('Filter by name or SKU…'), { target: { value: 'chisel 3' } })
    expect(await row('Chisel 3')).toBeInTheDocument()
    expect(asked('/api/admin/labels/products')).toEqual(['category_id=cat1&limit=10&offset=0', 'category_id=cat1&limit=10&offset=10', 'category_id=cat1&limit=10&offset=0&q=chisel+3'])
  })
})
