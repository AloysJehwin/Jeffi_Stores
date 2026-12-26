import 'server-only'
import { EXPORT_PLACE_OF_SUPPLY, orderAddressJoinSql, orderAddressSql, orderBillTo, stateFromCode, supplyStateCode, type ExportType } from '@jeffi/gst'
import { queryMany, queryOne } from '@/lib/shared/db'
import { round2 } from '@/lib/catalog/gst'
import { MARKETPLACE_LABELS } from '@/lib/marketplace/sources'
import { buyerStateCode } from '@/lib/shipping/buyer-state'
import { orderItemFactorSql, saleItemPiecesSql } from '@/lib/orders/unit-conversion'
import { itcLines } from './input-tax'
import { CASH_SALE_PAID, ORDER_PAID, STORE_STATE_CODE, gstCashSale, gstOrder, refundsInPeriod } from './invoice-set'
import { countedQuantity } from './line-quantity'

// GSTR-1 and GSTR-3B from the period's invoices as invoice-set.ts counts them: orders (every channel) and counter
// cash sales, paid or not. The GST page and its exports both call these, so an export's totals are the page's
// totals under the same period and revenue sources.

export const GST_SOURCE_LABELS: Record<string, string> = {
  online: 'Online store',
  offline: 'Offline / counter',
  business: 'B2B portal',
  cash_sale: 'Cash sales',
  ...MARKETPLACE_LABELS,
}

export const gstSourceLabel = (s: string) => GST_SOURCE_LABELS[s] ?? s.replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase())

export interface GstItem {
  product_name: string
  hsn_code: string
  uqc: string
  /** A digital product or a service bought with the goods. */
  service?: boolean | null
  gst_rate: number | string
  quantity: number | string
  /** The single pieces in it: a box of 10 is 10 (order and counter lines; add-ons give the quantity). */
  pieces?: number | string
  taxable_amount: number | string
  cgst_amount: number | string
  sgst_amount: number | string
  igst_amount: number | string
  total_price: number | string
}

export interface GstInvoice {
  kind?: 'order' | 'cash_sale'
  source?: string
  invoice_number: string
  invoice_date: string | Date
  order_number: string | null
  customer_name: string | null
  buyer_gstin: string | null
  is_igst: boolean
  taxable_amount: number | string
  cgst_amount: number | string
  sgst_amount: number | string
  igst_amount: number | string
  total_amount: number | string
  buyer_state: string | null
  buyer_postal_code?: string | null
  /** A counter sale's: the store's own state. */
  store_state_code?: string | null
  /** An order's buyer billed apart (orderBillTo), for placeOfSupply. */
  bill_to?: { gstin?: string | null } | null
  /** GSTR-1's, as placeOfSupply writes it. */
  place_of_supply?: string | null
  /** A sale abroad (orders.export_type): it stands in table 6A, never under B2B or B2C. */
  export_type?: ExportType | null
  export_port_code?: string | null
  export_shipping_bill_no?: string | null
  export_shipping_bill_date?: string | null
  irn: string | null
  irn_ack_no: string | null
  irn_ack_dt: string | Date | null
  irn_status?: string | null
  /** False while it waits for its money; it counts all the same. */
  paid?: boolean
  items: GstItem[]
}

export interface Gstr1Summary {
  totalInvoices: number
  b2bCount: number
  b2cCount: number
  exportCount: number
  totalTaxable: number
  totalCgst: number
  totalSgst: number
  totalIgst: number
  totalTax: number
  totalInvoiceValue: number
  /** Invoices not paid yet. */
  unpaidCount: number
}

export interface HsnRow {
  hsnCode: string
  gstRate: number
  uqc: string
  qty: number
  taxableVal: number
  igstAmt: number
  cgstAmt: number
  sgstAmt: number
  totalTax: number
}

export interface SourceRow {
  source: string
  label: string
  invoices: number
  taxable: number
  tax: number
  total: number
}

const num = (v: unknown) => {
  const n = parseFloat(String(v ?? '0'))
  return Number.isFinite(n) ? n : 0
}
const sum = (rows: GstInvoice[], f: keyof GstInvoice) => round2(rows.reduce((a, r) => a + num(r[f]), 0))

