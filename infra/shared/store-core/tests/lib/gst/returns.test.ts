import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(), queryOne: vi.fn(), query: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({
  getCurrentTenant: () => undefined,
  resolveTenant: vi.fn(async () => null),
  runWithTenantContext: vi.fn((_t: unknown, fn: () => unknown) => fn()),
}))
vi.mock('@/lib/shared/admin-audit', () => ({ logAdminAudit: vi.fn(async () => {}) }))
vi.mock('@/lib/export/presets', () => ({ listPresets: vi.fn(async () => ({ presets: [], last: null })), savePreset: vi.fn(async () => null) }))
vi.mock('@/lib/export/branding', () => ({
  loadBrand: vi.fn(async () => ({ name: 'Store', legalName: '', gstin: '22AAAAA0000A1Z5', address: '', phone: '', email: '', logo: null })),
  adminDisplayName: vi.fn(async () => 'Admin'),
}))

import { queryMany, queryOne } from '@/lib/shared/db'
import { buildHsnSummary, loadGstInvoices, bySource, computeGstr3b, exportTable, filterBySource, getGstr1, getGstr3b, parseSources, placeOfSupply, splitRefund, summarizeGstr1, type GstInvoice } from '@/lib/gst/returns'
import { GSTR1_EXPORT, GSTR3B_EXPORT, IRN_EXPORT, ITC_EXPORT } from '@/lib/export/definitions/gst'
import { runExport } from '@/lib/export/pipeline'
import { DEFAULT_BRANDING, defaultColumns } from '@/lib/export/types'

const mockMany = vi.mocked(queryMany)
const mockOne = vi.mocked(queryOne)
const admin = { adminId: 'a1', role: 'administrator', scopes: [] } as any

const item = (taxable: number, rate = 18, hsn = '6109') => ({
  product_name: 'Tee',
  hsn_code: hsn,
  uqc: 'NOS',
  gst_rate: rate,
  quantity: 1,
  taxable_amount: taxable,
  cgst_amount: (taxable * rate) / 200,
  sgst_amount: (taxable * rate) / 200,
  igst_amount: 0,
  total_price: taxable * (1 + rate / 100),
})

const inv = (no: string, source: string, taxable: number, gstin: string | null = null): GstInvoice => ({
  kind: source === 'cash_sale' ? 'cash_sale' : 'order',
  source,
  invoice_number: no,
  invoice_date: '2026-11-05',
  order_number: no,
  customer_name: 'Buyer',
  buyer_gstin: gstin,
  is_igst: false,
  taxable_amount: taxable,
  cgst_amount: taxable * 0.09,
  sgst_amount: taxable * 0.09,
  igst_amount: 0,
  total_amount: taxable * 1.18,
  buyer_state: 'Chhattisgarh',
  irn: null,
  irn_ack_no: null,
  irn_ack_dt: null,
  items: [item(taxable)],
})

const INVOICES = [
  inv('JS/1', 'online', 1000, '22BBBBB1111B1Z5'),
  inv('JS/2', 'online', 500),
  inv('JS/3', 'offline', 200),
  inv('JS/4', 'cash_sale', 300),
]

// JS/2 was refunded 295 of its 590 on 20 November; JS/8, an invoice of October, all of its 1180 on the 21st.
const REFUNDS = [
  { invoice_number: 'JS/2', invoice_date: '2026-11-05', refunded_at: '2026-11-20T09:30:00Z', amount: '295', total_amount: '590', source: 'online', full: false, left_out: false, lines: [{ rate: 18, taxable: 500, cgst: 45, sgst: 45, igst: 0 }] },
  { invoice_number: 'JS/8', invoice_date: '2026-10-30', refunded_at: '2026-11-21T09:30:00Z', amount: '1180', total_amount: '1180', source: 'online', full: true, left_out: false, lines: [{ rate: 12, taxable: 500, cgst: 30, sgst: 30, igst: 0 }, { rate: 18, taxable: 500, cgst: 45, sgst: 45, igst: 0 }] },
]

/** queryMany by SQL: the invoiced-sources list, the refunds of the period, else the invoices. */
function serveInvoices(rows = INVOICES, refunds: object[] = []) {
  mockMany.mockImplementation(async (sql: string) => {
    if (sql.includes('SELECT DISTINCT o.source')) return [{ source: 'online' }, { source: 'offline' }, { source: 'cash_sale' }] as any
    if (sql.includes('AS refunded_at')) return refunds as any
    return rows as any
  })
}

beforeEach(() => {
  mockMany.mockReset()
  mockOne.mockReset()
})

