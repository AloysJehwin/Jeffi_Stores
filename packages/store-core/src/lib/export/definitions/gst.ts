import 'server-only'
import { needsEInvoice } from '@jeffi/gst'
import { zonedToday } from '@jeffi/i18n'
import { buildHsnSummary, bySource, getGstr1, getGstr3b, gstSourceLabel, invoicedSources, itcSummary, loadItcRows, summarizeGstr1, type GstInvoice, type GstRefund } from '@/lib/gst/returns'
import { defineExport, type ExportDefinition, type ExportRunContext, type ExportSection } from '../define'
import { narrowed, type DateRange, type ExportColumn, type ExportFilter } from '../types'

// GST compliance exports. Each calls the same function as the GST page's API with the same period
// and revenue sources, so the exported totals are the page's totals; unticking a source (e.g. cash
// sales) recomputes every table and total without it.

const SCOPE = 'gst:read'

function monthToDate(timeZone: string): Required<DateRange> {
  const today = zonedToday(timeZone)
  return { from: `${today.slice(0, 8)}01`, to: today }
}

const period = (ctx: ExportRunContext): Required<DateRange> => {
  const d = monthToDate(ctx.region.timeZone)
  return { from: ctx.range.from ?? d.from, to: ctx.range.to ?? ctx.range.from ?? d.to }
}

function rangeFromQuery(q: URLSearchParams): DateRange | undefined {
  const from = q.get('from') ?? undefined
  const to = q.get('to') ?? undefined
  return from || to ? { from, to } : undefined
}

async function sourcesFilter(): Promise<ExportFilter> {
  const sources = await invoicedSources().catch(() => [] as string[])
  const opts = (sources.length ? sources : ['online', 'offline', 'business', 'cash_sale']).map(s => ({ value: s, label: gstSourceLabel(s) }))
  return { key: 'sources', label: 'Revenue sources', kind: 'multi', options: opts, help: 'Untick a source to leave its invoices out; every table and total is recomputed.' }
}

/** Sources ticked in the dialog (null = all of them). */
async function pickedSources(ctx: ExportRunContext): Promise<string[] | null> {
  return narrowed(await sourcesFilter(), ctx.filters)
}

const filename = (base: string) => (ctx: ExportRunContext) => {
  const p = period(ctx)
  return `${base}_${p.from}_to_${p.to}`
}

const money = (key: string, label: string, total = true): ExportColumn => ({ key, label, type: 'money', total: total ? 'sum' : undefined })

const INVOICE_COLS: ExportColumn[] = [
  { key: 'invoice_number', label: 'Invoice No', id: true, width: 1.3 },
  { key: 'invoice_date', label: 'Invoice Date', type: 'date', id: true },
  { key: 'buyer_gstin', label: 'Buyer GSTIN', id: true, width: 1.4 },
  { key: 'customer_name', label: 'Customer', width: 1.5 },
  { key: 'place_of_supply', label: 'Place of supply' },
  { key: 'type', label: 'Invoice type' },
  { key: 'source', label: 'Revenue source' },
  { key: 'supply', label: 'Supply', optional: true },
  money('taxable_amount', 'Taxable Value'),
  money('cgst_amount', 'CGST'),
  money('sgst_amount', 'SGST'),
  money('igst_amount', 'IGST'),
  money('total_tax', 'Total Tax'),
  money('total_amount', 'Invoice Value'),
  { key: 'order_number', label: 'Order / sale no', optional: true },
  { key: 'irn', label: 'IRN', optional: true, width: 2 },
  { key: 'irn_ack_no', label: 'IRN Ack No', optional: true },
]

const invoiceRow = (r: GstInvoice) => ({
  ...r,
  type: r.export_type ? 'Export' : r.buyer_gstin ? 'B2B' : 'B2C',
  source: gstSourceLabel(r.source ?? 'online'),
  supply: r.is_igst ? 'Inter-State' : 'Intra-State',
  total_tax: (parseFloat(String(r.cgst_amount || 0)) + parseFloat(String(r.sgst_amount || 0)) + parseFloat(String(r.igst_amount || 0))).toFixed(2),
})