const isExport = (r: GstInvoice) => !!r.export_type
const isB2b = (r: GstInvoice) => !isExport(r) && !!r.buyer_gstin
const isB2c = (r: GstInvoice) => !isExport(r) && !r.buyer_gstin

/** The invoices whose source is ticked; all of them when `sources` is null. */
export function filterBySource<T extends { source?: string }>(rows: T[], sources: string[] | null): T[] {
  if (!sources) return rows
  const set = new Set(sources)
  return rows.filter(r => set.has(r.source ?? 'online'))
}

export function summarizeGstr1(rows: GstInvoice[]): Gstr1Summary {
  const cgst = sum(rows, 'cgst_amount')
  const sgst = sum(rows, 'sgst_amount')
  const igst = sum(rows, 'igst_amount')
  return {
    totalInvoices: rows.length,
    b2bCount: rows.filter(isB2b).length,
    b2cCount: rows.filter(isB2c).length,
    exportCount: rows.filter(isExport).length,
    totalTaxable: sum(rows, 'taxable_amount'),
    totalCgst: cgst,
    totalSgst: sgst,
    totalIgst: igst,
    totalTax: round2(cgst + sgst + igst),
    totalInvoiceValue: sum(rows, 'total_amount'),
    unpaidCount: rows.filter(r => r.paid === false).length,
  }
}

export function buildHsnSummary(rows: GstInvoice[]): HsnRow[] {
  const map: Record<string, { hsnCode: string; gstRate: number; uqc: string; qty: number; taxableVal: number; igst: number; cgst: number; sgst: number }> = {}
  for (const row of rows) {
    for (const item of row.items || []) {
      const uqc = item.uqc || 'NOS'
      const key = `${item.hsn_code}-${item.gst_rate}-${uqc}`
      if (!map[key]) {
        map[key] = { hsnCode: item.hsn_code || '9999', gstRate: num(item.gst_rate ?? 18), uqc, qty: 0, taxableVal: 0, igst: 0, cgst: 0, sgst: 0 }
      }
      map[key].qty += countedQuantity(item)
      map[key].taxableVal += num(item.taxable_amount)
      map[key].igst += num(item.igst_amount)
      map[key].cgst += num(item.cgst_amount)
      map[key].sgst += num(item.sgst_amount)
    }
  }
  return Object.values(map).map(h => ({
    hsnCode: h.hsnCode,
    gstRate: h.gstRate,
    uqc: h.uqc,
    qty: round2(h.qty),
    taxableVal: round2(h.taxableVal),
    igstAmt: round2(h.igst),
    cgstAmt: round2(h.cgst),
    sgstAmt: round2(h.sgst),
    totalTax: round2(h.igst + h.cgst + h.sgst),
  }))
}

/** A line of GSTR-1's table 6A: one per invoice and rate. */
export interface ExportRow {
  /** With payment of IGST, or without it (under a letter of undertaking). */
  exportType: 'WPAY' | 'WOPAY'
  invoiceNumber: string
  invoiceDate: string | Date
  /** The whole invoice's, on each of its lines. */
  invoiceValue: number
  portCode: string | null
  shippingBillNo: string | null
  shippingBillDate: string | null
  rate: number
  taxable: number
  igst: number
}

/** Pure: table 6A. */
export function exportTable(rows: GstInvoice[]): ExportRow[] {
  return rows.filter(isExport).flatMap(r => {
    const rates = new Map<number, { taxable: number; igst: number }>()
    const add = (rate: number, taxable: number, igst: number) => {
      const was = rates.get(rate) ?? { taxable: 0, igst: 0 }
      rates.set(rate, { taxable: round2(was.taxable + taxable), igst: round2(was.igst + igst) })
    }
    for (const i of r.items || []) add(num(i.gst_rate), num(i.taxable_amount), num(i.igst_amount))
    // Goods that match no product are in the order's value, not among its lines: they bear no tax.
    const unlisted = round2(num(r.taxable_amount) - [...rates.values()].reduce((s, x) => s + x.taxable, 0))
    if (unlisted > 0) add(0, unlisted, 0)
    return [...rates].sort(([a], [b]) => a - b).map(([rate, x]) => ({
      exportType: r.export_type === 'lut' ? ('WOPAY' as const) : ('WPAY' as const),
      invoiceNumber: r.invoice_number,
      invoiceDate: r.invoice_date,
      invoiceValue: num(r.total_amount),
      portCode: r.export_port_code ?? null,
      shippingBillNo: r.export_shipping_bill_no ?? null,
      shippingBillDate: r.export_shipping_bill_date ?? null,
      rate,
      ...x,
    }))
  })
}