describe('GSTR-1 by revenue source', () => {
  it('summarises every source when none is excluded', async () => {
    serveInvoices()
    const r = await getGstr1('2026-11-01', '2026-11-30')
    expect(r.summary.totalInvoices).toBe(4)
    expect(r.summary.totalTaxable).toBe(2000)
    expect(r.summary.totalTax).toBe(360)
    expect(r.summary.b2bCount).toBe(1)
    expect(r.bySource.map(s => s.source).sort()).toEqual(['cash_sale', 'offline', 'online'])
  })

  it('recomputes every total without the excluded source, keeping the full source list', async () => {
    serveInvoices()
    const r = await getGstr1('2026-11-01', '2026-11-30', ['online', 'offline'])
    expect(r.summary.totalInvoices).toBe(3)
    expect(r.summary.totalTaxable).toBe(1700)
    expect(r.summary.totalCgst).toBe(153)
    expect(r.summary.totalInvoiceValue).toBe(2006)
    expect(r.hsnSummary).toEqual([expect.objectContaining({ hsnCode: '6109', taxableVal: 1700, totalTax: 306 })])
    expect(r.b2c.map(x => x.invoice_number)).toEqual(['JS/2', 'JS/3'])
    expect(r.bySource).toHaveLength(3)
  })

  it('treats a missing source as online and parses the query param', () => {
    expect(filterBySource([{ source: undefined }], ['online'])).toHaveLength(1)
    expect(parseSources(null)).toBeNull()
    expect(parseSources('online|cash_sale,DROP TABLE')).toEqual(['online', 'cash_sale'])
    expect(bySource(INVOICES)[0]).toMatchObject({ source: 'online', invoices: 2, taxable: 1500 })
    expect(summarizeGstr1([]).totalTax).toBe(0)
  })
})

describe('GSTR-1 export matches the page', () => {
  const run = async (sources: string[]) => {
    serveInvoices()
    const out = await runExport(GSTR1_EXPORT, admin, {
      options: { format: 'csv', scope: 'filtered', columns: ['invoice_number', 'invoice_date', 'buyer_gstin', 'customer_name', 'taxable_amount', 'cgst_amount', 'sgst_amount', 'igst_amount', 'total_tax', 'total_amount'], filters: { sources, sections: ['b2b', 'b2c', 'exports', 'hsn', 'sources', 'refunds'] }, range: { from: '2026-11-01', to: '2026-11-30' }, branding: { ...DEFAULT_BRANDING } },
    })
    return Buffer.from(await new Response(out.body).arrayBuffer()).toString('utf8')
  }

  it('leaves cash sales out of every table and total when unticked', async () => {
    const page = (serveInvoices(), await getGstr1('2026-11-01', '2026-11-30', ['online', 'offline']))
    const csv = await run(['online', 'offline'])
    expect(csv).toContain('Filters,"Revenue sources: Online store, Offline / counter"')
    expect(csv).not.toContain('JS/4')
    // B2C table totals (JS/2 + JS/3) and the summary equal the page's figures for the same sources.
    expect(csv).toContain('Total,,,,700.00,63.00,63.00,0.00,126.00,826.00')
    expect(csv).toContain(`Taxable value,${page.summary.totalTaxable.toFixed(2)}`)
    expect(csv).toContain(`Total tax,${page.summary.totalTax.toFixed(2)}`)
    expect(csv).toContain(`Invoice value,${page.summary.totalInvoiceValue.toFixed(2)}`)
  })

  it('includes cash sales when every source is ticked', async () => {
    const csv = await run(['online', 'offline', 'cash_sale'])
    expect(csv).toContain('JS/4')
    expect(csv).toContain('Taxable value,2000.00')
    expect(csv).not.toContain('Filters,Revenue sources')
  })
})