// Table 6A. The invoice's value is on each of its lines, so that column has no total.
const EXPORT_COLS: ExportColumn[] = [
  { key: 'exportType', label: 'Export Type', id: true },
  { key: 'invoiceNumber', label: 'Invoice No', id: true, width: 1.3 },
  { key: 'invoiceDate', label: 'Invoice Date', type: 'date', id: true },
  money('invoiceValue', 'Invoice Value', false),
  { key: 'portCode', label: 'Port Code' },
  { key: 'shippingBillNo', label: 'Shipping Bill No' },
  { key: 'shippingBillDate', label: 'Shipping Bill Date', type: 'date' },
  { key: 'rate', label: 'GST Rate', type: 'percent' },
  money('taxable', 'Taxable Value'),
  money('igst', 'IGST'),
]

const HSN_COLS: ExportColumn[] = [
  { key: 'hsnCode', label: 'HSN Code', id: true },
  { key: 'gstRate', label: 'GST Rate', type: 'percent' },
  { key: 'uqc', label: 'UQC' },
  { key: 'qty', label: 'Quantity', type: 'number', total: 'sum' },
  money('taxableVal', 'Taxable Value'),
  money('cgstAmt', 'CGST'),
  money('sgstAmt', 'SGST'),
  money('igstAmt', 'IGST'),
  money('totalTax', 'Total Tax'),
]

const SOURCE_COLS: ExportColumn[] = [
  { key: 'label', label: 'Revenue source', id: true },
  { key: 'invoices', label: 'Invoices', type: 'int', total: 'sum' },
  money('taxable', 'Taxable Value'),
  money('tax', 'Tax'),
  money('total', 'Invoice Value'),
]

const REFUND_COLS: ExportColumn[] = [
  { key: 'invoice_number', label: 'Invoice No', id: true, width: 1.3 },
  { key: 'invoice_date', label: 'Invoice Date', type: 'date', id: true },
  { key: 'refunded_at', label: 'Refunded on', type: 'date' },
  money('amount', 'Amount'),
  { key: 'gstRate', label: 'GST Rate', type: 'percent' },
  money('taxable', 'Taxable Value'),
  money('cgst', 'CGST'),
  money('sgst', 'SGST'),
  money('igst', 'IGST'),
  { key: 'note', label: 'Note', width: 1.6 },
  { key: 'buyer_gstin', label: 'Buyer GSTIN', width: 1.4 },
]

// One row per refund and rate; the amount and the note sit on its first row, so the amount column adds up.
const refundRows = (refunds: GstRefund[]) =>
  refunds.flatMap(r => {
    const back = r.unpaid ? `${r.full ? 'All' : 'Some'} goods came back unpaid` : r.full && 'Refunded in full'
    const note = [r.export_type && 'Export', back, r.left_out && 'Invoice not in the totals'].filter(Boolean).join('; ')
    return (r.lines.length ? r.lines : [null]).map((l, i) => ({
      invoice_number: r.invoice_number,
      invoice_date: r.invoice_date,
      refunded_at: r.refunded_at,
      amount: i ? null : r.amount,
      gstRate: l?.rate ?? null,
      taxable: l?.taxable ?? null,
      cgst: l?.cgst ?? null,
      sgst: l?.sgst ?? null,
      igst: l?.igst ?? null,
      note: i ? '' : note,
      buyer_gstin: r.buyer_gstin,
    }))
  })

const GSTR1_SECTIONS: ExportFilter = {
  key: 'sections',
  label: 'Tables',
  kind: 'multi',
  options: [
    { value: 'b2b', label: 'B2B invoices' },
    { value: 'b2c', label: 'B2C invoices' },
    { value: 'exports', label: 'Exports (table 6A)' },
    { value: 'hsn', label: 'HSN summary' },
    { value: 'sources', label: 'Revenue by source' },
    { value: 'refunds', label: 'Refunded in this period' },
  ],
}

const wants = (ctx: ExportRunContext, f: ExportFilter, v: string) => {
  const picked = narrowed(f, ctx.filters)
  return !picked || picked.includes(v)
}