export function bySource(rows: GstInvoice[]): SourceRow[] {
  const m = new Map<string, SourceRow>()
  for (const r of rows) {
    const s = r.source ?? 'online'
    const row = m.get(s) ?? { source: s, label: gstSourceLabel(s), invoices: 0, taxable: 0, tax: 0, total: 0 }
    row.invoices++
    row.taxable += num(r.taxable_amount)
    row.tax += num(r.cgst_amount) + num(r.sgst_amount) + num(r.igst_amount)
    row.total += num(r.total_amount)
    m.set(s, row)
  }
  return [...m.values()].map(r => ({ ...r, taxable: round2(r.taxable), tax: round2(r.tax), total: round2(r.total) })).sort((a, b) => b.total - a.total)
}

const CATS = (t: string) => `LEFT JOIN products p ON p.id = ${t}.product_id
        LEFT JOIN categories c ON c.id = p.category_id
        LEFT JOIN categories pc ON pc.id = c.parent_category_id`

// HSN as the line resolves it, without the 9999 fallback: a 99xx code is a SAC, a service (UQC NA).
const LINE_HSN = (t: string) => `COALESCE(NULLIF(${t}.hsn_code, ''), c.default_hsn_code, pc.default_hsn_code)`

const ITEM_OBJ = (t: string, pieces = `${t}.quantity`, service = 'NULL') => `json_build_object(
          'product_name', ${t}.product_name,
          'service', ${service},
          -- Lines saved without HSN fall back to the product's category default.
          'hsn_code', COALESCE(${LINE_HSN(t)}, '9999'),
          'uqc', CASE WHEN ${LINE_HSN(t)} LIKE '99%' THEN 'NA' ELSE COALESCE(NULLIF(c.default_uqc, ''), NULLIF(pc.default_uqc, ''), 'NOS') END,
          'gst_rate', COALESCE(${t}.gst_rate, 18),
          'quantity', ${t}.quantity,
          'pieces', ${pieces},
          'taxable_amount', ${t}.taxable_amount,
          'cgst_amount', ${t}.cgst_amount,
          'sgst_amount', ${t}.sgst_amount,
          'igst_amount', ${t}.igst_amount,
          'total_price', ${t}.total_price
        )`

const ITEM_JSON = (t: string, pieces?: string) => `${ITEM_OBJ(t, pieces)} ORDER BY ${t}.created_at`

// Product add-ons (warranty, install) are in the order's tax totals, so they join its lines after the items.
const ORDER_ITEMS_JSON = `(SELECT json_agg(x.j ORDER BY x.grp, x.created_at, x.id) FROM (
               SELECT 0 AS grp, oi.created_at, oi.id, ${ITEM_OBJ('oi', `oi.quantity * COALESCE(${orderItemFactorSql('oi')}, 1)`, 'oi.is_digital')} AS j FROM order_items oi ${CATS('oi')} WHERE oi.order_id = o.id
               UNION ALL
               SELECT 1, ad.created_at, ad.id, json_build_object(
                 'product_name', ad.name,
                 'service', TRUE,
                 'hsn_code', COALESCE(NULLIF(ad.hsn_code, ''), '9999'),
                 'uqc', CASE WHEN ad.hsn_code LIKE '99%' THEN 'NA' ELSE 'NOS' END,
                 'gst_rate', COALESCE(ad.gst_rate, 18),
                 'quantity', ad.quantity,
                 'taxable_amount', ad.taxable_amount,
                 'cgst_amount', ad.cgst_amount,
                 'sgst_amount', ad.sgst_amount,
                 'igst_amount', ad.igst_amount,
                 'total_price', ad.total_price)
                 FROM order_item_addons ad WHERE ad.order_id = o.id
             ) x)`