describe('every numbered invoice of the period, refunds beside it', () => {
  it('counts invoices whatever was paid, cut at the store\'s midnight, and a counter sale is supplied in the store\'s state', async () => {
    mockMany.mockResolvedValue([] as any)
    await loadGstInvoices('2026-11-01', '2026-11-30')
    const sql = mockMany.mock.calls[0][0] as string
    expect(sql).not.toContain("payment_status = 'paid'")
    expect(sql).toContain("o.status NOT IN ('cancelled', 'draft')")
    expect(sql).toContain("cs.status <> 'cancelled'")
    expect(sql).toContain('o.invoice_date >= ($1::date::timestamp AT TIME ZONE (SELECT public.store_tz()))')
    expect(sql).toContain("key = 'business_state'")
    // An order whose money all went back by the end of its month is out.
    expect(sql).toContain("date_trunc('month', o.invoice_date AT TIME ZONE (SELECT public.store_tz()))")
  })

  it("writes the place of supply as the portal does: by the state's name, else by the PIN, a counter sale in the store's state", async () => {
    expect(placeOfSupply({ buyer_state: 'Maharashtra' })).toBe('27-Maharashtra')
    expect(placeOfSupply({ buyer_state: 'Jammu & Kashmir', buyer_postal_code: '190001' })).toBe('01-Jammu and Kashmir')
    expect(placeOfSupply({ buyer_state: '', buyer_postal_code: '600 001' })).toBe('33-Tamil Nadu')
    expect(placeOfSupply({ buyer_state: 'Chhattisgarh', store_state_code: '22' })).toBe('22-Chhattisgarh')
    expect(placeOfSupply({ buyer_state: 'Atlantis' })).toBe('Atlantis')
    // A buyer billed apart: its GSTIN's state, else where the goods go.
    expect(placeOfSupply({ buyer_state: 'Karnataka', bill_to: { gstin: '33AAAPS1234S1ZH' } })).toBe('33-Tamil Nadu')
    expect(placeOfSupply({ buyer_state: 'Karnataka', bill_to: { gstin: null } })).toBe('29-Karnataka')
    mockMany.mockResolvedValue([{ invoice_number: 'INV-1', buyer_state: 'Kerala', buyer_postal_code: null, store_state_code: null }] as any)
    expect((await loadGstInvoices('2026-11-01', '2026-11-30'))[0].place_of_supply).toBe('32-Kerala')
    expect(mockMany.mock.calls[0][0]).toContain('a.postal_code AS buyer_postal_code')
  })

  it('says how many are not paid yet and lists the refunds of the period, split by rate', async () => {
    serveInvoices([{ ...INVOICES[0], paid: false }, ...INVOICES.slice(1).map(r => ({ ...r, paid: true }))], REFUNDS)
    const r = await getGstr1('2026-11-01', '2026-11-30')
    expect(r.summary.unpaidCount).toBe(1)
    expect(r.summary.totalTax).toBe(360)
    expect(r.refunds.map(x => [x.invoice_number, x.amount, x.full])).toEqual([['JS/2', 295, false], ['JS/8', 1180, true]])
    expect(r.refunds[0].lines).toEqual([{ rate: 18, taxable: 250, cgst: 22.5, sgst: 22.5, igst: 0 }])
    expect(r.refunds[1].lines.map(l => l.rate)).toEqual([12, 18])
    expect((await getGstr1('2026-11-01', '2026-11-30', ['offline'])).refunds).toEqual([])
  })

  it('splits a refund in proportion to the invoice and never past it', () => {
    expect(splitRefund(59, 118, [{ rate: 18, taxable: 100, cgst: 9, sgst: 9, igst: 0 }])).toEqual([{ rate: 18, taxable: 50, cgst: 4.5, sgst: 4.5, igst: 0 }])
    expect(splitRefund(500, 118, [{ rate: 5, taxable: 100, igst: 5 }])).toEqual([{ rate: 5, taxable: 100, cgst: 0, sgst: 0, igst: 5 }])
    expect(splitRefund(10, 0, null)).toEqual([])
  })

  it('the export carries the refunds with the credit-note sentence, and the unpaid count', async () => {
    serveInvoices([{ ...INVOICES[0], paid: false }, ...INVOICES.slice(1)], REFUNDS)
    const out = await runExport(GSTR1_EXPORT, admin, {
      options: { format: 'csv', scope: 'filtered', columns: ['invoice_number', 'total_amount'], filters: {}, range: { from: '2026-11-01', to: '2026-11-30' }, branding: { ...DEFAULT_BRANDING } },
    })
    const csv = Buffer.from(await new Response(out.body).arrayBuffer()).toString('utf8')
    expect(csv).toContain('Refunded in this period (2)')
    expect(csv).toContain('JS/2,2026-11-05,2026-11-20,295.00,18,250.00,22.50,22.50,0.00,')
    expect(csv).toContain('JS/8,2026-10-30,2026-11-21,1180.00,12,')
    expect(csv).toContain('Refunded in full')
    expect(csv).toContain('Your accountant enters a credit note for each.')
    expect(csv).toContain('Not paid yet (they count: GST is due with the invoice),1')
  })

  it('the list says which goods came back unpaid, all or some, with the value and tax of those goods', async () => {
    const lines = [{ rate: 18, taxable: 254.238, cgst: 22.881, sgst: 22.881, igst: 0 }]
    const back = { invoice_date: '2026-11-05', source: 'offline', total_amount: '1000', unpaid: true, lines }
    serveInvoices(INVOICES, [
      { ...back, invoice_number: 'JS/3', refunded_at: '2026-11-22T09:30:00Z', amount: '300', full: false, left_out: false },
      { ...back, invoice_number: 'JS/4', refunded_at: '2026-11-23T09:30:00Z', amount: '1000', full: true, left_out: true },
    ])
    const r = await getGstr1('2026-11-01', '2026-11-30')
    expect(r.refunds.map(x => [x.invoice_number, x.unpaid, x.amount, x.lines])).toEqual([
      ['JS/3', true, 300, [{ rate: 18, taxable: 254.24, cgst: 22.88, sgst: 22.88, igst: 0 }]],
      ['JS/4', true, 1000, [{ rate: 18, taxable: 254.24, cgst: 22.88, sgst: 22.88, igst: 0 }]],
    ])
    const out = await runExport(GSTR1_EXPORT, admin, {
      options: { format: 'csv', scope: 'filtered', columns: ['invoice_number', 'total_amount'], filters: {}, range: { from: '2026-11-01', to: '2026-11-30' }, branding: { ...DEFAULT_BRANDING } },
    })
    const csv = Buffer.from(await new Response(out.body).arrayBuffer()).toString('utf8')
    expect(csv).toContain('JS/3,2026-11-05,2026-11-22,300.00,18,254.24,22.88,22.88,0.00,Some goods came back unpaid')
    expect(csv).toContain('JS/4,2026-11-05,2026-11-23,1000.00,18,254.24,22.88,22.88,0.00,All goods came back unpaid; Invoice not in the totals')
  })

  it('e-Invoice: only an invoice to a buyer with a GSTIN waits for an IRN', async () => {
    serveInvoices()
    const out = await runExport(IRN_EXPORT, admin, {
      options: { format: 'csv', scope: 'filtered', columns: ['invoice_number', 'irn'], filters: {}, range: { from: '2026-11-01', to: '2026-11-30' }, branding: { ...DEFAULT_BRANDING } },
    })
    const csv = Buffer.from(await new Response(out.body).arrayBuffer()).toString('utf8')
    expect(csv).toContain('IRN pending,1')
  })

  it('e-Invoice: none is made for a bill without GST, whoever the buyer', async () => {
    const free = { ...inv('JS/5', 'online', 400, '22BBBBB1111B1Z5'), cgst_amount: '0.00', sgst_amount: '0.00', igst_amount: '0.00', total_amount: '400.00' }
    serveInvoices([...INVOICES, free])
    const file = async (irn?: string) => {
      const out = await runExport(IRN_EXPORT, admin, {
        options: { format: 'csv', scope: 'filtered', columns: ['invoice_number', 'type'], filters: irn ? { irn: [irn] } : {}, range: { from: '2026-11-01', to: '2026-11-30' }, branding: { ...DEFAULT_BRANDING } },
      })
      return Buffer.from(await new Response(out.body).arrayBuffer()).toString('utf8')
    }
    const all = await file()
    expect(all).toContain('JS/5,B2B')
    expect(all).toContain('IRN pending,1')
    const pending = await file('pending')
    expect(pending).toContain('JS/1,B2B')
    expect(pending).not.toContain('JS/5')
  })

  it('names the GSTIN of a registered buyer beside the refund: the credit note is made out to it', async () => {
    serveInvoices(INVOICES, [{ ...REFUNDS[0], buyer_gstin: null }, { ...REFUNDS[1], buyer_gstin: '22BBBBB1111B1Z5' }])
    const r = await getGstr1('2026-11-01', '2026-11-30')
    expect(r.refunds.map(x => x.buyer_gstin)).toEqual([undefined, '22BBBBB1111B1Z5'])
    const out = await runExport(GSTR1_EXPORT, admin, {
      options: { format: 'csv', scope: 'filtered', columns: ['invoice_number'], filters: {}, range: { from: '2026-11-01', to: '2026-11-30' }, branding: { ...DEFAULT_BRANDING } },
    })
    const csv = Buffer.from(await new Response(out.body).arrayBuffer()).toString('utf8').replace(/\r/g, '')
    expect(csv).toContain('IGST,Note,Buyer GSTIN\n')
    expect(csv).toMatch(/JS\/2,.*,,\n/)
    // On each of its rates.
    expect(csv.match(/^JS\/8,.*,22BBBBB1111B1Z5$/gm)).toHaveLength(2)
  })
})

