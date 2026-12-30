import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { readerLocale } from '../../../../infra/shared/store-core/tests/helpers/next-intl'
import { asAdmin, asMember } from '../_support'

const push = vi.fn()
const replace = vi.fn()
const router = { push, replace }
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/admin/invoices/i1/view',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn().mockResolvedValue(true) }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ identity: { name: 'Jeffi' }, region }) }))
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
vi.mock('@/lib/client/agent-events', () => ({ useAgentChanges: () => {} }))
vi.mock('@/components/admin/change-log', () => ({ ChangeLog: () => <div>changelog</div> }))
vi.mock('@/components/admin/replies/RecordReplies', () => ({ default: ({ canWrite }: any) => <div>replies:{String(canWrite)}</div> }))
vi.mock('@/components/ui/CopySku', () => ({ default: () => null }))

import InvoiceDetailClient from '@admin/app/(admin)/admin/invoices/[id]/InvoiceDetailClient'

const order: any = {
  id: 'o1', invoice_number: 'INV-100', order_number: 'ORD-9', status: 'confirmed', source: 'offline', payment_status: 'unpaid', payment_mode: 'cash',
  invoice_date: '2026-02-01', subtotal: '1000', discount_amount: '50', business_discount_amount: '0', shipping_amount: '40',
  cgst_amount: '90', sgst_amount: '90', is_igst: false, total_amount: '1180', notes: 'Deliver soon',
  customer_name: 'Asha Rao', customer_phone: '9999999999', customer_email: 'asha@x.test', buyer_gstin: '29AAAAA0000A1Z5',
  address_line1: '1 MG Road', city: 'Bengaluru', state: 'KA', postal_code: '560001',
  irn: 'IRN1', irn_status: 'generated', eway_bill_no: 'EW123', tracking_number: 'TRK1', shipping_method: 'courier', updated_at: '2026-02-02',
}
const items = [
  { product_id: 'p1', product_name: 'Drill', product_sku: 'DR-1', hsn_code: '8467', gst_rate: '18', quantity: '2', unit_price: '500', taxable_amount: '1000', tax_amount: '180', total_price: '1180', discount_amount: '0' },
  { product_id: null, product_name: 'Custom bracket', gst_rate: '12', quantity: '1', unit_price: '0', total_price: '0', discount_amount: '25' },
]
const json = (ok: boolean, body: unknown = {}, status = ok ? 200 : 500) => ({ ok, status, json: async () => body })
const fetchMock = vi.fn()
let detail: any
let amendment: any

function setup(over: Partial<typeof order> = {}) {
  detail = { order: { ...order, ...over }, items }
}

afterEach(() => readerLocale())