export const GSTR1_EXPORT = defineExport({
  key: 'gst.gstr1',
  title: 'GSTR-1',
  noun: 'Invoices',
  scope: SCOPE,
  columns: INVOICE_COLS,
  filters: async () => [await sourcesFilter(), GSTR1_SECTIONS],
  scopes: ['filtered'],
  dateRange: { label: 'Return period' },
  rangeFromQuery,
  filename: filename('GSTR1'),
  count: async ctx => {
    const p = period(ctx)
    return (await getGstr1(p.from, p.to, await pickedSources(ctx))).summary.totalInvoices
  },
  sections: async ctx => {
    const p = period(ctx)
    const r = await getGstr1(p.from, p.to, await pickedSources(ctx))
    const rows = [...r.b2b, ...r.b2c, ...r.exports]
    const s = summarizeGstr1(rows)
    const out: ExportSection[] = []
    if (wants(ctx, GSTR1_SECTIONS, 'b2b')) out.push({ key: 'b2b', title: `B2B Invoices (${r.b2b.length})`, rows: r.b2b.map(invoiceRow) })
    if (wants(ctx, GSTR1_SECTIONS, 'b2c')) out.push({ key: 'b2c', title: `B2C Invoices (${r.b2c.length})`, rows: r.b2c.map(invoiceRow) })
    if (r.exports.length && wants(ctx, GSTR1_SECTIONS, 'exports')) out.push({ key: 'exports', title: `Exports, table 6A (${r.exports.length})`, columns: EXPORT_COLS, rows: r.table6a })
    if (wants(ctx, GSTR1_SECTIONS, 'hsn')) out.push({ key: 'hsn', title: 'HSN Summary', columns: HSN_COLS, rows: buildHsnSummary(rows) })
    if (wants(ctx, GSTR1_SECTIONS, 'sources')) out.push({ key: 'sources', title: 'Revenue by Source', columns: SOURCE_COLS, rows: bySource(rows) })
    if (!out.length) out.push({ key: 'none', title: 'GSTR-1', rows: [], totals: null })
    out[out.length - 1].summary = [
      { label: 'Invoices', value: s.totalInvoices, type: 'int' },
      { label: 'B2B invoices', value: s.b2bCount, type: 'int' },
      { label: 'B2C invoices', value: s.b2cCount, type: 'int' },
      ...(s.exportCount ? [{ label: wants(ctx, GSTR1_SECTIONS, 'exports') ? 'Export invoices' : 'Export invoices (their table is left out)', value: s.exportCount, type: 'int' as const }] : []),
      { label: 'Taxable value', value: s.totalTaxable, type: 'money' },
      { label: 'CGST', value: s.totalCgst, type: 'money' },
      { label: 'SGST', value: s.totalSgst, type: 'money' },
      { label: 'IGST', value: s.totalIgst, type: 'money' },
      { label: 'Total tax', value: s.totalTax, type: 'money' },
      { label: 'Invoice value', value: s.totalInvoiceValue, type: 'money' },
      ...(s.unpaidCount ? [{ label: 'Not paid yet (they count: GST is due with the invoice)', value: s.unpaidCount, type: 'int' as const }] : []),
    ]
    if (r.refunds.length && wants(ctx, GSTR1_SECTIONS, 'refunds')) {
      out.push({
        key: 'refunds',
        title: `Refunded in this period (${r.refunds.length})`,
        columns: REFUND_COLS,
        rows: refundRows(r.refunds),
        note: 'Refunds are not taken off the totals. Your accountant enters a credit note for each.',
      })
    }
    return out
  },
})

const RATE_COLS: ExportColumn[] = [
  { key: 'gstRate', label: 'GST Rate', type: 'percent', id: true },
  { key: 'supply', label: 'Supply Type', id: true },
  money('taxable', 'Taxable Value'),
  money('igst', 'IGST'),
  money('cgst', 'CGST'),
  money('sgst', 'SGST'),
  money('totalTax', 'Total Tax'),
]

const TAX_COLS: ExportColumn[] = [
  { key: 'head', label: 'Tax head', id: true },
  money('tax', 'Tax payable'),
]