describe('GSTR-3B', () => {
  it('builds the tables from outward totals and rate lines', () => {
    const r = computeGstr3b(
      { total_taxable: '1500', total_cgst: '90', total_sgst: '90', total_igst: '90', invoice_count: 3 },
      [
        { gst_rate: '18', is_igst: false, b2c: true, taxable: '1000', cgst: '90', sgst: '90', igst: '0' },
        { gst_rate: '18', is_igst: true, b2c: true, taxable: '300', igst: '54' },
        { gst_rate: '18', is_igst: true, b2c: false, taxable: '200', igst: '36' },
      ],
      { business_gstin: '22AAAAA0000A1Z5', business_legal_name: 'Test' },
      { from: '2026-11-01', to: '2026-11-30' }
    )
    expect(r.summary.totalTax).toBe(270)
    expect(r.table32.supplies).toEqual([{ gstRate: 18, taxableValue: 300, igst: 54 }])
    expect(r.summary.byGstRate).toEqual([
      { gstRate: 18, isIgst: false, taxable: 1000, cgst: 90, sgst: 90, igst: 0 },
      { gstRate: 18, isIgst: true, taxable: 500, cgst: 0, sgst: 0, igst: 90 },
    ])
    expect(r.table6.igst.cashPaid).toBe(90)
  })

  it('pushes the source filter into its queries and the export carries the same totals', async () => {
    mockOne.mockResolvedValue({ total_taxable: '1700', total_cgst: '153', total_sgst: '153', total_igst: '0', invoice_count: 3 })
    mockMany.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT DISTINCT o.source')) return [{ source: 'online' }, { source: 'offline' }, { source: 'cash_sale' }] as any
      if (sql.includes('site_settings')) return [{ key: 'business_gstin', value: '22AAAAA0000A1Z5' }] as any
      return [{ gst_rate: 18, is_igst: false, b2c: true, taxable: '1700', cgst: '153', sgst: '153', igst: '0' }] as any
    })
    const page = await getGstr3b('2026-11-01', '2026-11-30', ['online', 'offline'])
    expect(mockOne.mock.calls[0][0]).toContain('inv.source = ANY($3::text[])')
    expect(mockOne.mock.calls[0][1]).toEqual(['2026-11-01', '2026-11-30', ['online', 'offline']])
    expect(page.summary.totalTax).toBe(306)
    const out = await runExport(GSTR3B_EXPORT, admin, {
      options: { format: 'csv', scope: 'filtered', columns: ['gstRate', 'supply', 'taxable', 'igst', 'cgst', 'sgst', 'totalTax'], filters: { sources: ['online', 'offline'] }, range: { from: '2026-11-01', to: '2026-11-30' }, branding: { ...DEFAULT_BRANDING } },
    })
    const csv = Buffer.from(await new Response(out.body).arrayBuffer()).toString('utf8')
    expect(csv).toContain('Total tax payable,306.00')
    expect(csv).toContain('1700.00,0.00,153.00,153.00,0.00')
    // How the tax is paid (through ITC, in cash) is not the store's to say; the note says where the ITC stands.
    expect(csv).toMatch(/6\. Payment of tax\r?\nTax head,Tax payable\r?\nIGST,0\.00\r?\nCGST,153\.00\r?\nSGST,153\.00\r?\nCESS,0\.00\r?\n/)
    expect(csv).not.toMatch(/Paid (through|in)/)
    expect(csv).toMatch(/Total tax payable,306\.00\r?\n\r?\nNote \(Table 4 — ITC\): Input Tax Credit values are shown in the ITC Ledger tab of the GST page\. .*Verify with purchase invoices before filing\./)
  })
})