/** The lines of one order's invoice as the returns count them, for its e-invoice. */
export const loadInvoiceLines = (orderId: string): Promise<GstItem[]> =>
  queryMany<GstItem>(
    `SELECT l.* FROM orders o CROSS JOIN LATERAL json_to_recordset(${ORDER_ITEMS_JSON}) AS l(
       product_name text, hsn_code text, uqc text, service boolean, gst_rate numeric, quantity numeric, pieces numeric,
       taxable_amount numeric, cgst_amount numeric, sgst_amount numeric, igst_amount numeric, total_price numeric)
     WHERE o.id = $1`,
    [orderId]
  )

// A counter sale is supplied at the store: its place of supply is the store's own state.
const STORE_STATE = `(SELECT NULLIF(TRIM(value), '') FROM site_settings WHERE key = 'business_state' LIMIT 1)`

/** GSTR-1's place of supply as the portal writes it, '33-Tamil Nadu', by supplyStateCode: a buyer billed apart by its
 *  GSTIN, else the delivery state by name, else by PIN; a counter sale's is the store's own. The state as typed when
 *  none tells. */
export function placeOfSupply(r: Pick<GstInvoice, 'buyer_state' | 'buyer_postal_code' | 'store_state_code' | 'bill_to'>): string | null {
  const code =
    r.store_state_code || supplyStateCode({ shipTo: buyerStateCode({ state: r.buyer_state, postal_code: r.buyer_postal_code }), billTo: r.bill_to })
  // The portal keeps 'and' small: '01-Jammu and Kashmir'.
  const name = code ? stateFromCode(code).replace(/ And /g, ' and ') : ''
  return name ? `${code}-${name}` : r.buyer_state
}

/** Every invoice the returns count (with its lines) in the period: orders of all channels plus cash sales. */
export async function loadGstInvoices(from: string, to: string): Promise<GstInvoice[]> {
  const rows = await queryMany<GstInvoice & { ship_to?: Record<string, any> | null; billing_address?: unknown }>(
    `
    SELECT * FROM (
      SELECT 'order' AS kind, o.source, o.invoice_number, o.invoice_date, o.order_number, o.customer_name,
             NULLIF(TRIM(o.buyer_gstin), '') AS buyer_gstin, o.is_igst, o.taxable_amount, o.cgst_amount, o.sgst_amount,
             o.igst_amount, o.total_amount, a.state AS buyer_state, a.postal_code AS buyer_postal_code,
             NULL::text AS store_state_code, o.irn, o.irn_ack_no, o.irn_ack_dt, o.irn_status,
             ${ORDER_ITEMS_JSON} AS items, ${ORDER_PAID('o')} AS paid, to_jsonb(a) AS ship_to,
             ${orderAddressSql('o', 'billing')} AS billing_address,
             o.export_type, o.export_port_code, o.export_shipping_bill_no, o.export_shipping_bill_date::text
        FROM orders o
        ${orderAddressJoinSql('a', 'o')}
       WHERE ${gstOrder('o', '$1', '$2')}
      UNION ALL
      SELECT 'cash_sale', 'cash_sale', cs.invoice_number, cs.invoice_date, cs.sale_number,
             COALESCE(NULLIF(cs.customer_name, ''), 'Walk-in Customer'), NULL, cs.is_igst, cs.taxable_amount,
             cs.cgst_amount, cs.sgst_amount, cs.igst_amount, cs.total_amount, ${STORE_STATE}, NULL, ${STORE_STATE_CODE}, NULL, NULL, NULL, NULL,
             (SELECT json_agg(${ITEM_JSON('ci', saleItemPiecesSql())}) FROM cash_sale_items ci ${CATS('ci')} WHERE ci.sale_id = cs.id), ${CASH_SALE_PAID('cs')},
             NULL::jsonb, NULL::jsonb, NULL, NULL, NULL, NULL
        FROM cash_sales cs
       WHERE ${gstCashSale('cs', '$1', '$2')}
    ) inv
    WHERE inv.items IS NOT NULL
    ORDER BY inv.invoice_date ASC, inv.invoice_number ASC
  `,
    [from, to]
  )
  return rows.map(({ ship_to, billing_address, ...r }) => {
    const bill_to = ship_to ? orderBillTo({ ...ship_to, address_phone: ship_to.phone, billing_address, buyer_gstin: r.buyer_gstin }) : null
    return { ...r, place_of_supply: isExport(r) ? EXPORT_PLACE_OF_SUPPLY : placeOfSupply({ ...r, bill_to }) }
  })
}

