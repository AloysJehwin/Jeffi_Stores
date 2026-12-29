import { describe, it, expect, vi, beforeEach } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { asAdmin, asMember } from '../_support'

const push = vi.fn()
let sp = new URLSearchParams()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  usePathname: () => '/admin/suppliers/s1/edit',
  useSearchParams: () => sp,
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
const confirm = vi.fn()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
vi.mock('@/components/admin/AutosaveStatusPill', () => ({ default: ({ status }: any) => <span>autosave:{status}</span> }))
vi.mock('@/components/admin/drafts/MergeDialog', () => ({
  default: ({ conflicts, onDone }: any) => (
    <div>
      <p>merge:{conflicts.length}</p>
      <button onClick={() => onDone()}>merge-done</button>
    </div>
  ),
}))
const resnapshot = vi.fn()
vi.mock('@admin/app/(admin)/admin/suppliers/[id]/edit/actions', () => ({ resnapshotSupplierSession: (...a: any[]) => resnapshot(...a) }))
vi.mock('@admin/app/(admin)/admin/suppliers/[id]/edit/loading', () => ({ default: () => <div>edit-loading</div> }))

const autosave = { trigger: vi.fn(), flush: vi.fn(), resume: vi.fn(), status: 'idle' }
vi.mock('@/hooks/useAutosaveDraft', () => ({ useAutosaveDraft: () => autosave }))
const lockState: any = {}
const markLocked = vi.fn()
vi.mock('@/hooks/useDraftLock', async orig => ({ ...(await orig<any>()), useDraftLock: () => ({ ...lockState, markLocked }) }))
const editSession: any = { sessionId: 'sess1', save: vi.fn(), cancel: vi.fn() }
vi.mock('@/hooks/useEditSession', () => ({ useEditSession: () => editSession }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import EditSupplierClient from '@admin/app/(admin)/admin/suppliers/[id]/edit/EditSupplierClient'
import SupplierProductsTab from '@admin/app/(admin)/admin/suppliers/[id]/_components/SupplierProductsTab'
import AddProductsDialog from '@admin/app/(admin)/admin/suppliers/[id]/_components/AddProductsDialog'
import { ProductCell } from '@admin/app/(admin)/admin/suppliers/_components/SupplierProductParts'

const supplier = {
  name: 'Acme Supplies', gstin: '29ABCDE1234F1Z5', contact_name: 'Ravi', phone: '+919876543210', email: 'ravi@acme.test',
  address: '12 Industrial Area', payment_terms: 45, notes: 'Pays late', bank_name: 'HDFC', account_number: '0001', ifsc: 'HDFC0001234', upi_id: 'acme@upi',
}
const json = (ok: boolean, body: unknown = {}, status = ok ? 200 : 500) => ({ ok, status, json: async () => body })
const fetchMock = vi.fn()
let draftFields: any = null

const listed = (over: Record<string, unknown> = {}): any => ({
  product_id: 'p1', variant_id: null, sub_variant_id: null, product_name: 'Cordless drill', variant_name: null, sub_variant_name: null, sku: 'DR-18', supplier_sku: null,
  image_url: null, live: true, origin: 'bought', last_bought_price: 900, last_bought_on: '2026-10-14', ...over,
})
const pickable = (over: Record<string, unknown>): any => ({ variant_id: null, sub_variant_id: null, variant_name: null, sub_variant_name: null, sku: null, image_url: null, listed: false, ...over })
let onList: any[]
let toPick: any[]
let refusal: string | null

/** The supplier's products as the API keeps them: pages of ten, a search by name, adding and removing. */
function products(url: URL, init?: any) {
  if (init?.method === 'DELETE') {
    onList = onList.filter(p => p.product_id !== url.searchParams.get('product_id'))
    return json(true, { success: true })
  }
  if (init?.method === 'POST') {
    if (refusal) return json(false, { error: refusal })
    const { items } = JSON.parse(init.body)
    const added = toPick.filter(p => items.some((i: any) => i.product_id === p.product_id))
    onList = [...onList, ...added.map(p => listed({ ...p, origin: 'added', last_bought_price: null, last_bought_on: null }))]
    return json(true, { success: true, added: added.length })
  }
  const q = (url.searchParams.get('q') ?? '').toLowerCase()
  const page = Number(url.searchParams.get('page'))
  const limit = Number(url.searchParams.get('limit'))
  const all = (url.searchParams.get('pick') ? toPick : onList).filter(p => p.product_name.toLowerCase().includes(q))
  const free = all.filter(p => !p.listed).length
  return json(true, { rows: all.slice((page - 1) * limit, page * limit), total: all.length, free, days: 30 })
}

function route(url: string, init?: any) {
  const u = new URL(url, 'http://localhost')
  if (u.pathname === '/api/admin/suppliers/s1/products') return products(u, init)
  if (url === '/api/admin/suppliers/s1') return json(true, { supplier })
  if (url.startsWith('/api/admin/suppliers/s1/draft?draft=d1') && !init?.method) return json(true, { draft_fields: draftFields })
  return json(true)
}

describe('EditSupplierClient', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    draftFields = null
    region = undefined
    sp = new URLSearchParams()
    onList = [listed()]
    toPick = []
    refusal = null
    confirm.mockResolvedValue(true)
    Object.assign(lockState, {
      lock: null, loaded: true, isMine: true, claimable: false, readOnly: false, closed: false, viewers: [], canTakeOver: false,
      canDiscard: true, busy: false, unsaved: null, setUnsaved: vi.fn(), release: vi.fn(), claim: vi.fn(), requestAccess: vi.fn(),
      handover: vi.fn(), takeover: vi.fn(), candidates: vi.fn(), refresh: vi.fn(),
    })
    editSession.sessionId = 'sess1'
    editSession.save.mockResolvedValue(true)
    editSession.cancel.mockResolvedValue(true)
    autosave.flush.mockResolvedValue(undefined)
    resnapshot.mockResolvedValue(undefined)
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string, init?: any) => route(url, init))
    vi.stubGlobal('fetch', fetchMock)
  })

  it('loads the live supplier into the form, stripping the +91 prefix from the phone', async () => {
    render(asAdmin(<EditSupplierClient id="s1" draftId="d1" />))
    expect(await screen.findByDisplayValue('Acme Supplies')).toBeInTheDocument()
    expect(screen.getByDisplayValue('9876543210')).toBeInTheDocument()
    expect(screen.getByDisplayValue('45')).toBeInTheDocument()
    expect(screen.getByDisplayValue('HDFC0001234')).toBeInTheDocument()
    expect(screen.getByText('Edit Supplier')).toBeInTheDocument()
    expect(screen.queryByText('Draft pending')).not.toBeInTheDocument()
  })

  it('overlays draft fields on the live values and shows the draft state', async () => {
    draftFields = { name: 'Acme Draft', notes: 'From draft' }
    render(asAdmin(<EditSupplierClient id="s1" draftId="d1" draftTitle="Q3 update" />))
    expect(await screen.findByDisplayValue('Acme Draft')).toBeInTheDocument()
    expect(screen.getByDisplayValue('From draft')).toBeInTheDocument()
    expect(screen.getByDisplayValue('ravi@acme.test')).toBeInTheDocument()
    expect(screen.getByText('Edit Draft · Q3 update')).toBeInTheDocument()
    expect(screen.getAllByText('Draft pending').length).toBeGreaterThan(0)
  })

  it('shows the not-found state when the supplier is missing', async () => {
    fetchMock.mockImplementation(async () => json(true, {}))
    render(asAdmin(<EditSupplierClient id="s1" draftId="d1" />))
    expect(await screen.findByText('Supplier not found')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to Suppliers' })).toBeInTheDocument()
  })

  it('shows a load failure when a request rejects', async () => {
    fetchMock.mockRejectedValue(new Error('net'))
    render(asAdmin(<EditSupplierClient id="s1" draftId="d1" />))
    expect(await screen.findByText('Failed to load supplier')).toBeInTheDocument()
  })

  it('forces GSTIN upper-case and limits the phone to digits', async () => {
    render(asAdmin(<EditSupplierClient id="s1" draftId="d1" />))
    const gst = await screen.findByLabelText(/GSTIN/)
    fireEvent.change(gst, { target: { value: '29abcde1234f1z5' } })
    expect(gst).toHaveValue('29ABCDE1234F1Z5')
    const phone = screen.getByLabelText('Phone')
    fireEvent.change(phone, { target: { value: '98a76-54321x0' } })
    expect(phone).toHaveValue('9876543210')
  })

  it('looks up the bank from the IFSC on blur', async () => {
    fetchMock.mockImplementation(async (url: string, init?: any) =>
      url === 'https://ifsc.razorpay.com/ICIC0000001' ? json(true, { BANK: 'ICICI Bank' }) : route(url, init))
    render(asAdmin(<EditSupplierClient id="s1" draftId="d1" />))
    const ifsc = await screen.findByLabelText('IFSC Code')
    fireEvent.change(ifsc, { target: { value: 'icic0000001' } })
    fireEvent.blur(ifsc)
    await waitFor(() => expect(screen.getByLabelText('Bank Name')).toHaveValue('ICICI Bank'))
  })

  it('takes a German tax ID in any form and a BIC without the IFSC lookup, and asks for no UPI', async () => {
    region = GERMANY
    render(asAdmin(<EditSupplierClient id="s1" draftId="d1" />))
    const tax = await screen.findByLabelText('Tax ID')
    expect(screen.queryByLabelText(/GSTIN/)).not.toBeInTheDocument()
    expect(tax).toHaveAttribute('maxlength', '20')
    fireEvent.change(tax, { target: { value: 'CHE-123.456.789 MWST' } })
    expect(tax).toHaveValue('CHE-123.456.789 MWST')
    const bic = screen.getByLabelText('BIC / SWIFT')
    fireEvent.change(bic, { target: { value: 'deutdeff500' } })
    fireEvent.blur(bic)
    expect(bic).toHaveValue('DEUTDEFF500')
    expect(fetchMock.mock.calls.some(c => new URL(String(c[0]), 'http://localhost').hostname === 'ifsc.razorpay.com')).toBe(false)
    expect(screen.queryByLabelText('IFSC Code')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('UPI ID')).not.toBeInTheDocument()
  })

  it('loads a German supplier phone whole, with its country code', async () => {
    region = GERMANY
    fetchMock.mockImplementation(async (url: string, init?: any) =>
      url === '/api/admin/suppliers/s1' ? json(true, { supplier: { ...supplier, phone: '+4915123456789' } }) : route(url, init)
    )
    render(asAdmin(<EditSupplierClient id="s1" draftId="d1" />))
    expect(await screen.findByDisplayValue('15123456789')).toBeInTheDocument()
    expect(screen.queryByText('+91')).not.toBeInTheDocument()
  })

  it('loads a German number saved in its national form without the trunk 0', async () => {
    region = GERMANY
    fetchMock.mockImplementation(async (url: string, init?: any) =>
      url === '/api/admin/suppliers/s1' ? json(true, { supplier: { ...supplier, phone: '0151 23456789' } }) : route(url, init)
    )
    render(asAdmin(<EditSupplierClient id="s1" draftId="d1" />))
    expect(await screen.findByDisplayValue('15123456789')).toBeInTheDocument()
  })

  it('autosaves through the draft hook when the form changes after hydrate', async () => {
    render(asAdmin(<EditSupplierClient id="s1" draftId="d1" />))
    fireEvent.change(await screen.findByLabelText(/^Name/), { target: { value: 'Acme Two' } })
    await waitFor(() => expect(autosave.trigger).toHaveBeenCalledWith(expect.objectContaining({ name: 'Acme Two', payment_terms: '45' })))
    expect(autosave.resume).toHaveBeenCalled()
  })

  it('Save as Draft flushes, resnapshots and returns to the list; disabled without a name', async () => {
    render(asAdmin(<EditSupplierClient id="s1" draftId="d1" />))
    const name = await screen.findByLabelText(/^Name/)
    fireEvent.click(screen.getByRole('button', { name: 'Save as Draft' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringContaining('/admin/suppliers?tab=suppliers&active=true')))
    expect(autosave.flush).toHaveBeenCalledWith(expect.objectContaining({ name: 'Acme Supplies' }))
    expect(resnapshot).toHaveBeenCalledWith('d1')
    fireEvent.change(name, { target: { value: '  ' } })
    expect(screen.getByRole('button', { name: /Saving…|Save as Draft/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Update & Publish/ })).toBeDisabled()
  })

  it('toasts the error when saving the draft fails', async () => {
    autosave.flush.mockRejectedValue(new Error('Draft locked'))
    render(asAdmin(<EditSupplierClient id="s1" draftId="d1" />))
    await screen.findByLabelText(/^Name/)
    fireEvent.click(screen.getByRole('button', { name: 'Save as Draft' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Draft locked', 'error'))
    expect(push).not.toHaveBeenCalled()
  })

  it('publishes the draft, closes the session and goes to the list', async () => {
    render(asAdmin(<EditSupplierClient id="s1" draftId="d1" />))
    await screen.findByLabelText(/^Name/)
    fireEvent.click(screen.getByRole('button', { name: /Update & Publish/ }))
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringContaining('/admin/suppliers?tab=suppliers')))
    const [url, init] = fetchMock.mock.calls.find(c => c[1]?.method === 'POST')!
    expect(url).toBe('/api/admin/suppliers/s1/publish?draft=d1')
    expect(init.credentials).toBe('include')
    expect(editSession.save).toHaveBeenCalled()
  })

  it('toasts the API error and marks the lock when publish gets 423', async () => {
    fetchMock.mockImplementation(async (url: string, init?: any) =>
      init?.method === 'POST' ? json(false, { error: 'Held by someone' }, 423) : route(url, init))
    render(asAdmin(<EditSupplierClient id="s1" draftId="d1" />))
    await screen.findByLabelText(/^Name/)
    fireEvent.click(screen.getByRole('button', { name: /Update & Publish/ }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Held by someone', 'error'))
    expect(markLocked).toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
  })

  it('opens the merge dialog on a draft conflict and finishes through it', async () => {
    fetchMock.mockImplementation(async (url: string, init?: any) =>
      init?.method === 'POST' ? json(false, { code: 'DRAFT_CONFLICT', conflicts: [{ field: 'name' }, { field: 'gstin' }] }, 409) : route(url, init))
    render(asAdmin(<EditSupplierClient id="s1" draftId="d1" />))
    await screen.findByLabelText(/^Name/)
    fireEvent.click(screen.getByRole('button', { name: /Update & Publish/ }))
    expect(await screen.findByText('merge:2')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'merge-done' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringContaining('/admin/suppliers?tab=suppliers')))
    expect(editSession.save).toHaveBeenCalled()
  })

  it('discards a pending draft with DELETE and returns to the view page', async () => {
    draftFields = { name: 'Acme Draft' }
    render(asAdmin(<EditSupplierClient id="s1" draftId="d1" />))
    await screen.findByDisplayValue('Acme Draft')
    fireEvent.click(screen.getByRole('button', { name: 'Discard draft' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringContaining('/admin/suppliers/s1/view')))
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/suppliers/s1/draft?draft=d1', { method: 'DELETE', credentials: 'include' })
  })

  it('keeps the page and toasts when the discard request fails', async () => {
    draftFields = { name: 'Acme Draft' }
    fetchMock.mockImplementation(async (url: string, init?: any) =>
      init?.method === 'DELETE' ? json(false, { error: 'Cannot discard' }, 500) : route(url, init))
    render(asAdmin(<EditSupplierClient id="s1" draftId="d1" />))
    await screen.findByDisplayValue('Acme Draft')
    fireEvent.click(screen.getByRole('button', { name: 'Discard draft' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Cannot discard', 'error'))
    expect(push).not.toHaveBeenCalled()
  })

  it('cancel asks to confirm, rolls the session back and returns to the view', async () => {
    render(asAdmin(<EditSupplierClient id="s1" draftId="d1" />))
    await screen.findByLabelText(/^Name/)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes?' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringContaining('/admin/suppliers/s1/view')))
    expect(editSession.cancel).toHaveBeenCalled()
  })

  it('shows Cancel as a plain link to the list without an edit session', async () => {
    editSession.sessionId = null
    render(asAdmin(<EditSupplierClient id="s1" draftId="d1" />))
    await screen.findByLabelText(/^Name/)
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', expect.stringContaining('/admin/suppliers?tab=suppliers'))
  })

  it('renders the notice and a read-only form when another admin holds the draft', async () => {
    Object.assign(lockState, { isMine: false, readOnly: true, lock: { ownerId: 'a2', ownerName: 'Priya', lastActiveAt: new Date().toISOString() } })
    render(asAdmin(<EditSupplierClient id="s1" draftId="d1" notice={<p>Live changed since you started</p>} />))
    expect(await screen.findByText('Live changed since you started')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save as Draft' })).not.toBeInTheDocument()
    expect(screen.getByText(/Read-only\./)).toBeInTheDocument()
  })

  describe('Products tab', () => {
    const api = '/api/admin/suppliers/s1/products'
    const row = (name: string) => screen.findByRole('row', { name: new RegExp(name) })
    const sent = (method: string) => fetchMock.mock.calls.filter(c => c[1]?.method === method)

    it('stands beside the details with its count, and the form keeps what was typed while it is open', async () => {
      const page = () => asAdmin(<EditSupplierClient id="s1" draftId="d1" productCount={4} />)
      const { rerender } = render(page())
      fireEvent.change(await screen.findByLabelText(/^Name/), { target: { value: 'Acme Two' } })
      expect(screen.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true')
      expect(screen.getByRole('tab', { name: 'Products (4)' })).toHaveAttribute('href', '/admin/suppliers/s1/edit?draft=d1&tab=products')
      sp = new URLSearchParams('draft=d1&tab=products')
      rerender(page())
      const drill = await row('Cordless drill')
      expect(screen.queryByLabelText(/^Name/)).not.toBeInTheDocument()
      fireEvent.click(within(drill).getByRole('button', { name: 'Remove' }))
      expect(await screen.findByRole('tab', { name: 'Products (3)' })).toHaveAttribute('aria-selected', 'true')
      sp = new URLSearchParams('draft=d1')
      rerender(page())
      expect(screen.getByLabelText(/^Name/)).toHaveValue('Acme Two')
    })

    it('lists the last price and how each product got there, a page at a time and by search', async () => {
      onList = [
        listed(),
        listed({ product_id: 'p2', variant_id: 'v8', product_name: 'Hex bolt', variant_name: 'M8', origin: 'added', last_bought_price: null, last_bought_on: null, live: false }),
        ...Array.from({ length: 10 }, (_, i) => listed({ product_id: `n${i}`, product_name: `Nail ${i}`, origin: 'price_list' })),
      ]
      render(asAdmin(<SupplierProductsTab supplierId="s1" canWrite onCount={vi.fn()} />))
      const drill = await row('Cordless drill')
      for (const text of ['₹900.00', '14 Oct 2026 · ex-GST', 'Bought before', 'DR-18']) expect(drill).toHaveTextContent(text)
      expect(within(drill).getByRole('link', { name: 'Cordless drill' })).toHaveAttribute('href', '/admin/products/p1')
      const bolt = await row('Hex bolt')
      for (const text of ['M8', 'Not bought yet', 'Added', 'Inactive']) expect(bolt).toHaveTextContent(text)
      expect(await row('Nail 0')).toHaveTextContent('Price list')
      expect(screen.queryByText('Nail 9')).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
      expect(await row('Nail 9')).toBeInTheDocument()
      expect(screen.queryByText('Cordless drill')).not.toBeInTheDocument()
      const search = screen.getByLabelText('Search product, SKU or supplier code')
      fireEvent.change(search, { target: { value: ' bolt ' } })
      expect(await row('Hex bolt')).toBeInTheDocument()
      expect(fetchMock.mock.calls.map(c => c[0])).toEqual(['page=1&limit=10&q=', 'page=2&limit=10&q=', 'page=1&limit=10&q=bolt'].map(q => `${api}?${q}`))
      fireEvent.change(search, { target: { value: 'saw' } })
      expect(await screen.findByText('No product of this supplier matches your search')).toBeInTheDocument()
    })

    it('takes an option off the list only after a yes', async () => {
      onList = [listed(), listed({ product_id: 'p2', variant_id: 'v8', product_name: 'Hex bolt', variant_name: 'M8' })]
      const onCount = vi.fn()
      render(asAdmin(<SupplierProductsTab supplierId="s1" canWrite onCount={onCount} />))
      confirm.mockResolvedValueOnce(false)
      const remove = async () => fireEvent.click(within(await row('Hex bolt')).getByRole('button', { name: 'Remove' }))
      await remove()
      await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Take this product off the list?', message: expect.stringContaining('Hex bolt / M8'), variant: 'danger' })))
      expect(sent('DELETE')).toHaveLength(0)
      await remove()
      await waitFor(() => expect(showToast).toHaveBeenCalledWith('Taken off the list', 'success'))
      expect(sent('DELETE').map(c => c[0])).toEqual([`${api}?product_id=p2&variant_id=v8`])
      expect(onCount).toHaveBeenCalledWith(-1)
      await waitFor(() => expect(screen.queryByText('Hex bolt')).not.toBeInTheDocument())
      expect(await row('Cordless drill')).toBeInTheDocument()
    })

    it('says how products get on an empty list and adds the first from there', async () => {
      onList = []
      toPick = [pickable({ product_id: 'p3', product_name: 'Washer' })]
      const onCount = vi.fn()
      render(asAdmin(<SupplierProductsTab supplierId="s1" canWrite onCount={onCount} />))
      expect(await screen.findByText('No products yet')).toBeInTheDocument()
      fireEvent.click(screen.getAllByRole('button', { name: 'Add products' }).at(-1)!)
      const dialog = await screen.findByRole('dialog', { name: 'Add products' })
      fireEvent.click(await within(dialog).findByRole('checkbox', { name: /Washer/ }))
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add 1 product' }))
      expect(await row('Washer')).toHaveTextContent('Added')
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(onCount).toHaveBeenCalledWith(1)
    })

    it('adds several products at once, ticked across searches, but none that is on the list already', async () => {
      toPick = [
        pickable({ product_id: 'p1', product_name: 'Cordless drill', listed: true }),
        pickable({ product_id: 'p2', variant_id: 'v8', product_name: 'Hex bolt', variant_name: 'M8' }),
        pickable({ product_id: 'p3', sub_variant_id: 's1', product_name: 'Washer', variant_name: 'Steel', sub_variant_name: 'Large' }),
      ]
      const onAdded = vi.fn()
      render(asAdmin(<AddProductsDialog supplierId="s1" onClose={vi.fn()} onAdded={onAdded} />))
      const drill = await screen.findByRole('checkbox', { name: /Cordless drill/ })
      expect(drill).toBeDisabled()
      expect(drill.closest('li')).toHaveTextContent('On the list')
      expect(screen.getByRole('button', { name: 'Add products' })).toBeDisabled()
      fireEvent.click(screen.getByRole('checkbox', { name: 'Select all loaded rows' }))
      expect(screen.getByRole('button', { name: 'Add 2 products' })).toBeEnabled()
      fireEvent.click(screen.getByRole('checkbox', { name: /Washer/ }))
      expect(screen.getByRole('button', { name: 'Add 1 product' })).toBeEnabled()
      fireEvent.change(screen.getByLabelText('Search by name, brand or SKU'), { target: { value: 'wash' } })
      await waitFor(() => expect(screen.queryByText('Hex bolt')).not.toBeInTheDocument())
      const washer = await screen.findByRole('checkbox', { name: /Washer/ })
      expect(washer.closest('li')).toHaveTextContent('Steel / Large')
      fireEvent.click(washer)
      refusal = 'Not now'
      fireEvent.click(screen.getByRole('button', { name: 'Add 2 products' }))
      await waitFor(() => expect(showToast).toHaveBeenCalledWith('Not now', 'error'))
      expect(onAdded).not.toHaveBeenCalled()
      refusal = null
      fireEvent.click(await screen.findByRole('button', { name: 'Add 2 products' }))
      await waitFor(() => expect(onAdded).toHaveBeenCalledWith(2))
      expect(showToast).toHaveBeenLastCalledWith('2 products added to the list', 'success')
      expect(JSON.parse(sent('POST')[1][1].body)).toEqual({
        items: [
          { product_id: 'p2', variant_id: 'v8', sub_variant_id: null },
          { product_id: 'p3', variant_id: null, sub_variant_id: 's1' },
        ],
      })
    })

    it('only shows the list to a member who may not change it', async () => {
      sp = new URLSearchParams('tab=products')
      render(asMember(<EditSupplierClient id="s1" draftId="d1" productCount={1} />, ['inventory:read']))
      expect(await row('Cordless drill')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Add products' })).not.toBeInTheDocument()
      cleanup()
      toPick = [pickable({ product_id: 'p3', product_name: 'Washer' })]
      render(asMember(<AddProductsDialog supplierId="s1" onClose={vi.fn()} onAdded={vi.fn()} />, ['inventory:read']))
      fireEvent.click(await screen.findByRole('checkbox', { name: /Washer/ }))
      expect(screen.getByRole('button', { name: 'Add 1 product' })).toBeDisabled()
    })

    it("names a product's option and the supplier's own code, as a link only where asked", () => {
      const { rerender } = render(<ProductCell p={listed({ variant_name: 'Red', sub_variant_name: 'Large', supplier_sku: 'AC-7' })} />)
      expect(screen.getByText('Red / Large')).toBeInTheDocument()
      expect(screen.getByText('Supplier code AC-7')).toBeInTheDocument()
      expect(screen.queryByRole('link')).not.toBeInTheDocument()
      rerender(<ProductCell p={listed()} link />)
      expect(screen.getByRole('link', { name: 'Cordless drill' })).toBeInTheDocument()
    })
  })
})