describe('sales abroad', () => {
  const goods = (taxable: number, rate: number, igst: number, hsn: string) => ({ ...item(taxable, rate, hsn), cgst_amount: 0, sgst_amount: 0, igst_amount: igst })
  const abroad = (no: string, over: Partial<GstInvoice>): GstInvoice => ({ ...inv(no, 'online', 0), is_igst: true, cgst_amount: 0, sgst_amount: 0, buyer_state: 'New York', total_amount: '3859.00', ...over })
  // Lathes at 18% and a book at 5%, with 500 for the parcel; the same under a letter of undertaking, not shipped yet.
  const TAXED = abroad('JS/20', {
    export_type: 'igst', taxable_amount: '3390.76', igst_amount: '468.24', export_port_code: 'INMAA1', export_shipping_bill_no: '1234567', export_shipping_bill_date: '2026-11-07',
    items: [goods(2297.71, 18, 413.59, '8458'), goods(1093.05, 5, 54.65, '4901')],
  })
  const FREE = abroad('JS/21', { export_type: 'lut', taxable_amount: '3859.00', igst_amount: '0.00', items: [goods(2711.3, 0, 0, '8458'), goods(1147.7, 0, 0, '4901')] })
  const file = async (def: typeof GSTR1_EXPORT, columns: string[], filters: Record<string, string[]> = {}) => {
    const out = await runExport(def, admin, { options: { format: 'csv', scope: 'filtered', columns, filters, range: { from: '2026-11-01', to: '2026-11-30' }, branding: { ...DEFAULT_BRANDING } } })
    return Buffer.from(await new Response(out.body).arrayBuffer()).toString('utf8').replace(/\r/g, '')
  }

  it('stand in table 6A by invoice and rate, in the totals and the HSN summary, and in no other table', async () => {
    serveInvoices([...INVOICES, TAXED, FREE])
    const r = await getGstr1('2026-11-01', '2026-11-30')
    const bill = { portCode: 'INMAA1', shippingBillNo: '1234567', shippingBillDate: '2026-11-07' }
    const none = { portCode: null, shippingBillNo: null, shippingBillDate: null }
    expect(r.table6a).toEqual([
      { exportType: 'WPAY', invoiceNumber: 'JS/20', invoiceDate: '2026-11-05', invoiceValue: 3859, ...bill, rate: 5, taxable: 1093.05, igst: 54.65 },
      { exportType: 'WPAY', invoiceNumber: 'JS/20', invoiceDate: '2026-11-05', invoiceValue: 3859, ...bill, rate: 18, taxable: 2297.71, igst: 413.59 },
      { exportType: 'WOPAY', invoiceNumber: 'JS/21', invoiceDate: '2026-11-05', invoiceValue: 3859, ...none, rate: 0, taxable: 3859, igst: 0 },
    ])
    expect(r.exports.map(x => [x.invoice_number, x.place_of_supply])).toEqual([['JS/20', '96 Other Countries'], ['JS/21', '96 Other Countries']])
    expect([...r.b2b, ...r.b2c].map(x => x.invoice_number)).toEqual(['JS/1', 'JS/2', 'JS/3', 'JS/4'])
    expect(r.summary).toMatchObject({ totalInvoices: 6, b2bCount: 1, b2cCount: 3, exportCount: 2, totalTaxable: 9249.76, totalCgst: 180, totalSgst: 180, totalIgst: 468.24, totalTax: 828.24, totalInvoiceValue: 10078 })
    // Goods without tax are 0% in the HSN summary, not 18%.
    expect(r.hsnSummary.filter(h => h.hsnCode === '8458').map(h => [h.gstRate, h.taxableVal, h.igstAmt])).toEqual([[18, 2297.71, 413.59], [0, 2711.3, 0]])
    expect(r.hsnSummary.reduce((s, h) => s + h.taxableVal, 0)).toBeCloseTo(9249.76, 2)
  })

  it('add up to the invoice in table 6A when goods match no product', () => {
    const rows = exportTable([abroad('JS/22', { export_type: 'igst', total_amount: '3600.00', taxable_amount: '3233.19', items: [goods(1800, 18, 324, '8458'), goods(856.29, 5, 42.81, '4901')] })])
    expect(rows.map(r => [r.rate, r.taxable, r.igst])).toEqual([[0, 576.9, 0], [5, 856.29, 42.81], [18, 1800, 324]])
  })

  it('are a table of their own in the GSTR-1 file, which has none in a period without them', async () => {
    serveInvoices([...INVOICES, TAXED, FREE])
    const csv = await file(GSTR1_EXPORT, ['invoice_number', 'taxable_amount'])
    expect(csv).toContain(
      'Export Type,Invoice No,Invoice Date,Invoice Value,Port Code,Shipping Bill No,Shipping Bill Date,GST Rate,Taxable Value,IGST\n' +
        'WPAY,JS/20,2026-11-05,3859.00,INMAA1,1234567,2026-11-07,5,1093.05,54.65\n' +
        'WPAY,JS/20,2026-11-05,3859.00,INMAA1,1234567,2026-11-07,18,2297.71,413.59\n' +
        'WOPAY,JS/21,2026-11-05,3859.00,,,,0,3859.00,0.00\n' +
        'Total,,,,,,,,7249.76,468.24\n'
    )
    // Left out of the file, they are still named: a choice saved before there was such a table.
    const old = await file(GSTR1_EXPORT, ['invoice_number', 'taxable_amount'], { sections: ['b2b', 'b2c', 'hsn', 'sources', 'refunds'] })
    expect(old).not.toContain('WPAY')
    expect(old).toContain('Export invoices (their table is left out),2')
    for (const s of ['Export invoices,2', 'B2C invoices,3', 'Taxable value,9249.76', 'IGST,468.24']) expect(csv).toContain(s)
    serveInvoices()
    expect(await file(GSTR1_EXPORT, ['invoice_number', 'taxable_amount'])).not.toMatch(/export/i)
  })

  it('wait for an IRN like an invoice to a buyer with a GSTIN', async () => {
    serveInvoices([...INVOICES, { ...TAXED, irn: 'abc' }, FREE])
    const csv = await file(IRN_EXPORT, ['invoice_number', 'type', 'irn_status'])
    expect(csv).toContain('JS/21,Export,No IRN')
    expect(csv).toContain('IRN generated,1')
    // JS/1 to a business, JS/21 abroad.
    expect(csv).toContain('IRN pending,2')
  })

  it('are 3.1(b) of GSTR-3B: not in 3.1(a) or 3.2, their IGST among the tax to pay', async () => {
    const outward = { total_taxable: '8649.76', total_cgst: '90', total_sgst: '90', total_igst: '540.24', export_taxable: '7249.76', export_igst: '468.24', invoice_count: 4 }
    const rates = [
      { gst_rate: '0', is_igst: true, b2c: true, exported: true, taxable: '3859', cgst: '0', sgst: '0', igst: '0' },
      { gst_rate: '5', is_igst: true, b2c: true, exported: true, taxable: '1093.05', cgst: '0', sgst: '0', igst: '54.65' },
      { gst_rate: '18', is_igst: false, b2c: true, exported: false, taxable: '1000', cgst: '90', sgst: '90', igst: '0' },
      { gst_rate: '18', is_igst: true, b2c: true, exported: false, taxable: '400', cgst: '0', sgst: '0', igst: '72' },
      { gst_rate: '18', is_igst: true, b2c: true, exported: true, taxable: '2297.71', cgst: '0', sgst: '0', igst: '413.59' },
    ]
    const r = computeGstr3b(outward, rates, {}, { from: '2026-11-01', to: '2026-11-30' })
    expect(r.table31.outwardTaxable).toEqual({ taxableValue: 1400, integratedTax: 72, centralTax: 90, stateTax: 90, cess: 0 })
    expect(r.table31.zeroRated).toEqual({ taxableValue: 7249.76, integratedTax: 468.24, cess: 0 })
    expect(r.table32.supplies).toEqual([{ gstRate: 18, taxableValue: 400, igst: 72 }])
    expect(r.table6.igst.tax).toBe(540.24)
    expect(r.summary).toMatchObject({ totalTaxable: 8649.76, totalTax: 720.24 })
    expect(r.summary.byGstRate.map(x => [x.gstRate, x.exported ? 'export' : x.isIgst ? 'inter' : 'intra', x.taxable, x.igst])).toEqual([
      [0, 'export', 3859, 0], [5, 'export', 1093.05, 54.65], [18, 'intra', 1000, 0], [18, 'inter', 400, 72], [18, 'export', 2297.71, 413.59],
    ])

    mockOne.mockResolvedValue(outward)
    mockMany.mockImplementation(async (sql: string) => (/site_settings/.test(sql) ? [] : /DISTINCT o\.source/.test(sql) ? [{ source: 'online' }] : rates) as any)
    const csv = await file(GSTR3B_EXPORT, ['gstRate', 'supply', 'taxable', 'igst'])
    expect(csv).toContain('Nature of supplies,Taxable Value,Integrated Tax,Central Tax,State/UT Tax,Cess\n(a) Other than zero rated,1400.00,72.00,90.00,90.00,0.00\n(b) Zero rated (exports),7249.76,468.24,,,0.00\n')
    expect(csv).toContain('18,Export,2297.71,413.59\n')
  })

  it('are named on their refund: its credit note is an export too', async () => {
    serveInvoices([FREE], [{ ...REFUNDS[0], invoice_number: 'JS/21', export_type: 'lut', lines: [{ rate: 0, taxable: 3859, cgst: 0, sgst: 0, igst: 0 }], total_amount: '3859', amount: '3859', full: true }])
    expect(await file(GSTR1_EXPORT, ['invoice_number'])).toMatch(/JS\/21,2026-11-05,2026-11-20,3859\.00,0,3859\.00,0\.00,0\.00,0\.00,Export; Refunded in full/)
  })
})

