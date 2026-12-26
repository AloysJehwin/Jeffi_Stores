import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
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

function route(url: string, init?: any) {
  const method = init?.method || 'GET'
  if (url === '/api/admin/inventory/po/draft/d1' && method === 'GET') {
    return json(true, { draft: { supplier_id: 'sup1', order_date: '2026-03-01', expected_date: null, notes: '', status: 'draft', line_items: [] } })
  }
  if (url.startsWith('/api/admin/inventory/suppliers')) return json(true, { suppliers: [{ id: 'sup1', name: 'Acme Tools' }] })
  if (url === '/api/categories') return json(true, { categories: [] })
  if (url === '/api/admin/inventory/po' && method === 'POST') return json(true, { success: true, id: 'po1', po_number: 'PO-1' })
  return json(true)
}

describe('new purchase order page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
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

  it('creates the PO from its draft and leaves the edit session alone: publishing closed it on the server', async () => {
    render(asAdmin(<NewPOPage />, ['inventory:read', 'inventory:write']))
    const create = await screen.findByRole('button', { name: 'Create PO' })
    await waitFor(() => expect(create).toBeEnabled())
    // Submitted, not clicked: the draft's empty line would fail the browser's own check of required fields.
    fireEvent.submit(create.closest('form')!)
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringContaining('/purchase-orders?tab=orders')))
    const post = fetchMock.mock.calls.find(c => c[0] === '/api/admin/inventory/po' && c[1]?.method === 'POST')!
    expect(JSON.parse(post[1].body)).toMatchObject({ supplier_id: 'sup1', draft_id: 'd1' })
    expect(editSession.save).not.toHaveBeenCalled()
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