export const GSTR3B_EXPORT = defineExport({
  key: 'gst.gstr3b',
  title: 'GSTR-3B',
  noun: 'Rate lines',
  scope: SCOPE,
  columns: RATE_COLS,
  filters: async () => [await sourcesFilter()],
  scopes: ['filtered'],
  dateRange: { label: 'Return period' },
  rangeFromQuery,
  filename: filename('GSTR3B'),
  count: async ctx => {
    const p = period(ctx)
    return (await getGstr3b(p.from, p.to, await pickedSources(ctx))).summary.byGstRate.length
  },
  sections: async ctx => {
    const p = period(ctx)
    const r = await getGstr3b(p.from, p.to, await pickedSources(ctx))
    const o = r.table31.outwardTaxable
    // The form's second row, for a period with exports.
    const zero = r.table31.zeroRated.taxableValue ? { ...r.table31.zeroRated, centralTax: null, stateTax: null } : null
    return [
      {
        key: 't31',
        title: '3.1 Outward taxable supplies',
        columns: [...(zero ? [{ key: 'nature', label: 'Nature of supplies', id: true, width: 2 }] : []), money('taxableValue', 'Taxable Value', false), money('integratedTax', 'Integrated Tax', false), money('centralTax', 'Central Tax', false), money('stateTax', 'State/UT Tax', false), money('cess', 'Cess', false)],
        rows: zero ? [{ nature: '(a) Other than zero rated', ...o }, { nature: '(b) Zero rated (exports)', ...zero }] : [o],
        totals: null,
      },
      {
        key: 'rates',
        title: 'Tax breakup by GST rate',
        rows: r.summary.byGstRate.map(x => ({ ...x, supply: x.exported ? 'Export' : x.isIgst ? 'Inter-State' : 'Intra-State', totalTax: Math.round((x.cgst + x.sgst + x.igst) * 100) / 100 })),
      },
      {
        key: 't32',
        title: '3.2 Inter-state supplies to unregistered persons',
        columns: [{ key: 'gstRate', label: 'GST Rate', type: 'percent', id: true }, money('taxableValue', 'Taxable Value'), money('igst', 'IGST')],
        rows: r.table32.supplies,
      },
      {
        key: 't6',
        title: '6. Payment of tax',
        columns: TAX_COLS,
        rows: (['igst', 'cgst', 'sgst', 'cess'] as const).map(k => ({ head: k.toUpperCase(), tax: r.table6[k].tax })),
        summary: [
          { label: 'Invoices', value: r.summary.totalInvoices, type: 'int' },
          { label: 'Taxable value', value: r.summary.totalTaxable, type: 'money' },
          { label: 'Total tax payable', value: r.summary.totalTax, type: 'money' },
        ],
        note: `Note (Table 4 — ITC): ${r.table4.note}`,
      },
    ]
  },
})

const IRN_STATUS: ExportFilter = {
  key: 'irn',
  label: 'e-Invoice status',
  kind: 'multi',
  options: [
    { value: 'generated', label: 'IRN generated' },
    { value: 'pending', label: 'IRN pending' },
  ],
}

export const IRN_EXPORT = defineExport({
  key: 'gst.irn',
  title: 'e-Invoice (IRN) status',
  noun: 'Invoices',
  scope: SCOPE,
  columns: [
    { key: 'invoice_number', label: 'Invoice No', id: true, width: 1.3 },
    { key: 'invoice_date', label: 'Date', type: 'date', id: true },
    { key: 'buyer_gstin', label: 'Buyer GSTIN', id: true, width: 1.4 },
    { key: 'customer_name', label: 'Customer', width: 1.5 },
    { key: 'type', label: 'Type' },
    { key: 'source', label: 'Revenue source' },
    money('total_amount', 'Amount'),
    { key: 'irn', label: 'IRN', width: 2.2 },
    { key: 'irn_ack_no', label: 'Ack No' },
    { key: 'irn_ack_dt', label: 'Ack Date', type: 'date' },
    { key: 'irn_status', label: 'Status' },
  ],
  filters: async () => [await sourcesFilter(), IRN_STATUS],
  scopes: ['filtered'],
  dateRange: { label: 'Period' },
  rangeFromQuery,
  filename: filename('e-Invoice'),
  sections: async ctx => {
    const p = period(ctx)
    const r = await getGstr1(p.from, p.to, await pickedSources(ctx))
    const statuses = narrowed(IRN_STATUS, ctx.filters)
    const state = (x: GstInvoice) => (x.irn ? 'generated' : needsEInvoice(x) ? 'pending' : null)
    const rows = [...r.b2b, ...r.b2c, ...r.exports]
      .filter(x => !statuses || statuses.includes(state(x) ?? ''))
      .map(x => ({ ...invoiceRow(x), irn_status: x.irn_status && x.irn ? x.irn_status : x.irn ? 'generated' : 'No IRN' }))
    return [{ key: 'irn', rows, summary: [{ label: 'IRN generated', value: rows.filter(x => x.irn).length, type: 'int' }, { label: 'IRN pending', value: rows.filter(x => state(x) === 'pending').length, type: 'int' }] }]
  },
})