describe('ITC ledger export', () => {
  const line = (po: string, supplier: string, gstin: string | null, claimable: boolean, taxable: string, tax: string) => ({
    po_id: po, po_number: po, grn_number: `GRN-${po}`, received_date: '2026-12-26', supplier_id: supplier, supplier_name: supplier, supplier_gstin: gstin, claimable,
    product_name: 'Pencil', sku: 'P', quantity: '4.000', unit_cost: '10.00', tax_rate: '18', taxable_amount: taxable, tax_amount: tax, po_status: 'partial',
  })
  const file = async (filters: Record<string, boolean>, columns: string[]) => {
    mockMany.mockImplementation(async (sql: string) => (/FROM grns g/.test(sql) ? [line('PO-1', 'Without', null, false, '40.00', '7.20'), line('PO-2', 'With', '33AABCU9603R1ZX', true, '500.00', '90.00')] : []) as any)
    const out = await runExport(ITC_EXPORT, admin, { options: { format: 'csv', scope: 'filtered', columns, filters, range: { from: '2026-12-01', to: '2026-12-31' }, branding: { ...DEFAULT_BRANDING } } })
    return Buffer.from(await new Response(out.body).arrayBuffer()).toString('utf8')
  }

  it('writes the day the goods came in, and the tax of a supplier without a GSTIN in a column and a sum of its own', async () => {
    const csv = await file({ gstin_only: false }, defaultColumns(ITC_EXPORT.columns as any))
    expect(csv).toContain('PO No,Received on,Supplier GSTIN,Supplier,Product,Qty,Unit Cost,GST %,Taxable,ITC,"Without GSTIN, not claimable"')
    expect(csv).toContain('PO-1,2026-12-26,,Without,Pencil,4,10.00,18,40.00,,7.20')
    expect(csv).toContain('PO-2,2026-12-26,33AABCU9603R1ZX,With,Pencil,4,10.00,18,500.00,90.00,')
    expect(csv).toContain('Total taxable purchases,540.00')
    expect(csv).toContain('Total ITC claimable,90.00')
    expect(csv).toContain('"Without GSTIN, not claimable",7.20')
  })

  it("still gives a preset of before the day, and only claimable tax under its 'ITC'", async () => {
    const csv = await file({ gstin_only: true }, ['po_number', 'order_date', 'taxable_amount', 'tax_amount'])
    expect(csv).toContain('PO-2,2026-12-26,500.00,90.00')
    expect(csv).not.toContain('PO-1')
    expect(csv).toContain('"Without GSTIN, not claimable",0.00')
  })
})