export interface RefundLine {
  rate: number
  taxable: number
  cgst: number
  sgst: number
  igst: number
}

export interface GstRefund {
  invoice_number: string
  invoice_date: string | Date
  refunded_at: string | Date
  amount: number
  source: string
  /** All of the invoice's money went back; of an unpaid one, all of its goods. */
  full: boolean
  /** The invoice is not in the totals: cancelled, or refunded in full (or all back unpaid) within its month. */
  left_out: boolean
  /** Goods that came back on an order nobody had paid for: no money went back, `amount` is what was charged for them. */
  unpaid: boolean
  /** The invoice is an export: so is its credit note. */
  export_type?: ExportType | null
  /** The buyer's: the credit note to a registered one names it. */
  buyer_gstin?: string | null
  /** The taxable value and tax the refund holds, by rate. */
  lines: RefundLine[]
}

/** Pure: what a refund of `amount` holds, rate by rate, in proportion to the invoice's total. */
export function splitRefund(amount: number, total: number, lines: Partial<RefundLine>[] | null): RefundLine[] {
  const share = total > 0 ? Math.min(amount / total, 1) : 0
  return (lines ?? []).map(l => ({
    rate: num(l.rate),
    taxable: round2(num(l.taxable) * share),
    cgst: round2(num(l.cgst) * share),
    sgst: round2(num(l.sgst) * share),
    igst: round2(num(l.igst) * share),
  }))
}

/** Money that went back in the period on numbered invoices, and goods that came back unpaid: the accountant enters a credit note for each. */
export async function loadGstRefunds(from: string, to: string): Promise<GstRefund[]> {
  const rows = await queryMany<any>(refundsInPeriod('$1', '$2'), [from, to])
  return rows.map(r => ({
    invoice_number: r.invoice_number,
    invoice_date: r.invoice_date,
    refunded_at: r.refunded_at,
    amount: round2(num(r.amount)),
    source: r.source ?? 'online',
    full: !!r.full,
    left_out: !!r.left_out,
    unpaid: !!r.unpaid,
    ...(r.export_type && { export_type: r.export_type }),
    ...(r.buyer_gstin && { buyer_gstin: r.buyer_gstin }),
    // Returned goods bring their own lines; a refund holds its share of the invoice's.
    lines: r.unpaid ? splitRefund(1, 1, r.lines) : splitRefund(num(r.amount), num(r.total_amount), r.lines),
  }))
}

export interface Gstr1Report {
  period: { from: string; to: string }
  sources: string[] | null
  summary: Gstr1Summary
  /** Every source in the period, before the source filter (the page's source chips). */
  bySource: SourceRow[]
  b2b: GstInvoice[]
  b2c: GstInvoice[]
  exports: GstInvoice[]
  /** The exports by invoice and rate. */
  table6a: ExportRow[]
  hsnSummary: HsnRow[]
  /** Refunded (or come back unpaid) in this period, not taken off above. */
  refunds: GstRefund[]
}

export async function getGstr1(from: string, to: string, sources: string[] | null = null): Promise<Gstr1Report> {
  const [all, refunds] = await Promise.all([loadGstInvoices(from, to), loadGstRefunds(from, to)])
  const rows = filterBySource(all, sources)
  return {
    period: { from, to },
    sources,
    summary: summarizeGstr1(rows),
    bySource: bySource(all),
    b2b: rows.filter(isB2b),
    b2c: rows.filter(isB2c),
    exports: rows.filter(isExport),
    table6a: exportTable(rows),
    hsnSummary: buildHsnSummary(rows),
    refunds: filterBySource(refunds, sources),
  }
}

export interface RateRow {
  gstRate: number
  isIgst: boolean
  b2c: boolean
  exported: boolean
  taxable: number
  cgst: number
  sgst: number
  igst: number
}