const NO_CLAIM = 'Without GSTIN, not claimable'
const NO_GSTIN: ExportFilter = { key: 'gstin_only', label: 'Only suppliers with a GSTIN (ITC-eligible)', kind: 'toggle', default: false }

// Goods can have come in on an order that was set back since.
const PO_STATUS: Record<string, string> = { draft: 'Draft', sent: 'Sent', partial: 'Partial', received: 'Received', cancelled: 'Cancelled' }

export const ITC_EXPORT = defineExport({
  key: 'gst.itc',
  title: 'ITC Ledger',
  noun: 'PO lines',
  scope: SCOPE,
  columns: [
    { key: 'po_number', label: 'PO No', id: true, width: 1.2 },
    // The day the goods came in; the key is the one saved presets hold.
    { key: 'order_date', label: 'Received on', type: 'date', id: true },
    { key: 'grn_number', label: 'Receipt No', optional: true, width: 1.2 },
    { key: 'supplier_gstin', label: 'Supplier GSTIN', id: true, width: 1.4 },
    { key: 'supplier_name', label: 'Supplier', width: 1.4 },
    { key: 'product_name', label: 'Product', width: 1.8 },
    { key: 'sku', label: 'SKU', optional: true },
    { key: 'quantity', label: 'Qty', type: 'number', total: 'sum' },
    money('unit_cost', 'Unit Cost', false),
    { key: 'tax_rate', label: 'GST %', type: 'percent' },
    money('taxable_amount', 'Taxable'),
    money('tax_amount', 'ITC'),
    money('no_gstin_tax', NO_CLAIM),
    { key: 'po_status', label: 'PO status', optional: true },
  ],
  filters: [NO_GSTIN],
  scopes: ['filtered'],
  dateRange: { label: 'Period' },
  rangeFromQuery,
  filename: filename('ITC'),
  sections: async ctx => {
    const p = period(ctx)
    let rows = await loadItcRows(p.from, p.to)
    if (ctx.filters.gstin_only === true) rows = rows.filter(r => r.claimable)
    const s = itcSummary(rows)
    // Tax that can't be claimed has a column of its own, so that both add up.
    const lines = rows.map(r => ({
      ...r,
      po_status: PO_STATUS[r.po_status] ?? r.po_status,
      order_date: r.received_date,
      tax_amount: r.claimable ? r.tax_amount : null,
      no_gstin_tax: r.claimable ? null : r.tax_amount,
    }))
    return [
      { key: 'lines', title: 'Line-level detail', rows: lines },
      {
        key: 'suppliers',
        title: 'By supplier',
        columns: [
          { key: 'supplierName', label: 'Supplier', id: true, width: 1.6 },
          { key: 'gstin', label: 'GSTIN', id: true, width: 1.4 },
          { key: 'poCount', label: 'POs', type: 'int', total: 'sum' },
          money('taxable', 'Taxable'),
          money('tax', 'ITC (Tax)'),
          money('no_gstin_tax', NO_CLAIM),
        ],
        rows: s.supplierSummary.map(r => ({ ...r, tax: r.claimable ? r.tax : null, no_gstin_tax: r.claimable ? null : r.tax })),
        summary: [
          { label: 'PO line items', value: s.summary.lineCount, type: 'int' },
          { label: 'Total taxable purchases', value: s.summary.totalTaxable, type: 'money' },
          { label: 'Total ITC claimable', value: s.summary.totalTax, type: 'money' },
          { label: NO_CLAIM, value: s.summary.noGstinTax, type: 'money' },
        ],
      },
    ]
  },
})

export const GST_EXPORTS: ExportDefinition[] = [GSTR1_EXPORT, GSTR3B_EXPORT, IRN_EXPORT, ITC_EXPORT]
