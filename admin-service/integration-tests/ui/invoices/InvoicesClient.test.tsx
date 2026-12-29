import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { asAdmin, asMember } from '../_support'

const push = vi.fn()
const back = vi.fn()
const replace = vi.fn()
let sp = new URLSearchParams()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, back, replace }),
  usePathname: () => '/admin/invoices',
  useSearchParams: () => sp,
}))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
const confirm = vi.fn()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
vi.mock('@/hooks/useDraftLock', async orig => ({
  ...(await orig<any>()),
  useDraftLock: () => ({ lock: null, loaded: true, isMine: false, claimable: true, readOnly: false, closed: false, viewers: [], busy: false, unsaved: null, discard: vi.fn(), markLocked: vi.fn() }),
}))
vi.mock('@/components/ui/HoverCard', () => ({ default: ({ trigger }: any) => <>{trigger}</> }))
vi.mock('@/components/ui/DatePicker', () => ({ default: ({ value }: any) => <input aria-label="date" value={value} readOnly /> }))
vi.mock('@/components/admin/kit/list-filters', async orig => ({ ...(await orig<any>()), ListFilters: ({ entity }: any) => <div>filters:{entity}</div> }))
vi.mock('@/components/admin/LineItemsSection', async orig => ({
  ...(await orig<any>()),
  default: ({ items, onChange, taxState, extras }: any) => (
    <div>
      line-items-section<i>{`rate:${items[0]?.gst_rate} state:${taxState}`}</i>
      <b>{items.map((i: any) => `${i.quantity} ${i.buy_unit} at ${i.unit_price}/${i.mrp} less ${i.discount_pct}%`).join(', ')}</b>
      {extras && <u>{Object.values(extras).join(' ')}</u>}
      <button type="button" onClick={() => onChange([{ ...items[0], product_name: 'Drill', unit_price: '1180', quantity: 2, gst_rate: 18, inventory_quantity: null }])}>fill-line</button>
      {/* A catalogue line whose price was typed, its MRP moved with it as the form does, beside one nobody touched. */}
      <button type="button" onClick={() => onChange([{ ...items[0], product_id: 'p1', product_name: 'Drill', unit_price: '1500', mrp: 1500, quantity: 1, gst_rate: 18, inventory_quantity: null }, { ...items[0], id: 'line-2', product_id: 'p2', product_name: 'Saw', unit_price: 590, mrp: 590, quantity: 1, gst_rate: 18, inventory_quantity: null }])}>fill-typed</button>
    </div>
  ),
}))
vi.mock('@/components/admin/BatchPickerModal', () => ({
  default: ({ items, onConfirm, onCancel }: any) => (
    <div>
      batch-picker:{items.length}
      <button onClick={() => onConfirm([{ order_item_id: 'oi1', batch_id: 'b1', qty: 2 }])}>confirm-batch</button>
      <button onClick={onCancel}>cancel-batch</button>
    </div>
  ),
}))
vi.mock('@/components/admin/SerialEntryModal', () => ({
  default: () => <div>serial-modal</div>,
  SerialPicker: () => null,
}))
vi.mock('@/components/admin/RowActions', () => ({
  default: ({ actions }: any) => (
    <div>
      {actions.filter((a: any) => !a.hidden).map((a: any) => (
        <button key={a.key} onClick={() => a.onSelect?.()}>{a.label}</button>
      ))}
    </div>
  ),
}))
vi.mock('@admin/app/(admin)/admin/invoices/_components/InvoicesMobileList', () => ({ default: () => <div>mobile-list</div> }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import InvoicesClient from '@admin/app/(admin)/admin/invoices/InvoicesClient'

const inv = (over: Record<string, unknown> = {}) => ({
  id: 'i1', order_number: 'ORD-1', invoice_number: 'INV-100', invoice_date: '2026-02-01', customer_name: 'Asha Rao', customer_phone: '9999999999',
  customer_email: 'asha@x.test', total_amount: '1180', taxable_amount: '1000', cgst_amount: '90', sgst_amount: '90', igst_amount: '0', payment_status: 'paid',
  status: 'confirmed', source: 'offline', buyer_gstin: '29AAAAA0000A1Z5', irn: null, irn_status: null, eway_bill_no: null, pdf_url: null, ...over,
})
const draft = (over: Record<string, unknown> = {}) => ({
  id: 'd1', order_number: 'ORD-D1', customer_name: 'Draft Cust', customer_phone: '8888888888', total_amount: '500', source: 'offline', created_at: '2026-02-03',
  total_items: 3, short_items: 0, out_of_stock_items: 0, ...over,
})
const json = (ok: boolean, body: unknown = {}, status = ok ? 200 : 500) => ({ ok, status, json: async () => body })
const fetchMock = vi.fn()
// The page's own requests, without the saved card layouts its list's KPI cards ask for.
const listCalls = () => fetchMock.mock.calls.map(c => String(c[0])).filter(u => !u.includes('/analytics/layouts'))
let invoices: any[]
let drafts: any[]
let batchAvail: any

describe('InvoicesClient', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sp = new URLSearchParams()
    region = undefined
    vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} })
    invoices = [inv(), inv({ id: 'i2', invoice_number: 'INV-101', customer_name: 'Beta', source: 'online', payment_status: 'unpaid', customer_email: '', irn: 'IRN1', irn_status: 'generated' }),
      inv({ id: 'i3', invoice_number: 'INV-102', status: 'cancelled', customer_name: 'Gamma' })]
    drafts = [draft(), draft({ id: 'd2', order_number: 'AMD-9', source: 'offline', total_items: 2, short_items: 1, out_of_stock_items: 1 })]
    batchAvail = { items: [], serialized_items: [] }
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (url.startsWith('/api/admin/invoices?')) return json(true, { invoices, total: invoices.length })
      if (url === '/api/admin/invoices/drafts' && !init?.method) return json(true, { drafts })
      if (url.startsWith('/api/admin/inventory/batches/available')) return json(true, batchAvail)
      return json(true, {})
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('lists invoices with number, customer, amount, payment, source, IRN and cancelled badges', async () => {
    render(asAdmin(<InvoicesClient canWrite />))
    expect(screen.getByText('filters:invoices')).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'INV-100' })).toHaveAttribute('href', expect.stringContaining('/admin/invoices/i1/view'))
    expect(listCalls()[0]).toContain('/api/admin/invoices?page=1')
    expect(screen.getByText('Asha Rao')).toBeInTheDocument()
    expect(screen.getAllByText('₹1,180.00').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Taxable ₹1,000.00', { exact: false }).length).toBeGreaterThan(0)
    expect(screen.getAllByText('IRN').length).toBeGreaterThan(1)
    expect(screen.getByText('Cancelled')).toBeInTheDocument()
  })

  it('on a phone lists the invoices as cards instead of the table', async () => {
    const real = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as any
    try {
      render(asAdmin(<InvoicesClient canWrite />))
      expect(await screen.findByText('mobile-list')).toBeInTheDocument()
      expect(screen.queryByRole('table')).not.toBeInTheDocument()
    } finally {
      window.matchMedia = real
    }
  })

  it("opens a taxed draft abroad at its typed prices: the rate of the store's own tax stays out of the lines", async () => {
    const saved = { items: [{ id: 'l1', product_name: 'Bench', quantity: '1', unit_price: '119', gst_rate: '19' }], order: { customer_name: 'Anna', shipping_address: { state: 'Texas' } } }
    const lists = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url: string, init?: any) => (url === '/api/admin/orders/i1?names=stored' ? json(true, saved) : lists(url, init)))
    sp = new URLSearchParams('view=edit&edit=i1')
    const { unmount } = render(asAdmin(<InvoicesClient canWrite />))
    expect(await screen.findByText(/rate:19/)).toBeInTheDocument()
    unmount()
    region = { country: 'US', currency: 'USD', timeZone: 'America/New_York', taxRegime: 'simple', pricesIncludeTax: false, fyStartMonth: 1, isIndia: false }
    render(asAdmin(<InvoicesClient canWrite />))
    expect(await screen.findByText(/rate:0 state:Texas/)).toBeInTheDocument()
  })

  it('opens a saved line at the price and discount that give its total, with what the order adds beside the lines', async () => {
    const line = { id: 'l1', product_id: 'p1', product_name: 'Drill', quantity: '2.000', gst_rate: '18.00', buy_unit: 'box', mrp: '500.00' }
    const saved = {
      // A quotation's line, whose discount stands beside it, and a pack of 5 the shop sold below its MRP.
      items: [{ ...line, unit_price: '450.00', discount_pct: '10', total_price: '900.00' }, { ...line, id: 'l2', unit_price: '2000.00', discount_pct: '0', total_price: '4000.00', sold_unit_factor: '5.000000' }],
      order: { customer_name: 'Biz', currency: 'INR', discount_amount: '50.00', business_discount_amount: '130.00', shipping_amount: '60.00', cod_fee_amount: null, addons_amount: '236.00' },
    }
    const lists = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url: string, init?: any) => (url.startsWith('/api/admin/orders/i1') ? json(true, saved) : lists(url, init)))
    sp = new URLSearchParams('view=edit&edit=i1')
    render(asAdmin(<InvoicesClient canWrite />))
    expect(await screen.findByText('2 box at 500/500 less 10%, 2 box at 500/500 less 20%')).toBeInTheDocument()
    expect(screen.getByText('50 130 60 0 236')).toBeInTheDocument()
  })

  it('opens an issued invoice as one, also from its address: only a draft can be saved as a draft', async () => {
    const lists = fetchMock.getMockImplementation()!
    const open = async (order: object, publish: object = {}) => {
      fetchMock.mockImplementation(async (url: string, init?: any) => {
        if (url.endsWith('/publish')) return json(true, publish)
        return url.startsWith('/api/admin/orders/i1') ? json(true, { order: { customer_name: 'Biz', ...order }, items: [] }) : lists(url, init)
      })
      sp = new URLSearchParams('view=edit&edit=i1')
      return render(asAdmin(<InvoicesClient canWrite />))
    }
    const issued = await open({ status: 'confirmed' })
    expect(await screen.findByRole('button', { name: 'Save Changes' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save as Draft' })).not.toBeInTheDocument()
    issued.unmount()
    const saved = await open({ status: 'draft' })
    expect(await screen.findByRole('button', { name: 'Save as Draft' })).toBeInTheDocument()
    saved.unmount()
    // The published amendment's draft is gone: on to the invoice it corrected.
    await open({ status: 'draft', order_number: 'AMD-9', amends: { invoice_number: 'INV-77', invoice_date: '2026-02-01T00:00:00Z' } }, { success: true, orderId: 'orig-1' })
    expect((await screen.findByText('INV-77')).parentElement).toHaveTextContent('This draft corrects invoice INV-77.')
    expect(screen.getByLabelText('date')).toHaveValue('2026-02-01')
    fireEvent.click(await screen.findByText('fill-line'))
    fireEvent.click(screen.getByRole('button', { name: 'Publish Amendment' }))
    await waitFor(() => expect(replace).toHaveBeenCalledWith(expect.stringContaining('/admin/invoices/orig-1/view')))
    expect(back).not.toHaveBeenCalled()
  })

  it('opens a paid invoice with the way it was paid, one the form does not offer too', async () => {
    const lists = fetchMock.getMockImplementation()!
    const picked = async (order: object, way: string | RegExp) => {
      fetchMock.mockImplementation(async (url: string, init?: any) =>
        url.startsWith('/api/admin/orders/i1') ? json(true, { order: { customer_name: 'Biz', status: 'delivered', ...order }, items: [] }) : lists(url, init)
      )
      sp = new URLSearchParams('view=edit&edit=i1')
      const page = render(asAdmin(<InvoicesClient canWrite />))
      await screen.findByDisplayValue('Biz')
      expect(page.container.ownerDocument.querySelector('input[name="paymentMode"]:checked')?.closest('label')).toHaveTextContent(way)
      page.unmount()
    }
    await picked({ payment_status: 'paid', paid_via: 'bank_transfer' }, 'Bank Transfer')
    await picked({ payment_status: 'paid', paid_via: 'upi' }, 'UPI')
    // Its QR is paid: the QR choice would ask for the money again.
    await picked({ payment_status: 'paid', payment_mode: 'upi_qr', paid_via: 'upi_qr' }, /^UPI$/)
    await picked({ payment_status: 'paid', payment_mode: 'cash' }, 'Cash')
    await picked({ payment_status: 'unpaid' }, 'Credit')
  })

  it('an offline invoice registered for e-invoicing offers no Edit', async () => {
    invoices = [inv({ irn: 'IRN1', irn_status: 'generated' })]
    render(asAdmin(<InvoicesClient canWrite />))
    await screen.findByRole('link', { name: 'INV-100' })
    expect(screen.queryByRole('button', { name: 'Edit Invoice' })).not.toBeInTheDocument()
  })

  it('shows the empty state when no invoice matches', async () => {
    invoices = []
    render(asAdmin(<InvoicesClient canWrite />))
    expect(await screen.findByText('No invoices found.')).toBeInTheDocument()
  })

  it('clicking a row opens the detail dialog and Escape closes it', async () => {
    render(asAdmin(<InvoicesClient canWrite />))
    fireEvent.click(await screen.findByText('Asha Rao'))
    expect(await screen.findByText('Taxable')).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByText('Taxable', { selector: 'dt, span, div' })).not.toBeInTheDocument())
  })

  it('offers edit and cancel only for live offline invoices; cancel posts and reloads', async () => {
    render(asAdmin(<InvoicesClient canWrite />))
    await screen.findByRole('link', { name: 'INV-100' })
    expect(screen.getAllByRole('button', { name: 'Edit Invoice' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Cancel Invoice' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Invoice' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Invoice INV-100 cancelled', 'success'))
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/orders/i1/cancel', { method: 'POST', credentials: 'include' })
    await waitFor(() => expect(fetchMock.mock.calls.filter(c => String(c[0]).startsWith('/api/admin/invoices?')).length).toBe(2))
  })

  it('toasts the server error when cancelling fails', async () => {
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (url.startsWith('/api/admin/invoices?')) return json(true, { invoices, total: 3 })
      if (init?.method === 'POST') return json(false, { error: 'Already shipped' }, 400)
      return json(true, {})
    })
    render(asAdmin(<InvoicesClient canWrite />))
    await screen.findByRole('link', { name: 'INV-100' })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Invoice' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Already shipped', 'error'))
  })

  it('emails the invoice to the customer only when an email exists', async () => {
    render(asAdmin(<InvoicesClient canWrite />))
    await screen.findByRole('link', { name: 'INV-100' })
    expect(screen.getAllByRole('button', { name: /Send email to/ })).toHaveLength(2)
    fireEvent.click(screen.getAllByRole('button', { name: 'Send email to asha@x.test' })[0])
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Email sent successfully', 'success'))
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/invoices/i1/resend-email', { method: 'POST', credentials: 'include' })
  })

  it('cash sales link to the cash-sale page and offer a receipt instead', async () => {
    invoices = [inv({ id: 'c1', invoice_number: 'CS-1', source: 'cash_sale' })]
    render(asAdmin(<InvoicesClient canWrite />))
    expect(await screen.findByRole('link', { name: 'CS-1' })).toHaveAttribute('href', expect.stringContaining('/admin/cash-sale/c1/view'))
    expect(screen.getByRole('button', { name: 'Download Receipt PDF' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel Invoice' })).not.toBeInTheDocument()
  })

  it('opens the offline editor from the row action by pushing view=edit', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.startsWith('/api/admin/invoices?')) return json(true, { invoices, total: 3 })
      if (url === '/api/admin/orders/i1') return json(true, { order: {}, items: [] })
      return json(true, {})
    })
    render(asAdmin(<InvoicesClient canWrite />))
    await screen.findByRole('link', { name: 'INV-100' })
    fireEvent.click(screen.getByRole('button', { name: 'Edit Invoice' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringContaining('view=edit&edit=i1'), { scroll: false }))
  })

  it('shows the new-invoice form for ?view=create', async () => {
    sp = new URLSearchParams('view=create')
    render(asAdmin(<InvoicesClient canWrite />))
    expect(await screen.findByText('New Offline Invoice')).toBeInTheDocument()
    expect(screen.getByText('line-items-section')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create Invoice' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save as Draft' })).toBeInTheDocument()
  })

  it('UPI QR shows a "Show payment QR" action that opens the QR and creates no invoice', async () => {
    sp = new URLSearchParams('view=create')
    const intent = { intentId: 'pi_1', qrImageUrl: 'https://cdn.test/qr.png', amount: 2360, expiresAt: new Date(Date.now() + 600_000).toISOString() }
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (url.startsWith('/api/admin/invoices?')) return json(true, { invoices, total: invoices.length })
      if (url === '/api/admin/invoices/drafts' && !init?.method) return json(true, { drafts })
      if (url === '/api/admin/payments/qr-intents' && init?.method === 'POST') return json(true, intent)
      if (url === '/api/admin/payments/qr-intents/pi_1') return json(true, { status: 'pending' })
      return json(true, {})
    })
    render(asAdmin(<InvoicesClient canWrite />))
    await screen.findByText('New Offline Invoice')
    const fill = (label: RegExp, v: string) => fireEvent.change(screen.getByText(label).closest('div')!.querySelector('input')!, { target: { value: v } })
    fill(/^Name/, 'Asha Rao')
    fill(/^Phone/, '9999999999')
    fill(/^Address Line 1/, '1 MG Road')
    fill(/^City/, 'Bengaluru')
    fireEvent.click(screen.getByText('fill-line'))
    fireEvent.click(screen.getByLabelText(/UPI \(QR Scan\)/))
    fireEvent.click(screen.getByRole('button', { name: 'Show payment QR' }))
    expect(await screen.findByAltText('UPI QR code')).toBeInTheDocument()
    const post = fetchMock.mock.calls.find(c => c[0] === '/api/admin/payments/qr-intents')!
    const body = JSON.parse(post[1].body)
    expect(body.kind).toBe('invoice')
    expect(body.payload).toMatchObject({ customerName: 'Asha Rao', paymentMode: 'upi_qr' })
    expect(fetchMock.mock.calls.some(c => c[0] === '/api/admin/orders/create')).toBe(false)
  })

  it('a catalogue line goes on the invoice at the price typed on it, and one nobody touched at its MRP', async () => {
    sp = new URLSearchParams('view=create')
    render(asAdmin(<InvoicesClient canWrite />))
    await screen.findByText('New Offline Invoice')
    const fill = (label: RegExp, v: string) => fireEvent.change(screen.getByText(label).closest('div')!.querySelector('input')!, { target: { value: v } })
    fill(/^Name/, 'Asha Rao')
    fill(/^Phone/, '9999999999')
    fill(/^Address Line 1/, '1 MG Road')
    fill(/^City/, 'Bengaluru')
    fireEvent.click(screen.getByText('fill-typed'))
    fireEvent.click(screen.getByRole('button', { name: 'Create Invoice' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[0] === '/api/admin/orders/create')).toBe(true))
    const post = fetchMock.mock.calls.find(c => c[0] === '/api/admin/orders/create')!
    expect(JSON.parse(post[1].body).items.map((i: any) => i.unit_price)).toEqual([1500, 590])
  })

  it('sends the account picked from the search, the buyer’s where the bill goes to somebody else', async () => {
    sp = new URLSearchParams('view=create')
    const found = (id: string, name: string) => ({ id, full_name: name, email: `${id}@x.test`, phone: '+919000000083', address_line1: '1 MG Road', city: 'Bengaluru', state: 'Karnataka', postal_code: '560001', country: 'France', country_code: 'FR' })
    const lists = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url: string, init?: any) =>
      url === '/api/admin/customers/search?q=Asha' ? json(true, { results: [found('u1', 'Asha Rao')] })
      : url === '/api/admin/customers/search?q=Acme' ? json(true, { results: [found('u2', 'Acme Traders')] })
      : lists(url, init))
    render(asAdmin(<InvoicesClient canWrite />))
    await screen.findByText('New Offline Invoice')
    const pick = async (placeholder: RegExp, q: string, name: string) => {
      fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value: q } })
      fireEvent.click(await screen.findByRole('button', { name: new RegExp(name) }))
    }
    const create = async (n: number) => {
      fireEvent.click(screen.getByRole('button', { name: 'Create Invoice' }))
      const made = () => fetchMock.mock.calls.filter(c => c[0] === '/api/admin/orders/create')
      await waitFor(() => expect(made()).toHaveLength(n))
      return JSON.parse(made().at(-1)![1].body)
    }
    await pick(/^Search existing customer/, 'Asha', 'Asha Rao')
    fireEvent.click(screen.getByText('fill-line'))
    // The server refuses this one, so the form stays as it is.
    const answers = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url: string, init?: any) => (url === '/api/admin/orders/create' ? json(false, { error: 'No' }, 400) : answers(url, init)))
    expect(await create(1)).toMatchObject({ customerId: 'u1', customerName: 'Asha Rao', customerPhone: '9000000083' })
    fireEvent.click(screen.getByText('Same as consignee').parentElement!.querySelector('button')!)
    await pick(/^Search buyer/, 'Acme', 'Acme Traders')
    const billed = await create(2)
    expect(billed).toMatchObject({ customerId: 'u2', billTo: { name: 'Acme Traders' } })
    // An Indian invoice asks for no country and sends none.
    expect(screen.queryByText('Country')).not.toBeInTheDocument()
    expect([billed, billed.billTo].filter(x => 'country' in x)).toEqual([])
  })

  it('hides the create form actions without write access', async () => {
    sp = new URLSearchParams('view=create')
    render(asMember(<InvoicesClient canWrite={false} />, ['invoices:read']))
    expect(await screen.findByText('New Offline Invoice')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create Invoice' })).not.toBeInTheDocument()
  })

  describe('a German store', () => {
    beforeEach(() => { region = GERMANY })

    it('lists totals in euros, with no taxable line', async () => {
      render(asAdmin(<InvoicesClient canWrite />))
      await screen.findByRole('link', { name: 'INV-100' })
      expect(screen.queryByText('₹1,180.00')).not.toBeInTheDocument()
      expect(screen.getAllByText(/€/).length).toBeGreaterThan(0)
      expect(screen.queryByText(/Taxable/)).not.toBeInTheDocument()
    })

    it("has no column for India's e-invoice number, not while the list loads either", async () => {
      render(asAdmin(<InvoicesClient canWrite />))
      expect(screen.getAllByText('Source').length).toBeGreaterThan(0)
      expect(screen.queryAllByText('IRN').length).toBe(0)
      const row = (await screen.findByRole('link', { name: 'INV-100' })).closest('tr')!
      expect(screen.queryAllByText('IRN').length).toBe(0)
      expect(row.cells).toHaveLength(screen.getAllByRole('columnheader').length)
    })

    it('the new invoice takes cash, card or credit and a tax ID, and posts card', async () => {
      sp = new URLSearchParams('view=create')
      render(asAdmin(<InvoicesClient canWrite />))
      await screen.findByText('New Offline Invoice')
      expect(screen.queryByLabelText(/^UPI/)).not.toBeInTheDocument()
      expect(screen.getByLabelText(/^Cash/)).toBeInTheDocument()
      expect(screen.getByLabelText(/^Credit/)).toBeInTheDocument()
      expect(screen.queryByText('GSTIN')).not.toBeInTheDocument()
      expect(screen.getAllByText('Tax ID').length).toBeGreaterThan(0)
      expect(screen.queryByText('+91')).not.toBeInTheDocument()
      const fill = (label: RegExp, v: string) => fireEvent.change(screen.getByText(label).closest('div')!.querySelector('input')!, { target: { value: v } })
      fill(/^Name/, 'Lena Graf')
      fill(/^Phone/, '+49 30 1234567')
      fill(/^Address Line 1/, 'Unter den Linden 1')
      fill(/^City/, 'Berlin')
      fireEvent.click(screen.getByText('fill-line'))
      fireEvent.click(screen.getByLabelText(/^Card/))
      fireEvent.click(screen.getByRole('button', { name: 'Create Invoice' }))
      await waitFor(() => expect(fetchMock.mock.calls.some(c => c[0] === '/api/admin/orders/create')).toBe(true))
      const post = fetchMock.mock.calls.find(c => c[0] === '/api/admin/orders/create')!
      expect(JSON.parse(post[1].body)).toMatchObject({ customerName: 'Lena Graf', paymentMode: 'card', customerPhone: '+49301234567' })
      expect(fetchMock.mock.calls.some(c => c[0] === '/api/admin/payments/qr-intents')).toBe(false)
    })

    const countries = () => screen.getAllByText('Country').map(l => l.closest('div')!.querySelector('button')!)
    const phones = () => screen.getAllByRole('combobox', { name: 'Country code' })
    const choose = (select: HTMLElement, name: string) => {
      fireEvent.click(select)
      fireEvent.click(screen.getByRole('option', { name }))
    }

    it('each address has a country, the store’s until another is chosen or comes with the customer; labels, phone and the request follow it', async () => {
      sp = new URLSearchParams('view=create')
      const marie = { id: 'u3', full_name: 'Marie Martin', email: 'marie@x.test', phone: '+33612345678', address_line1: '12 Rue Exemple', city: 'Paris', state: '', postal_code: '75001', country: 'France', country_code: 'FR' }
      const lists = fetchMock.getMockImplementation()!
      fetchMock.mockImplementation(async (url: string, init?: any) =>
        url === '/api/admin/customers/search?q=Marie' ? json(true, { results: [marie] })
        : url === '/api/admin/orders/create' ? json(false, { error: 'No' }, 400)
        : lists(url, init))
      render(asAdmin(<InvoicesClient canWrite />))
      await screen.findByText('New Offline Invoice')
      expect([countries()[0].textContent, phones()[0].textContent]).toEqual(['Germany', 'Germany +49'])

      choose(countries()[0], 'United States')
      expect(phones()[0]).toHaveTextContent('United States +1')
      expect(screen.getByText('State')).toBeInTheDocument()
      expect(screen.getByText('ZIP code')).toBeInTheDocument()

      fireEvent.change(screen.getByPlaceholderText(/^Search existing customer/), { target: { value: 'Marie' } })
      fireEvent.click(await screen.findByRole('button', { name: /Marie Martin/ }))
      expect([countries()[0].textContent, phones()[0].textContent]).toEqual(['France', 'France +33'])
      expect(screen.getByText('Postal code')).toBeInTheDocument()
      // A number already there keeps its own country.
      choose(countries()[0], 'Belgium')
      expect(phones()[0]).toHaveTextContent('France +33')

      fireEvent.click(screen.getByText('Same as consignee').parentElement!.querySelector('button')!)
      expect(countries().map(b => b.textContent)).toEqual(['Belgium', 'Germany'])
      choose(countries()[1], 'Austria')
      expect(phones()[1]).toHaveTextContent('Austria +43')
      fireEvent.click(screen.getByText('fill-line'))
      fireEvent.click(screen.getByRole('button', { name: 'Create Invoice' }))
      const sent = () => fetchMock.mock.calls.find(c => c[0] === '/api/admin/orders/create')
      await waitFor(() => expect(sent()).toBeTruthy())
      expect(JSON.parse(sent()![1].body)).toMatchObject({ customerPhone: '+33612345678', city: 'Paris', country: 'BE', billTo: { country: 'AT' } })
    })

    it('opens a draft with the countries it was saved with, and saves them again', async () => {
      const at = { full_name: 'Marie Martin', phone: '+33612345678', address_line1: '12 Rue Exemple', city: 'Paris', postal_code: '75001', country: 'France', country_code: 'FR' }
      const order = { status: 'draft', order_number: 'DFT-1', customer_name: 'Wiener Handel', customer_phone: '+4366412345678', shipping_address: at, billing_address: { ...at, full_name: 'Wiener Handel', phone: '+4366412345678', address_line1: 'Ring 4', city: 'Wien', postal_code: '1010', country: 'Austria', country_code: 'AT' } }
      const lists = fetchMock.getMockImplementation()!
      fetchMock.mockImplementation(async (url: string, init?: any) =>
        url === '/api/admin/orders/d1?names=stored' ? json(true, { order, items: [{ id: 'l1', product_name: 'Bench', quantity: '1', unit_price: '119', gst_rate: '19' }] }) : lists(url, init))
      sp = new URLSearchParams('view=edit&edit=d1')
      render(asAdmin(<InvoicesClient canWrite />))
      await waitFor(() => expect(countries().map(b => b.textContent)).toEqual(['France', 'Austria']))
      expect(phones().map(b => b.textContent)).toEqual(['France +33', 'Austria +43'])
      fireEvent.click(screen.getByRole('button', { name: 'Save as Draft' }))
      const saved = () => fetchMock.mock.calls.find(c => c[0] === '/api/admin/invoices/drafts/d1' && c[1]?.method === 'PATCH')
      await waitFor(() => expect(saved()).toBeTruthy())
      expect(JSON.parse(saved()![1].body)).toMatchObject({ country: 'FR', billTo: { name: 'Wiener Handel', country: 'AT' } })
    })
  })

  describe('drafts section', () => {
    it('lists drafts with type badges and the stock pill, and does not list invoices', async () => {
      render(asAdmin(<InvoicesClient canWrite section="drafts" />))
      expect(await screen.findAllByText('ORD-D1')).not.toHaveLength(0)
      expect(fetchMock).toHaveBeenCalledWith('/api/admin/invoices/drafts', { credentials: 'include' })
      expect(fetchMock.mock.calls.some(c => String(c[0]).startsWith('/api/admin/invoices?'))).toBe(false)
      expect(screen.getAllByText('Amendment Draft').length).toBeGreaterThan(0)
      expect(screen.getAllByText('All 3 in stock').length).toBeGreaterThan(0)
      expect(screen.getAllByText('1 of 2 out of stock').length).toBeGreaterThan(0)
      expect(screen.queryByText('filters:invoices')).not.toBeInTheDocument()
    })

    it('shows the empty drafts state', async () => {
      drafts = []
      render(asAdmin(<InvoicesClient canWrite section="drafts" />))
      expect(await screen.findByText('No draft invoices.')).toBeInTheDocument()
    })

    it('Finalize posts the draft and reports the invoice number', async () => {
      fetchMock.mockImplementation(async (url: string, init?: any) => {
        if (url === '/api/admin/invoices/drafts' && !init?.method) return json(true, { drafts })
        if (url.startsWith('/api/admin/inventory/batches/available')) return json(true, batchAvail)
        if (url.endsWith('/finalize')) return json(true, { invoiceNumber: 'INV-200' })
        return json(true, {})
      })
      render(asAdmin(<InvoicesClient canWrite section="drafts" />))
      fireEvent.click((await screen.findAllByRole('button', { name: 'Finalize' }))[0])
      await waitFor(() => expect(showToast).toHaveBeenCalledWith('Invoice INV-200 finalized', 'success'))
      const [url, init] = fetchMock.mock.calls.find(c => String(c[0]).endsWith('/finalize'))!
      expect(url).toBe('/api/admin/invoices/drafts/d1/finalize')
      expect(JSON.parse(init.body)).toEqual({ batch_assignments: [], serial_assignments: [] })
    })

    it('a draft with perishable lines asks for batches first, then finalizes with the assignments', async () => {
      batchAvail = { items: [{ order_item_id: 'oi1', batches: [] }], serialized_items: [] }
      fetchMock.mockImplementation(async (url: string, init?: any) => {
        if (url === '/api/admin/invoices/drafts' && !init?.method) return json(true, { drafts })
        if (url.startsWith('/api/admin/inventory/batches/available')) return json(true, batchAvail)
        if (url.endsWith('/finalize')) return json(true, { invoiceNumber: 'INV-201' })
        return json(true, {})
      })
      render(asAdmin(<InvoicesClient canWrite section="drafts" />))
      fireEvent.click((await screen.findAllByRole('button', { name: 'Finalize' }))[0])
      expect(await screen.findByText('batch-picker:1')).toBeInTheDocument()
      expect(fetchMock.mock.calls.some(c => String(c[0]).endsWith('/finalize'))).toBe(false)
      fireEvent.click(screen.getByRole('button', { name: 'confirm-batch' }))
      await waitFor(() => expect(showToast).toHaveBeenCalledWith('Invoice INV-201 finalized', 'success'))
      const [, init] = fetchMock.mock.calls.find(c => String(c[0]).endsWith('/finalize'))!
      expect(JSON.parse(init.body).batch_assignments).toEqual([{ order_item_id: 'oi1', batch_id: 'b1', qty: 2 }])
    })

    it('toasts the API error when finalizing fails', async () => {
      fetchMock.mockImplementation(async (url: string, init?: any) => {
        if (url === '/api/admin/invoices/drafts' && !init?.method) return json(true, { drafts })
        if (url.startsWith('/api/admin/inventory/batches/available')) return json(true, batchAvail)
        if (url.endsWith('/finalize')) return json(false, { error: 'Not enough stock' }, 400)
        return json(true, {})
      })
      render(asAdmin(<InvoicesClient canWrite section="drafts" />))
      fireEvent.click((await screen.findAllByRole('button', { name: 'Finalize' }))[0])
      await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.stringContaining('Not enough stock'), 'error'))
    })

    it('an amendment draft publishes onto its original', async () => {
      fetchMock.mockImplementation(async (url: string, init?: any) => {
        if (url === '/api/admin/invoices/drafts' && !init?.method) return json(true, { drafts })
        if (url.endsWith('/publish')) return json(true, { invoiceNumber: 'INV-100' })
        return json(true, {})
      })
      render(asAdmin(<InvoicesClient canWrite section="drafts" />))
      fireEvent.click((await screen.findAllByRole('button', { name: 'Publish Amendment' }))[0])
      await waitFor(() => expect(showToast).toHaveBeenCalledWith('Amendment published as INV-100', 'success'))
      expect(fetchMock).toHaveBeenCalledWith('/api/admin/invoices/drafts/d2/publish', { method: 'POST', credentials: 'include' })
    })

    it('read-only users see no Finalize, Edit or Publish actions', async () => {
      render(asMember(<InvoicesClient canWrite={false} section="drafts" />, ['invoices:read']))
      await screen.findAllByText('ORD-D1')
      expect(screen.queryByRole('button', { name: 'Finalize' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Publish Amendment' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
    })
  })
})