export interface Gstr3bReport {
  period: { from: string; to: string }
  sources: string[] | null
  gstin: string
  legalName: string
  table31: {
    label: string
    /** 3.1(a): all but the exports. */
    outwardTaxable: { taxableValue: number; integratedTax: number; centralTax: number; stateTax: number; cess: number }
    /** 3.1(b): the exports. */
    zeroRated: { taxableValue: number; integratedTax: number; cess: number }
  }
  table32: { label: string; supplies: { gstRate: number; taxableValue: number; igst: number }[] }
  table4: { label: string; note: string; itcAvailable: { igst: number; cgst: number; sgst: number; cess: number } }
  table5: { label: string; exempt: number; nilRated: number; nonGst: number }
  table6: Record<'igst' | 'cgst' | 'sgst' | 'cess', { tax: number; interestLate: number; other: number; tds: number; itcIgst: number; itcCgst: number; itcSgst: number; cashPaid: number }>
  summary: {
    totalInvoices: number
    totalTaxable: number
    totalCgst: number
    totalSgst: number
    totalIgst: number
    totalTax: number
    /** An export's rows apart (`exported`). */
    byGstRate: { gstRate: number; isIgst: boolean; exported?: true; taxable: number; cgst: number; sgst: number; igst: number }[]
  }
}

const INVOICE_SET = `
      SELECT o.id, 'order' AS kind, o.source, NULLIF(TRIM(o.buyer_gstin), '') AS buyer_gstin, o.is_igst,
             o.export_type IS NOT NULL AS exported, o.taxable_amount, o.cgst_amount, o.sgst_amount, o.igst_amount
        FROM orders o
       WHERE ${gstOrder('o', '$1', '$2')}
      UNION ALL
      SELECT cs.id, 'cash_sale', 'cash_sale', NULL, cs.is_igst,
             false, cs.taxable_amount, cs.cgst_amount, cs.sgst_amount, cs.igst_amount
        FROM cash_sales cs
       WHERE ${gstCashSale('cs', '$1', '$2')}`

// Table 6 as the form has it. How the tax is paid is the accountant's to enter: the files show only `tax`.
const tax = (n: number) => ({ tax: n, interestLate: 0, other: 0, tds: 0, itcIgst: 0, itcCgst: 0, itcSgst: 0, cashPaid: n })

/** Pure: GSTR-3B tables from the outward totals and the per-rate lines. */
export function computeGstr3b(
  outward: { total_taxable?: unknown; total_cgst?: unknown; total_sgst?: unknown; total_igst?: unknown; export_taxable?: unknown; export_igst?: unknown; invoice_count?: unknown } | null,
  byRate: { gst_rate?: unknown; is_igst?: boolean; b2c?: boolean; exported?: boolean; buyer_gstin?: string | null; taxable?: unknown; cgst?: unknown; sgst?: unknown; igst?: unknown }[],
  settings: Record<string, string>,
  period: { from: string; to: string },
  sources: string[] | null = null
): Gstr3bReport {
  const totalCgst = num(outward?.total_cgst)
  const totalSgst = num(outward?.total_sgst)
  const totalIgst = num(outward?.total_igst)
  const totalTax = round2(totalCgst + totalSgst + totalIgst)
  const zeroRated = { taxableValue: num(outward?.export_taxable), integratedTax: num(outward?.export_igst), cess: 0 }
  const rates: RateRow[] = byRate.map(r => ({
    gstRate: num(r.gst_rate),
    isIgst: !!r.is_igst,
    b2c: r.b2c ?? !r.buyer_gstin,
    exported: !!r.exported,
    taxable: num(r.taxable),
    cgst: num(r.cgst),
    sgst: num(r.sgst),
    igst: num(r.igst),
  }))
  // Per-rate rows across B2B and B2C (the page's table), exports apart; 3.2 keeps only inter-state B2C, a part of 3.1(a).
  const merged = new Map<string, Gstr3bReport['summary']['byGstRate'][number]>()
  for (const r of rates) {
    const k = `${r.gstRate}|${r.isIgst}|${r.exported}`
    const m = merged.get(k) ?? { gstRate: r.gstRate, isIgst: r.isIgst, ...(r.exported && { exported: true as const }), taxable: 0, cgst: 0, sgst: 0, igst: 0 }
    m.taxable = round2(m.taxable + r.taxable)
    m.cgst = round2(m.cgst + r.cgst)
    m.sgst = round2(m.sgst + r.sgst)
    m.igst = round2(m.igst + r.igst)
    merged.set(k, m)
  }
  const supplies = new Map<number, { gstRate: number; taxableValue: number; igst: number }>()
  for (const r of rates.filter(x => x.isIgst && x.b2c && !x.exported)) {
    const s = supplies.get(r.gstRate) ?? { gstRate: r.gstRate, taxableValue: 0, igst: 0 }
    s.taxableValue = round2(s.taxableValue + r.taxable)
    s.igst = round2(s.igst + r.igst)
    supplies.set(r.gstRate, s)
  }
  return {
    period,
    sources,
    gstin: settings.business_gstin || '',
    legalName: settings.business_legal_name || '',
    table31: {
      label: '3.1 Details of Outward Supplies',
      outwardTaxable: {
        taxableValue: round2(num(outward?.total_taxable) - zeroRated.taxableValue),
        integratedTax: round2(totalIgst - zeroRated.integratedTax),
        centralTax: totalCgst,
        stateTax: totalSgst,
        cess: 0,
      },
      zeroRated,
    },
    table32: { label: '3.2 Inter-state supplies to unregistered persons', supplies: [...supplies.values()].sort((a, b) => a.gstRate - b.gstRate) },
    table4: {
      label: '4. Eligible ITC',
      note: 'Input Tax Credit values are shown in the ITC Ledger tab of the GST page. ITC is eligible only from received POs. Verify with purchase invoices before filing.',
      itcAvailable: { igst: 0, cgst: 0, sgst: 0, cess: 0 },
    },
    table5: { label: '5. Values exempt/nil-rated/non-GST', exempt: 0, nilRated: 0, nonGst: 0 },
    table6: { igst: tax(totalIgst), cgst: tax(totalCgst), sgst: tax(totalSgst), cess: tax(0) },
    summary: {
      totalInvoices: num(outward?.invoice_count),
      totalTaxable: num(outward?.total_taxable),
      totalCgst,
      totalSgst,
      totalIgst,
      totalTax,
      byGstRate: [...merged.values()].sort((a, b) => a.gstRate - b.gstRate || Number(a.isIgst) - Number(b.isIgst) || Number(!!a.exported) - Number(!!b.exported)),
    },
  }
}

