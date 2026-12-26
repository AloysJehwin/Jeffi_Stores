import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react'
import { asAdmin } from '../_support'

const nav = vi.hoisted(() => ({ tab: 'gstr1' }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/gst',
  useSearchParams: () => new URLSearchParams(`tab=${nav.tab}`),
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@admin/app/(admin)/admin/gst/_components/TaxCredentialsGear', () => ({ default: () => null }))
vi.mock('@/components/ui/DatePicker', async orig => ({ ...(await orig<any>()), default: ({ value, onChange }: any) => <input data-testid="day" value={value} onChange={e => onChange(e.target.value)} /> }))
const exported = vi.hoisted(() => ({ props: {} as Record<string, unknown> }))
vi.mock('@/components/admin/export/ExportButton', () => ({ ExportButton: (p: Record<string, unknown>) => ((exported.props = p), null) }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }))
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => toast }))

import GSTPage from '@admin/app/(admin)/admin/gst/page'

const line = (po: string, gstin: string | null, claimable: boolean, taxable: string, tax: string) => ({
  po_id: po, po_number: po, grn_number: `GRN-${po}`, received_date: '2026-12-26', supplier_id: po, supplier_name: `Supplier of ${po}`, supplier_gstin: gstin, claimable,
  product_name: 'Pencil', sku: 'P', quantity: '4.000', unit_cost: '10.00', tax_rate: '18.00', taxable_amount: taxable, tax_amount: tax, po_status: 'partial',
})
const sup = (po: string, gstin: string | null, claimable: boolean, taxable: number, tax: number) => ({ supplierName: `Supplier of ${po}`, gstin, claimable, poCount: 1, taxable, tax })
const ITC = {
  summary: { lineCount: 3, totalTaxable: 580, totalTax: 90, noGstinTaxable: 80, noGstinTax: 14.4 },
  supplierSummary: [sup('PO-1', null, false, 40, 7.2), sup('PO-2', '33AABCU9603R1ZX', true, 500, 90), sup('PO-3', '33AABCU9603', false, 40, 7.2)],
  rows: [line('PO-1', null, false, '40.00', '7.20'), line('PO-2', '33AABCU9603R1ZX', true, '500.00', '90.00'), line('PO-3', '33AABCU9603', false, '40.00', '7.20')],
}

const GSTR3B = {
  legalName: 'Store', gstin: '33AABCU9603R1ZX',
  table31: { outwardTaxable: { taxableValue: 0, integratedTax: 0, centralTax: 0, stateTax: 0 } },
  summary: { totalInvoices: 0, totalTaxable: 0, totalCgst: 0, totalSgst: 0, totalIgst: 0, totalTax: 0, byGstRate: [] },
}

const fetchMock = vi.fn()
const answer = (body: unknown, ok = true) => Promise.resolve({ ok, json: async () => body })
/** The value of a figure card, by its label. */
const figure = (label: string) => screen.getByText(label).closest('.kpi-card') as HTMLElement
/** What each GSTR-1 request asked for: 'from to sources'. */
const asked = () => fetchMock.mock.calls.map(c => new URL(String(c[0]), 'http://x')).filter(u => u.pathname.endsWith('/gstr1')).map(u => ['from', 'to', 'sources'].map(k => u.searchParams.get(k)).filter(v => v != null).join(' '))
const SOURCES: Record<string, string[]> = { '2026-12-01': ['online', 'cash_sale'], '2026-11-01': ['online', 'business'] }
/** GSTR-1 of the period and sources asked for: one invoice of 100 per source. */
const gstr1 = (url: string) => {
  const q = new URL(url, 'http://x').searchParams
  const all = SOURCES[q.get('from')!] ?? ['online']
  const n = all.filter(s => !q.get('sources') || q.get('sources')!.split('|').includes(s)).length
  return {
    summary: { totalInvoices: n, totalTaxable: n * 100, totalCgst: 0, totalSgst: 0, totalIgst: 0, totalTax: 0, b2bCount: 0, b2cCount: n, totalInvoiceValue: n * 118 },
    bySource: all.map(s => ({ source: s, label: `From ${s}`, invoices: 1, total: 118 })),
  }
}