describe('InvoiceDetailClient', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    region = undefined
    setup()
    amendment = { draft: null }
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (url === '/api/admin/invoices/i1/detail') return json(true, detail)
      if (url === '/api/admin/invoices/i1/amendment-draft' && !init?.method) return json(true, amendment)
      return json(true)
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('shows the invoice, line items, totals, customer, shipping and tax details', async () => {
    render(asAdmin(<InvoiceDetailClient id="i1" />, ['invoices:write']))
    expect(await screen.findByText('Invoice #INV-100')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/invoices/i1/detail')
    expect(screen.getAllByText('Drill').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Custom – not in inventory').length).toBeGreaterThan(0)
    expect(screen.getByText('Coupon discount')).toBeInTheDocument()
    expect(screen.getAllByText('Shipping').length).toBeGreaterThan(0)
    expect(screen.getByText('CGST')).toBeInTheDocument()
    expect(screen.getByText('SGST')).toBeInTheDocument()
    expect(screen.queryByText('IGST')).not.toBeInTheDocument()
    expect(screen.getByText('Deliver soon')).toBeInTheDocument()
    expect(screen.getByText('Asha Rao')).toBeInTheDocument()
    expect(screen.getByText('1 MG Road, Bengaluru, KA, 560001')).toBeInTheDocument()
    expect(screen.getByText('EW123')).toBeInTheDocument()
    expect(screen.getByText('Generated')).toBeInTheDocument()
    expect(screen.getByText('TRK1')).toBeInTheDocument()
    expect(screen.getByText('replies:true')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Download PDF/ })).toHaveAttribute('href', '/api/orders/o1/invoice')
    expect(screen.getByRole('link', { name: /View Order/ })).toHaveAttribute('href', expect.stringContaining('/admin/orders/o1/view'))
  })

  it('names the delivery fee of a cash order and its paid services among the totals', async () => {
    setup({ cod_fee_amount: '30', addons_amount: '236' })
    render(asAdmin(<InvoiceDetailClient id="i1" />))
    expect((await screen.findByText('COD handling fee')).nextSibling).toHaveTextContent('₹30.00')
    expect(screen.getByText('Services').nextSibling).toHaveTextContent('₹236.00')
  })

  it("a line's price less its discount is its total, though the discount is kept without the GST", async () => {
    detail = { order, items: [{ ...items[0], quantity: '2.000', unit_price: '500', mrp: '500', discount_pct: '10', discount_amount: '84.75', total_price: '900' }] }
    render(asAdmin(<InvoiceDetailClient id="i1" />))
    expect(await screen.findByText('−₹100.00')).toBeInTheDocument()
    expect(screen.getByText('Qty 2 × ₹500.00 −₹100.00')).toBeInTheDocument()
  })

  it("names a line's option once, whether the saved name holds it or not", async () => {
    const line = (product_name: string, variant_name: string) => ({ ...items[0], product_name, variant_name })
    detail = { order, items: [line('Coffee - 250 g', '250 g'), line('Tape - Red - 10 mm', 'Red / 10 mm'), line('Tea', '100 g')] }
    render(asAdmin(<InvoiceDetailClient id="i1" />))
    expect((await screen.findAllByText('Coffee - 250 g')).length).toBeGreaterThan(0)
    expect(screen.queryByText('250 g')).not.toBeInTheDocument()
    expect(screen.queryByText('Red / 10 mm')).not.toBeInTheDocument()
    expect(screen.getAllByText('100 g').length).toBeGreaterThan(0)
  })

  it("an amendment's draft is headed as one and leads to the invoice it corrects, dated as that one", async () => {
    setup({ status: 'draft', invoice_number: null, invoice_date: null, order_number: 'AMD-9', created_at: '2026-03-09', amends: { id: 'o7', invoice_number: 'INV-77', invoice_date: '2026-02-01' } })
    render(asAdmin(<InvoiceDetailClient id="i1" />))
    expect(await screen.findByText('Draft AMD-9')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'INV-77' })).toHaveAttribute('href', expect.stringContaining('/admin/invoices/o7/view'))
    expect(screen.getAllByText(/Feb 2026/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/Mar 2026/)).not.toBeInTheDocument()
  })

  it('shows IGST instead of CGST/SGST for an inter-state invoice, and the IRN stub', async () => {
    setup({ is_igst: true, igst_amount: '180', irn_status: 'pending' })
    render(asAdmin(<InvoiceDetailClient id="i1" />))
    expect(await screen.findByText('IGST')).toBeInTheDocument()
    expect(screen.queryByText('CGST')).not.toBeInTheDocument()
    expect(screen.getByText('Stub')).toBeInTheDocument()
  })

  it('a German store shows no HSN, GST rate, taxable or tax column', async () => {
    region = GERMANY
    render(asAdmin(<InvoiceDetailClient id="i1" />, ['invoices:write']))
    expect(await screen.findByText('Invoice #INV-100')).toBeInTheDocument()
    expect(screen.getAllByText('Drill').length).toBeGreaterThan(0)
    expect(screen.queryByText('HSN')).not.toBeInTheDocument()
    expect(screen.queryByText('GST%')).not.toBeInTheDocument()
    expect(screen.queryByText('8467')).not.toBeInTheDocument()
    expect(screen.queryByText(/^GST \d/)).not.toBeInTheDocument()
  })

  it('names the tax of a store abroad: under the total where the prices hold it, above it where it came on top', async () => {
    region = GERMANY
    setup({ tax_lines: [{ name: 'VAT', rate: 19, taxable: 1000, amount: 190 }], prices_include_tax: true })
    const { unmount } = render(asAdmin(<InvoiceDetailClient id="i1" />))
    expect((await screen.findByText('Including VAT 19%')).nextSibling).toHaveTextContent('€190.00')
    unmount()
    setup({ tax_lines: [{ name: 'Sales tax', rate: 7.25, taxable: 1000, amount: 72.5 }], prices_include_tax: false })
    render(asAdmin(<InvoiceDetailClient id="i1" />))
    expect((await screen.findByText('Sales tax 7.25%')).nextSibling).toHaveTextContent('€72.50')
  })

  it("ends an address in another country with its name in the reader's language", async () => {
    region = { ...GERMANY, country: 'AT' }
    setup({ address_line1: 'Torstraße 1', city: 'Berlin', state: '', postal_code: '10115', country: 'Germany', country_code: 'DE' })
    const { unmount } = render(asAdmin(<InvoiceDetailClient id="i1" />))
    expect(await screen.findByText('Torstraße 1, 10115 Berlin, Germany')).toBeInTheDocument()
    unmount()
    readerLocale('hi')
    render(asAdmin(<InvoiceDetailClient id="i1" />))
    const line = await screen.findByText('Torstraße 1, 10115 Berlin, जर्मनी')
    expect(line).toBeInTheDocument()
  })

  it('shows the not-found state when there is no order', async () => {
    detail = {}
    render(asAdmin(<InvoiceDetailClient id="i1" />))
    expect(await screen.findByText('Invoice not found.')).toBeInTheDocument()
  })

  it('follows a redirect from the detail endpoint', async () => {
    detail = { redirect: '/admin/orders/o1/view' }
    render(asAdmin(<InvoiceDetailClient id="i1" />))
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/admin/orders/o1/view'))
  })

  it('offers Amend Invoice for a finalized offline invoice and opens the new draft', async () => {
    setup({ irn: null })
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (url === '/api/admin/invoices/i1/detail') return json(true, detail)
      if (init?.method === 'POST') return json(true, { draftId: 'd9' })
      return json(true, amendment)
    })
    render(asAdmin(<InvoiceDetailClient id="i1" />))
    fireEvent.click(await screen.findByRole('button', { name: 'Amend Invoice' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringContaining('/admin/invoices/d9/view')))
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/invoices/i1/amendment-draft', { method: 'POST', credentials: 'include' })
  })

  it('reuses an existing amendment draft on 409 and toasts info for a 423 lock', async () => {
    setup({ irn: 'IRN1', irn_status: 'cancelled' })
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (url === '/api/admin/invoices/i1/detail') return json(true, detail)
      if (init?.method === 'POST') return json(false, { draftId: 'd7', error: 'Held by Priya' }, 423)
      return json(true, amendment)
    })
    render(asAdmin(<InvoiceDetailClient id="i1" />))
    fireEvent.click(await screen.findByRole('button', { name: 'Amend Invoice' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringContaining('/admin/invoices/d7/view')))
    expect(showToast).toHaveBeenCalledWith('Held by Priya', 'info')
  })

  it('toasts when creating the amendment draft fails', async () => {
    setup({ irn: null })
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (url === '/api/admin/invoices/i1/detail') return json(true, detail)
      if (init?.method === 'POST') return json(false, { error: 'Not allowed' }, 400)
      return json(true, amendment)
    })
    render(asAdmin(<InvoiceDetailClient id="i1" />))
    fireEvent.click(await screen.findByRole('button', { name: 'Amend Invoice' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Not allowed', 'error'))
    expect(push).not.toHaveBeenCalled()
  })

  it('an invoice registered for e-invoicing asks for a credit note and offers no Amend', async () => {
    render(asAdmin(<InvoiceDetailClient id="i1" />))
    expect(await screen.findByText(/registered for e-invoicing, so it can’t be changed/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Amend Invoice' })).not.toBeInTheDocument()
  })

  it('shows a pending amendment draft notice and hides Amend Invoice', async () => {
    setup({ irn: null })
    amendment = { draft: { id: 'd5', order_number: 'ORD-9-A' } }
    render(asAdmin(<InvoiceDetailClient id="i1" />))
    expect(await screen.findByText('An amendment draft is pending for this invoice.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View draft (ORD-9-A)' })).toHaveAttribute('href', expect.stringContaining('/admin/invoices/d5/view'))
    expect(screen.queryByRole('button', { name: 'Amend Invoice' })).not.toBeInTheDocument()
  })

  it('hides write actions without invoices write access', async () => {
    render(asMember(<InvoiceDetailClient id="i1" />, ['invoices:read']))
    await screen.findByText('Invoice #INV-100')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/admin/invoices/i1/amendment-draft', { credentials: 'include' }))
    expect(screen.queryByRole('button', { name: 'Amend Invoice' })).not.toBeInTheDocument()
    expect(screen.getByText('replies:false')).toBeInTheDocument()
  })

  it('a voided invoice shows its status and cannot be amended', async () => {
    setup({ status: 'cancelled' })
    render(asAdmin(<InvoiceDetailClient id="i1" />))
    expect(await screen.findByText('cancelled')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Amend Invoice' })).not.toBeInTheDocument()
  })

  it("the correction of a business order's invoice can be edited", async () => {
    setup({ status: 'draft', source: 'business', draft_of_id: 'o1', id: 'd9' })
    render(asAdmin(<InvoiceDetailClient id="i1" />))
    expect(await screen.findByRole('link', { name: /Edit/ })).toHaveAttribute('href', expect.stringContaining('view=edit&edit=d9'))
  })

  it('a draft invoice offers Edit and Finalize, and finalizing reloads', async () => {
    setup({ status: 'draft' })
    render(asAdmin(<InvoiceDetailClient id="i1" />))
    expect(await screen.findByRole('link', { name: /Edit/ })).toHaveAttribute('href', expect.stringContaining('view=edit&edit=o1'))
    expect(fetchMock).not.toHaveBeenCalledWith('/api/admin/invoices/i1/amendment-draft', expect.anything())
    fireEvent.click(screen.getByRole('button', { name: 'Finalize Invoice' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/admin/invoices/drafts/i1/finalize', { method: 'POST', credentials: 'include' }))
    await waitFor(() => expect(fetchMock.mock.calls.filter(c => c[0] === '/api/admin/invoices/i1/detail').length).toBe(2))
  })

  it('toasts the server error when finalizing fails', async () => {
    setup({ status: 'draft' })
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (url === '/api/admin/invoices/i1/detail') return json(true, detail)
      if (init?.method === 'POST') return json(false, { error: 'Missing customer' }, 400)
      return json(true)
    })
    render(asAdmin(<InvoiceDetailClient id="i1" />))
    fireEvent.click(await screen.findByRole('button', { name: 'Finalize Invoice' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Missing customer', 'error'))
  })

  it('generates a UPI QR for an unpaid QR invoice and shows it in a dialog', async () => {
    setup({ payment_mode: 'upi_qr', total_amount: '1180' })
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (url === '/api/admin/invoices/i1/detail') return json(true, detail)
      if (url === '/api/admin/razorpay/qr') return json(true, { qrImageUrl: 'https://cdn.test/qr.png' })
      return json(true, amendment)
    })
    render(asAdmin(<InvoiceDetailClient id="i1" />))
    fireEvent.click(await screen.findByRole('button', { name: /QR/ }))
    expect(await screen.findByAltText('UPI QR Code')).toHaveAttribute('src', 'https://cdn.test/qr.png')
    const [, init] = fetchMock.mock.calls.find(c => c[0] === '/api/admin/razorpay/qr')!
    expect(JSON.parse(init.body)).toEqual({ orderId: 'o1', amountPaise: 118000, description: 'Jeffi Invoice INV-100' })
    expect(screen.getByText('Scan with any UPI app to pay')).toBeInTheDocument()
  })

  it('toasts when QR generation fails', async () => {
    setup({ payment_mode: 'upi_qr' })
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/admin/invoices/i1/detail') return json(true, detail)
      if (url === '/api/admin/razorpay/qr') return json(false, { error: 'Razorpay down' }, 502)
      return json(true, amendment)
    })
    render(asAdmin(<InvoiceDetailClient id="i1" />))
    fireEvent.click(await screen.findByRole('button', { name: /QR/ }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Razorpay down', 'error'))
  })

  it('does not offer the QR action once the invoice is paid', async () => {
    setup({ payment_mode: 'upi_qr', payment_status: 'paid' })
    render(asAdmin(<InvoiceDetailClient id="i1" />))
    await screen.findByText('Invoice #INV-100')
    expect(screen.queryByRole('button', { name: /^QR/ })).not.toBeInTheDocument()
  })
})