export async function getGstr3b(from: string, to: string, sources: string[] | null = null): Promise<Gstr3bReport> {
  const params: unknown[] = [from, to]
  let pick = ''
  if (sources) {
    params.push(sources)
    pick = 'WHERE inv.source = ANY($3::text[])'
  }
  const outward = await queryOne(
    `SELECT SUM(inv.taxable_amount)::numeric AS total_taxable,
            SUM(inv.cgst_amount)::numeric    AS total_cgst,
            SUM(inv.sgst_amount)::numeric    AS total_sgst,
            SUM(inv.igst_amount)::numeric    AS total_igst,
            SUM(inv.taxable_amount) FILTER (WHERE inv.exported)::numeric AS export_taxable,
            SUM(inv.igst_amount) FILTER (WHERE inv.exported)::numeric    AS export_igst,
            COUNT(*)::int                    AS invoice_count
       FROM (${INVOICE_SET}) inv ${pick}`,
    params
  )
  const byRate = await queryMany(
    `SELECT COALESCE(l.gst_rate, 18) AS gst_rate, inv.is_igst, inv.buyer_gstin IS NULL AS b2c, inv.exported,
            SUM(l.taxable_amount)::numeric AS taxable,
            SUM(l.cgst_amount)::numeric    AS cgst,
            SUM(l.sgst_amount)::numeric    AS sgst,
            SUM(l.igst_amount)::numeric    AS igst
       FROM (${INVOICE_SET}) inv
       JOIN LATERAL (
         SELECT oi.gst_rate, oi.taxable_amount, oi.cgst_amount, oi.sgst_amount, oi.igst_amount
           FROM order_items oi WHERE inv.kind = 'order' AND oi.order_id = inv.id
         UNION ALL
         SELECT ad.gst_rate, ad.taxable_amount, ad.cgst_amount, ad.sgst_amount, ad.igst_amount
           FROM order_item_addons ad WHERE inv.kind = 'order' AND ad.order_id = inv.id
         UNION ALL
         SELECT ci.gst_rate, ci.taxable_amount, ci.cgst_amount, ci.sgst_amount, ci.igst_amount
           FROM cash_sale_items ci WHERE inv.kind = 'cash_sale' AND ci.sale_id = inv.id
       ) l ON TRUE
       ${pick}
      GROUP BY 1, 2, 3, 4
      ORDER BY 1`,
    params
  )
  const settingsRows = await queryMany("SELECT key, value FROM site_settings WHERE key LIKE 'business_%'", [])
  const s: Record<string, string> = {}
  for (const row of settingsRows) s[row.key] = row.value || ''
  return computeGstr3b(outward, byRate, s, { from, to }, sources)
}