describe('the GST page', () => {
  beforeEach(() => {
    nav.tab = 'gstr1'
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-26T08:00:00Z') })
    toast.error.mockReset()
    fetchMock.mockReset()
    fetchMock.mockImplementation((url: string) => answer(url.includes('/gst/itc') ? ITC : url.includes('/gst/gstr1') ? gstr1(url) : GSTR3B))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  const open = async () => {
    render(asAdmin(<GSTPage />))
    await waitFor(() => expect(figure('Invoices')).toHaveTextContent('2'))
  }
  const press = async (name: string) => {
    fireEvent.click(screen.getByRole('button', { name }))
    await act(async () => {})
  }
  /** Types a date into the period's menu: 0 is From, 1 is To. */
  const type = async (i: number, value: string) => {
    await press('Choose period')
    fireEvent.change(screen.getAllByTestId('day')[i], { target: { value } })
  }
  const greyed = (label: string) => !!figure(label).closest('.opacity-60')

  it('sums what can be claimed, and beside it the tax of suppliers without a GSTIN, whose rows it marks', async () => {
    nav.tab = 'itc'
    render(asAdmin(<GSTPage />))
    await waitFor(() => expect(figure('Total ITC Claimable')).toHaveTextContent('₹90.00'))
    expect(figure('Without GSTIN, not claimable')).toHaveTextContent('₹14.40')
    expect(figure('Without GSTIN, not claimable')).toHaveTextContent('Taxable ₹80.00')
    const row = (text: string) => screen.getAllByRole('row').find(r => r.textContent!.includes(text))
    expect(row('GRN-PO-1')).toHaveTextContent('26 Dec 2026')
    expect(row('GRN-PO-1')).toHaveTextContent('₹7.20Not claimable')
    expect(row('GRN-PO-2')).not.toHaveTextContent('Not claimable')
    expect(row('No GSTIN')).toHaveTextContent('Supplier of PO-1')
    expect(row('Not a valid GSTIN')).toHaveTextContent('Supplier of PO-333AABCU9603')
  })

  it('loads a period at its button, and exports the one shown', async () => {
    await open()
    for (const name of ['Last Month', 'This Quarter', 'Choose period', 'Fetch Report']) expect(screen.getByRole('button', { name }).closest('[data-tab-tools]'), name).not.toBeNull()
    expect(asked()).toEqual(['2026-12-01 2026-12-26'])
    expect(exported.props).toMatchObject({ exportKey: 'gst.gstr1', range: { from: '2026-12-01', to: '2026-12-26' } })
    await press('Last Month')
    expect(asked()).toEqual(['2026-12-01 2026-12-26', '2026-11-01 2026-11-30'])
    expect(exported.props.range).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    await waitFor(() => expect(screen.getByRole('button', { name: /From business/ })).toBeInTheDocument())
    expect(greyed('Invoices')).toBe(false)
  })

  it('greys the old figures under typed dates until the report is fetched; the export writes the typed ones', async () => {
    await open()
    await type(0, '2026-10-05')
    expect(asked()).toHaveLength(1)
    expect(greyed('Invoices')).toBe(true)
    expect(screen.getByRole('status')).toHaveTextContent('Select a date range and click Fetch Report.')
    expect(exported.props.range).toEqual({ from: '2026-10-05', to: '2026-12-26' })
    await press('Fetch Report')
    expect(asked()).toEqual(['2026-12-01 2026-12-26', '2026-10-05 2026-12-26'])
    await waitFor(() => expect(figure('Invoices')).toHaveTextContent('1'))
    expect(greyed('Invoices')).toBe(false)
  })

  it.each([
    ['gstr1', 'HSN Summary'],
    ['gstr3b', 'Note (Table 4 — ITC):'],
    ['irn', 'e-Invoice (IRN) Status'],
    ['itc', 'Note:'],
  ])('greys the whole %s tab and its note while typed dates wait, and a source ticked then loads them', async (tab, text) => {
    nav.tab = tab
    await open()
    const old = () => !!screen.getByText(text).closest('.opacity-60')
    expect(old()).toBe(false)
    await type(1, '2026-12-20')
    expect(old()).toBe(true)
    await press('From cash_sale · 1')
    expect(asked().at(-1)).toBe('2026-12-01 2026-12-20 online')
    await waitFor(() => expect(old()).toBe(false))
  })

  it('exports the sources ticked on the page, all of them when all are', async () => {
    await open()
    expect(exported.props.filters).toEqual({ sources: undefined })
    expect(exported.props.filters).toHaveProperty('sources')
    await press('From cash_sale · 1')
    expect(asked().at(-1)).toBe('2026-12-01 2026-12-26 online')
    expect(exported.props.filters).toEqual({ sources: ['online'] })
    await press('All sources')
    expect(exported.props.filters).toEqual({ sources: undefined })
  })

  it('keeps a source out in another period only where it was unticked', async () => {
    await open()
    await press('From cash_sale · 1')
    await waitFor(() => expect(figure('Invoices')).toHaveTextContent('1'))
    // Business buyers invoiced in November: no one unticked them.
    await press('Last Month')
    await waitFor(() => expect(figure('Invoices')).toHaveTextContent('2'))
    expect(asked().at(-1)).toBe('2026-11-01 2026-11-30 online|business')
    expect(exported.props.filters).toEqual({ sources: ['online', 'business'] })
    await press('This Month')
    await waitFor(() => expect(screen.getByRole('button', { name: 'From cash_sale · 1' })).toHaveAttribute('aria-pressed', 'false'))
    expect(figure('Invoices')).toHaveTextContent('1')
  })

  it('says of each refund whether money or goods of an unpaid order came back, and all or some of them', async () => {
    const refund = (no: string, r: { full?: boolean; left_out?: boolean; unpaid?: boolean }) => ({
      invoice_number: no, invoice_date: '2026-12-05', refunded_at: '2026-12-20T10:00:00Z', amount: 300, full: false, left_out: false, unpaid: false,
      lines: [{ rate: 18, taxable: 254.24, cgst: 22.88, sgst: 22.88, igst: 0 }], ...r,
    })
    const refunds = [
      refund('TS/1', {}),
      refund('TS/2', { full: true, left_out: true }),
      refund('TS/3', { unpaid: true }),
      refund('TS/4', { unpaid: true, full: true }),
      refund('TS/5', { unpaid: true, full: true, left_out: true }),
    ]
    fetchMock.mockImplementation((url: string) => answer(url.includes('/gst/gstr1') ? { ...gstr1(url), refunds } : GSTR3B))
    await open()
    expect(screen.getByText('Refunded in this period (5)')).toBeInTheDocument()
    const said = (no: string) => screen.getAllByText(no)[0].closest('td, [data-cell], li, div')!.textContent
    expect(refunds.map(r => said(r.invoice_number))).toEqual([
      'TS/1',
      'TS/2Refunded in full · The invoice is not in the totals',
      'TS/3Some goods came back unpaid',
      'TS/4All goods came back unpaid',
      'TS/5All goods came back unpaid · The invoice is not in the totals',
    ])
  })

  it('names a registered buyer on its refund, and waits for an e-invoice only where there is GST', async () => {
    const gstin = '33AAAPS1234S1ZH'
    const refunds = [null, gstin].map((buyer_gstin, i) => ({
      invoice_number: `TS/${i + 1}`, invoice_date: '2026-12-05', refunded_at: '2026-12-20T10:00:00Z', amount: 118, full: true, left_out: false, unpaid: false, buyer_gstin,
      lines: [{ rate: 18, taxable: 100, cgst: 9, sgst: 9, igst: 0 }],
    }))
    const sold = (no: string, half: string) => ({ invoice_number: no, invoice_date: '2026-12-05', customer_name: 'Buyer', buyer_gstin: gstin, taxable_amount: '100', cgst_amount: half, sgst_amount: half, igst_amount: '0', total_amount: '118', irn: null, irn_ack_no: null, irn_ack_dt: null, irn_status: null })
    fetchMock.mockImplementation((url: string) => answer(url.includes('/gst/gstr1') ? { ...gstr1(url), refunds, b2b: [sold('TS/3', '9.00'), sold('TS/4', '0.00')] } : GSTR3B))
    await open()
    const row = (no: string) => screen.getAllByText(no).map(e => e.closest('tr')).find(Boolean)!.textContent
    expect(row('TS/1')).toContain('TS/1Refunded in full')
    expect(row('TS/2')).toContain(`TS/2GSTIN ${gstin} · Refunded in full`)

    fireEvent.click(screen.getByRole('tab', { name: 'e-Invoice / IRN' }))
    expect(screen.getByText('0 generated · 1 pending')).toBeInTheDocument()
    expect(row('TS/3')).toMatch(/B2B.*Pending/)
    expect(row('TS/4')).toContain('B2B')
    expect(row('TS/4')).not.toContain('Pending')
  })

  it('shows sales abroad in table 6A and 3.1(b), and as waiting for an IRN', async () => {
    const bill = (no: string | null) => ({ portCode: no && 'INMAA1', shippingBillNo: no, shippingBillDate: no && '2026-12-08' })
    const table6a = [
      { exportType: 'WPAY', invoiceNumber: 'TS/7', invoiceDate: '2026-12-05', invoiceValue: 3859, ...bill('1234567'), rate: 18, taxable: 2297.71, igst: 413.59 },
      { exportType: 'WOPAY', invoiceNumber: 'TS/8', invoiceDate: '2026-12-06', invoiceValue: 1500, ...bill(null), rate: 0, taxable: 1500, igst: 0 },
    ]
    const sold = (no: string, export_type: string | null) => ({ invoice_number: no, invoice_date: '2026-12-05', customer_name: `Buyer of ${no}`, buyer_gstin: null, export_type, taxable_amount: '1', cgst_amount: '0', sgst_amount: '0', igst_amount: '0', total_amount: '1', irn: null, irn_ack_no: null, irn_ack_dt: null, irn_status: null })
    const one = (url: string) => ({ ...gstr1(url), summary: { ...gstr1(url).summary, exportCount: 2 }, table6a, b2c: [sold('TS/6', null)], exports: [sold('TS/7', 'igst'), sold('TS/8', 'lut')] })
    const three = {
      ...GSTR3B,
      table31: { ...GSTR3B.table31, zeroRated: { taxableValue: 3797.71, integratedTax: 413.59 } },
      summary: { ...GSTR3B.summary, byGstRate: [{ gstRate: 18, isIgst: true, taxable: 10, cgst: 0, sgst: 0, igst: 1.8 }, { gstRate: 18, isIgst: true, exported: true, taxable: 2297.71, cgst: 0, sgst: 0, igst: 413.59 }] },
    }
    fetchMock.mockImplementation((url: string) => answer(url.includes('/gst/itc') ? ITC : url.includes('/gst/gstr1') ? one(url) : three))
    await open()
    expect(figure('Invoices')).toHaveTextContent('0 B2B · 2 B2C · 2 exports')
    expect(screen.getByText('Exports, table 6A (2)')).toBeInTheDocument()
    const row = (no: string) => screen.getAllByText(no).map(e => e.closest('tr')).find(Boolean)!.textContent
    expect(row('TS/7')).toMatch(/With IGST \(WPAY\)1234567 · 08 Dec 2026 · INMAA1₹3,859\.0018%₹2,297\.71₹413\.59/)
    expect(row('TS/8')).toMatch(/Under LUT, no tax \(WOPAY\)—₹1,500\.000%₹1,500\.00₹0\.00/)

    fireEvent.click(screen.getByRole('tab', { name: 'GSTR-3B' }))
    const zero = screen.getByText('3.1(b) Zero-rated supplies (exports)').closest('section, .card, div[class*="rounded"]')!
    expect(zero).toHaveTextContent('₹3,797.71')
    expect(zero).toHaveTextContent('₹413.59')
    expect(screen.getAllByRole('cell', { name: 'Export' })).toHaveLength(1)

    fireEvent.click(screen.getByRole('tab', { name: 'e-Invoice / IRN' }))
    expect(screen.getByText('0 generated · 2 pending')).toBeInTheDocument()
    expect(row('TS/6')).toContain('B2C')
    expect(row('TS/8')).toContain('Export')
  })

  it('shows no ledger of the month before when the one asked for fails', async () => {
    nav.tab = 'itc'
    render(asAdmin(<GSTPage />))
    await waitFor(() => expect(figure('Total ITC Claimable')).toBeInTheDocument())
    fetchMock.mockImplementation((url: string) => (url.includes('/gst/itc') ? answer({ error: 'db error' }, false) : answer(url.includes('/gst/gstr1') ? gstr1(url) : GSTR3B)))
    await press('Last Month')
    expect(await screen.findByText('No ITC data available.')).toBeInTheDocument()
    expect(screen.queryByText('Total ITC Claimable')).not.toBeInTheDocument()
    expect(toast.error).toHaveBeenCalledWith('db error')
  })
})