describe('services and product add-ons in the returns', () => {
  it('groups a 99xx line under UQC NA, apart from goods at the same rate', () => {
    const svc = { ...item(100, 18, '9987'), uqc: 'NA', product_name: 'Installation' }
    const rows = buildHsnSummary([{ ...inv('JS/9', 'online', 1000), items: [item(1000), svc] }])
    expect(rows.map(r => [r.hsnCode, r.uqc]).sort()).toEqual([['6109', 'NOS'], ['9987', 'NA']])
  })

  it('counts the pieces of a pack only where the unit code counts pieces', () => {
    const boxes = (uqc: string) => ({ ...item(1000), uqc, quantity: 3, pieces: 30 })
    const rows = buildHsnSummary([{ ...inv('JS/10', 'online', 3000), items: [boxes('NOS'), boxes('pcs'), boxes('BOX')] }])
    expect(rows.map(r => [r.uqc, r.qty])).toEqual([['NOS', 30], ['pcs', 30], ['BOX', 3]])
  })

  it('reads order_item_addons into the order lines, with SAC lines as NA', async () => {
    mockMany.mockResolvedValue([] as any)
    await loadGstInvoices('2026-11-01', '2026-11-30')
    const sql = mockMany.mock.calls[0][0] as string
    expect(sql).toContain('FROM order_item_addons ad WHERE ad.order_id = o.id')
    expect(sql).toContain('UNION ALL')
    expect(sql).toContain("LIKE '99%' THEN 'NA'")
  })

  it('counts add-ons in the GSTR-3B rate lines', async () => {
    mockOne.mockResolvedValue({} as any)
    mockMany.mockResolvedValue([] as any)
    await getGstr3b('2026-11-01', '2026-11-30')
    expect(mockMany.mock.calls[0][0]).toContain('FROM order_item_addons ad WHERE inv.kind')
  })
})