/** Revenue sources that have ever been invoiced (the export's include/exclude choices). */
export async function invoicedSources(): Promise<string[]> {
  const rows = await queryMany<{ source: string }>(
    `SELECT DISTINCT o.source FROM orders o WHERE o.invoice_number IS NOT NULL AND o.status NOT IN ('cancelled', 'draft')
     UNION
     SELECT 'cash_sale' WHERE EXISTS (SELECT 1 FROM cash_sales cs WHERE cs.invoice_number IS NOT NULL)`,
    []
  )
  const order = Object.keys(GST_SOURCE_LABELS)
  return rows.map(r => r.source).sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99))
}

/** `sources` query param: null when absent (every source), else the listed ones. */
export function parseSources(raw: string | null): string[] | null {
  if (raw == null) return null
  return [...new Set(raw.split(/[|,]/).map(s => s.trim()).filter(s => /^[a-z_]{1,32}$/.test(s)))]
}

export interface ItcRow {
  po_id: string
  po_number: string
  /** The goods receipt; null for pieces only the order calls received. */
  grn_number: string | null
  received_date: string
  supplier_id: string
  supplier_name: string
  supplier_gstin: string | null
  /** The supplier has a GSTIN: the tax can be claimed. */
  claimable: boolean
  product_name: string
  sku: string
  quantity: number | string
  unit_cost: number | string
  tax_rate: number | string
  taxable_amount: number | string
  tax_amount: number | string
  po_status: string
}

export async function loadItcRows(from: string, to: string): Promise<ItcRow[]> {
  return queryMany<ItcRow>(
    `
      SELECT
        i.po_id,
        po.po_number,
        g.grn_number,
        i.received_date::text AS received_date,
        s.id AS supplier_id,
        s.name AS supplier_name,
        s.gstin AS supplier_gstin,
        i.claimable,
        poi.product_name,
        COALESCE(poi.sku, '') AS sku,
        i.quantity,
        i.unit_cost,
        i.tax_rate,
        i.taxable AS taxable_amount,
        i.tax AS tax_amount,
        po.status AS po_status
      FROM (${itcLines('$1', '$2')}) i
      JOIN purchase_order_items poi ON poi.id = i.po_item_id
      JOIN purchase_orders po ON po.id = i.po_id
      JOIN suppliers s ON s.id = po.supplier_id
      LEFT JOIN grns g ON g.id = i.grn_id
      ORDER BY i.received_date, po.po_number, g.grn_number, poi.product_name, poi.id
    `,
    [from, to]
  )
}

export function itcSummary(rows: ItcRow[]) {
  const sum = (of: ItcRow[], k: 'taxable_amount' | 'tax_amount') => round2(of.reduce((s, r) => s + num(r[k]), 0))
  const noGstin = rows.filter(r => !r.claimable)
  const by: Record<string, { supplierName: string; gstin: string | null; claimable: boolean; taxable: number; tax: number; pos: Set<string> }> = {}
  for (const r of rows) {
    const k = r.supplier_id
    by[k] ??= { supplierName: r.supplier_name, gstin: r.supplier_gstin, claimable: r.claimable, taxable: 0, tax: 0, pos: new Set() }
    by[k].taxable += num(r.taxable_amount)
    by[k].tax += num(r.tax_amount)
    by[k].pos.add(r.po_id)
  }
  return {
    /** totalTax is what can be claimed; noGstinTax the tax of suppliers without a GSTIN, on noGstinTaxable of the total. */
    summary: {
      lineCount: rows.length,
      totalTaxable: sum(rows, 'taxable_amount'),
      totalTax: sum(rows.filter(r => r.claimable), 'tax_amount'),
      noGstinTaxable: sum(noGstin, 'taxable_amount'),
      noGstinTax: sum(noGstin, 'tax_amount'),
    },
    supplierSummary: Object.values(by).map(s => ({ supplierName: s.supplierName, gstin: s.gstin, claimable: s.claimable, poCount: s.pos.size, taxable: round2(s.taxable), tax: round2(s.tax) })),
  }
}
