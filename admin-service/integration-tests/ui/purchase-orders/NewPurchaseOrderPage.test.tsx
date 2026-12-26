import { describe, it, expect, vi, beforeEach } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { asAdmin } from '../_support'

const push = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  usePathname: () => '/admin/purchase-orders/new',
  useSearchParams: () => new URLSearchParams('draftId=d1'),
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn().mockResolvedValue(true) }))
vi.mock('@/components/admin/MobileEditBlock', () => ({ default: ({ children }: any) => <>{children}</> }))
vi.mock('@/components/admin/AutosaveStatusPill', () => ({ default: ({ status }: any) => <span>autosave:{status}</span> }))
vi.mock('@admin/app/(admin)/admin/purchase-orders/new/_components/SupplierProductsPanel', () => ({ default: () => null }))
vi.mock('@admin/app/(admin)/admin/purchase-orders/new/actions', () => ({ resnapshotPurchaseOrderSession: vi.fn() }))
vi.mock('@/lib/client/draft-lock-client', async orig => ({ ...(await orig<any>()), assertDraftResponse: vi.fn(async () => {}), lockHeaders: () => ({}) }))
const autosave = { trigger: vi.fn(), flush: vi.fn(), resume: vi.fn(), status: 'idle' }
vi.mock('@/hooks/useAutosaveDraft', () => ({ useAutosaveDraft: () => autosave }))
const lockState: any = {}
vi.mock('@/hooks/useDraftLock', async orig => ({ ...(await orig<any>()), useDraftLock: () => ({ ...lockState, markLocked: vi.fn() }) }))
const editSession: any = { sessionId: 'sess1', save: vi.fn(), cancel: vi.fn() }
vi.mock('@/hooks/useEditSession', () => ({ useEditSession: () => editSession }))

import NewPOPage from '@admin/app/(admin)/admin/purchase-orders/new/page'
import { poSuggestionId } from '@/lib/purchasing/prefill'

const json = (ok: boolean, body: unknown = {}) => ({ ok, status: ok ? 200 : 500, json: async () => body })
const fetchMock = vi.fn()
const line = (over: Record<string, unknown> = {}) => ({
  id: 'l1', product_id: 'p1', variant_id: '', sub_variant_id: '', product_name: 'Hex bolt', sku: 'HB-1', quantity: '2', tax_rate: '18', hsn_code: '7318',
  mrp: 0, sell_unit_label: '', sell_unit_dimension: 'count', purchase_unit: '', purchase_unit_factor: '1', line_total_incl_gst: '100', gst_inclusive: true, ...over,
})
const blank = { product_id: '', product_name: '', sku: '', quantity: '1', line_total_incl_gst: '' }
let draftLines: any[]
let mail: object

function route(url: string, init?: any) {
  const method = init?.method || 'GET'
  if (url === '/api/admin/inventory/po/draft/d1' && method === 'GET') {
    return json(true, { draft: { supplier_id: 'sup1', order_date: '2026-03-01', expected_date: null, notes: '', status: 'draft', line_items: draftLines } })
  }
  if (url.startsWith('/api/admin/inventory/suppliers')) return json(true, { suppliers: [{ id: 'sup1', name: 'Acme Tools' }] })
  if (url === '/api/categories') return json(true, { categories: [] })
  if (url === '/api/admin/inventory/po' && method === 'POST') return json(true, { success: true, id: 'po1', po_number: 'PO-1', ...mail })
  return json(true)
}

describe('new purchase order page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    draftLines = []
    mail = {}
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
})
