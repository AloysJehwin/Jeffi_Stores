'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { needsEInvoice } from '@jeffi/gst/src/e-invoice'
import { Loader2 } from 'lucide-react'
import DatePicker from '@/components/ui/DatePicker'
import { ap } from '@/lib/shared/admin-path'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { Card, DataTable, EmptyState, Field, Fields, FormField, Kpi, PageBody, PageHeader, SegmentedControl, StatusBadge, Tabs, badgeCls, useActionToast, type DataCol, type StatusMap } from '@/components/admin/kit'
import { fmtQty } from '@/lib/shared/number-display'
import { ExportButton } from '@/components/admin/export/ExportButton'
import TaxCredentialsGear from './_components/TaxCredentialsGear'
import { GstKpisSkeleton, GstTabSkeleton } from './_components/GstSkeleton'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { istToday } from '@/lib/overview/period'
import Ltr from '@/components/ui/Ltr'

type Tab = 'gstr1' | 'gstr3b' | 'irn' | 'itc'

interface GSTSummary {
  totalInvoices: number
  totalTaxable: number
  totalCgst: number
  totalSgst: number
  totalIgst: number
  totalTax: number
  b2bCount: number
  b2cCount: number
  exportCount?: number
  totalInvoiceValue: number
  unpaidCount?: number
}
interface RefundLine {
  rate: number
  taxable: number
  cgst: number
  sgst: number
  igst: number
}
interface RefundRow {
  invoice_number: string
  invoice_date: string
  refunded_at: string
  amount: number
  full: boolean
  left_out: boolean
  /** No money went back: goods of an order nobody had paid for. */
  unpaid?: boolean
  export_type?: string | null
  buyer_gstin?: string | null
  lines: RefundLine[]
}
interface ExportRow {
  exportType: 'WPAY' | 'WOPAY'
  invoiceNumber: string
  invoiceDate: string
  invoiceValue: number
  portCode: string | null
  shippingBillNo: string | null
  shippingBillDate: string | null
  rate: number
  taxable: number
  igst: number
}
interface HsnRow {
  hsnCode: string
  gstRate: number
  taxableVal: number
  cgstAmt: number
  sgstAmt: number
  igstAmt: number
  totalTax: number
}
interface InvoiceRow {
  invoice_number: string
  invoice_date: string
  customer_name: string
  buyer_gstin: string | null
  taxable_amount: string
  cgst_amount: string
  sgst_amount: string
  igst_amount: string
  total_amount: string
  export_type?: string | null
  irn: string | null
  irn_ack_no: string | null
  irn_ack_dt: string | null
  irn_status: string | null
}
interface GSTR3BData {
  gstin: string
  legalName: string
  table31: {
    outwardTaxable: { taxableValue: number; integratedTax: number; centralTax: number; stateTax: number }
    zeroRated?: { taxableValue: number; integratedTax: number }
  }
  summary: {
    totalInvoices: number
    totalTaxable: number
    totalCgst: number
    totalSgst: number
    totalIgst: number
    totalTax: number
    byGstRate: { gstRate: number; isIgst: boolean; exported?: true; taxable: number; cgst: number; sgst: number; igst: number }[]
  }
}
interface ITCRow {
  po_number: string
  grn_number: string | null
  received_date: string
  supplier_name: string
  supplier_gstin: string | null
  product_name: string
  quantity: number
  unit_cost: string
  tax_rate: string
  taxable_amount: string
  tax_amount: string
  claimable: boolean
}
interface ITCData {
  summary: { lineCount: number; totalTaxable: number; totalTax: number; noGstinTaxable: number; noGstinTax: number }
  supplierSummary: { supplierName: string; gstin: string | null; claimable: boolean; poCount: number; taxable: number; tax: number }[]
  rows: ITCRow[]
}

const INR = (n: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(n)
type T = (key: string, values?: Record<string, string | number>) => string
type FmtDate = (s: string) => string

// Local calendar day (toISOString would shift IST midnight back to the previous UTC day).
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function getPresetRange(preset: string): { from: string; to: string } {
  // The store's day (IST), so the server render and the browser seed the same range.
  const [ty, tm, td] = istToday().split('-').map(Number)
  const now = new Date(ty, tm - 1, td)
  const y = now.getFullYear(),
    m = now.getMonth()
  if (preset === 'this_month') {
    return { from: ymd(new Date(y, m, 1)), to: ymd(now) }
  }
  if (preset === 'last_month') {
    const last = new Date(y, m, 0)
    return { from: ymd(new Date(y, m - 1, 1)), to: ymd(last) }
  }
  if (preset === 'this_quarter') {
    const qStart = Math.floor(m / 3) * 3
    return { from: ymd(new Date(y, qStart, 1)), to: ymd(now) }
  }
  return { from: ymd(new Date(y, m, 1)), to: ymd(now) }
}

// e-invoice statuses as stored on invoices.irn_status.
const irnStatus = (t: T, cancelled: string): StatusMap => ({
  generated: { label: t('gst.irnStatus.generated'), tone: 'green' },
  stub: { label: t('gst.irnStatus.stub'), tone: 'amber' },
  cancelled: { label: cancelled, tone: 'red' },
})

type K = { _k: string }
const keyed = <T,>(rows: T[]): (T & K)[] => rows.map((r, i) => ({ ...r, _k: String(i) }))
const kk = (r: K) => r._k

const money = (v: string | number) => INR(typeof v === 'string' ? parseFloat(v) : v)
type Tax = { taxable: number; cgst: number; sgst: number; igst: number; total: number }
function taxCols<R>(t: T, pick: (r: R) => Tax, totalLabel = t('gst.col.total')): DataCol<R>[] {
  return [
    { key: 'taxable', label: t('gst.col.taxable'), num: true, sort: r => pick(r).taxable, render: r => INR(pick(r).taxable) },
    { key: 'cgst', label: 'CGST', num: true, sort: r => pick(r).cgst, render: r => INR(pick(r).cgst) },
    { key: 'sgst', label: 'SGST', num: true, sort: r => pick(r).sgst, render: r => INR(pick(r).sgst) },
    { key: 'igst', label: 'IGST', num: true, sort: r => pick(r).igst, render: r => INR(pick(r).igst) },
    { key: 'total', label: totalLabel, num: true, sort: r => pick(r).total, render: r => <span className="font-medium text-foreground">{INR(pick(r).total)}</span> },
  ]
}
const invTax = (r: InvoiceRow): Tax => ({ taxable: parseFloat(r.taxable_amount), cgst: parseFloat(r.cgst_amount), sgst: parseFloat(r.sgst_amount), igst: parseFloat(r.igst_amount), total: parseFloat(r.total_amount) })
function invoiceCols(t: T, fmtDate: FmtDate, b2b: boolean): DataCol<InvoiceRow & K>[] {
  const gstin: DataCol<InvoiceRow & K>[] = b2b ? [{ key: 'gstin', label: 'GSTIN', sort: r => r.buyer_gstin ?? '', render: r => <span className="font-mono text-xs text-foreground-secondary"><Ltr>{r.buyer_gstin}</Ltr></span> }] : []
  return [
    { key: 'no', label: t('gst.col.invoiceNo'), sort: r => r.invoice_number, render: r => <span className="whitespace-nowrap font-medium text-foreground"><Ltr>{r.invoice_number}</Ltr></span> },
    { key: 'date', label: t('gst.col.date'), sortType: 'date', sort: r => new Date(r.invoice_date).getTime() || 0, render: r => <span className="whitespace-nowrap text-foreground-secondary">{fmtDate(r.invoice_date)}</span> },
    { key: 'customer', label: t('gst.col.customer'), sort: r => (r.customer_name ?? '').toLowerCase(), render: r => <span className="block max-w-[200px] truncate max-md:max-w-none max-md:whitespace-normal" title={r.customer_name}>{r.customer_name}</span> },
    ...gstin,
    ...taxCols<InvoiceRow & K>(t, invTax),
  ]
}
// Table 6A: one row per invoice and rate.
const exportCols = (t: T, fmtDate: FmtDate): DataCol<ExportRow & K>[] => [
  { key: 'no', label: t('gst.col.invoiceNo'), sort: r => r.invoiceNumber, render: r => <span className="whitespace-nowrap font-medium text-foreground"><Ltr>{r.invoiceNumber}</Ltr></span> },
  { key: 'date', label: t('gst.col.date'), sortType: 'date', sort: r => new Date(r.invoiceDate).getTime() || 0, render: r => <span className="whitespace-nowrap text-foreground-secondary">{fmtDate(r.invoiceDate)}</span> },
  { key: 'type', label: t('gst.col.type'), sort: r => r.exportType, render: r => t(r.exportType === 'WPAY' ? 'gst.exports.withTax' : 'gst.exports.withoutTax') },
  {
    key: 'bill',
    label: t('gst.col.shippingBill'),
    sort: r => r.shippingBillNo ?? '',
    render: r => <Ltr>{[r.shippingBillNo, r.shippingBillDate && fmtDate(r.shippingBillDate), r.portCode].filter(Boolean).join(' · ') || '—'}</Ltr>,
  },
  { key: 'value', label: t('gst.col.invoiceValue'), num: true, sort: r => r.invoiceValue, render: r => INR(r.invoiceValue) },
  { key: 'rate', label: t('gst.col.gstRate'), num: true, sort: r => r.rate, render: r => `${r.rate}%` },
  { key: 'taxable', label: t('gst.col.taxable'), num: true, sort: r => r.taxable, render: r => INR(r.taxable) },
  { key: 'igst', label: 'IGST', num: true, sort: r => r.igst, render: r => INR(r.igst) },
]
const hsnCols = (t: T): DataCol<HsnRow & K>[] => [
  { key: 'hsn', label: t('gst.col.hsnCode'), sort: r => r.hsnCode, render: r => <span className="font-mono font-medium text-foreground">{r.hsnCode}</span> },
  { key: 'rate', label: t('gst.col.gstRate'), num: true, sort: r => r.gstRate, render: r => `${r.gstRate}%` },
  ...taxCols<HsnRow & K>(t, r => ({ taxable: r.taxableVal, cgst: r.cgstAmt, sgst: r.sgstAmt, igst: r.igstAmt, total: r.totalTax }), t('gst.col.totalTax')),
]
type RateRow = GSTR3BData['summary']['byGstRate'][number] & K
const supplyType = (r: RateRow) => (r.exported ? 'export' : r.isIgst ? 'inter' : 'intra')
const rateCols = (t: T): DataCol<RateRow>[] => [
  { key: 'rate', label: t('gst.col.gstRate'), sortType: 'number', sort: r => r.gstRate, render: r => <span className="font-medium text-foreground">{r.gstRate}%</span> },
  { key: 'type', label: t('gst.col.supplyType'), sort: supplyType, render: r => <span className="text-foreground-secondary">{t(`gst.supply.${supplyType(r)}`)}</span> },
  ...taxCols<RateRow>(t, r => ({ taxable: r.taxable, cgst: r.cgst, sgst: r.sgst, igst: r.igst, total: r.cgst + r.sgst + r.igst }), t('gst.col.totalTax')),
]
const irnCols = (t: T, fmtDate: FmtDate, statuses: StatusMap, pending: string): DataCol<InvoiceRow & K>[] => [
  { key: 'no', label: t('gst.col.invoiceNo'), sort: r => r.invoice_number, render: r => <span className="whitespace-nowrap font-medium text-foreground"><Ltr>{r.invoice_number}</Ltr></span> },
  { key: 'date', label: t('gst.col.date'), sortType: 'date', sort: r => new Date(r.invoice_date).getTime() || 0, render: r => <span className="whitespace-nowrap text-foreground-secondary">{fmtDate(r.invoice_date)}</span> },
  { key: 'customer', label: t('gst.col.customer'), sort: r => (r.customer_name ?? '').toLowerCase(), render: r => <span className="block max-w-[160px] truncate" title={r.customer_name}>{r.customer_name}</span> },
  { key: 'type', label: t('gst.col.type'), sort: r => (r.export_type ? 'export' : r.buyer_gstin ? 'B2B' : 'B2C'), render: r => <span className={badgeCls(r.export_type || r.buyer_gstin ? 'blue' : 'muted')}>{r.export_type ? t('gst.supply.export') : r.buyer_gstin ? 'B2B' : 'B2C'}</span> },
  { key: 'amount', label: t('gst.col.amount'), num: true, sort: r => parseFloat(r.total_amount) || 0, render: r => <span className="font-medium text-foreground">{money(r.total_amount)}</span> },
  {
    key: 'irn',
    label: 'IRN',
    sort: r => r.irn ?? '',
    render: r => (
      <span className="block max-w-[120px] truncate font-mono text-xs text-foreground-secondary" title={r.irn || ''}>
        {r.irn ? r.irn.slice(0, 16) + '…' : needsEInvoice(r) ? <span className="text-amber-600 dark:text-amber-400">{pending}</span> : '—'}
      </span>
    ),
  },
  { key: 'ack', label: t('gst.col.ackNo'), sort: r => r.irn_ack_no ?? '', render: r => <span className="text-xs text-foreground-secondary">{r.irn_ack_no || '—'}</span> },
  { key: 'ackdt', label: t('gst.col.ackDate'), sortType: 'date', sort: r => (r.irn_ack_dt ? new Date(r.irn_ack_dt).getTime() : 0), render: r => <span className="whitespace-nowrap text-xs text-foreground-secondary">{r.irn_ack_dt ? fmtDate(r.irn_ack_dt) : '—'}</span> },
  { key: 'status', label: t('gst.col.status'), sort: r => r.irn_status ?? '', render: r => <StatusBadge status={r.irn_status} map={statuses} label={r.irn_status && statuses[r.irn_status] ? undefined : t('gst.noIrn')} /> },
]
// The tax on goods of a supplier without a GSTIN can't be claimed.
const itcTax = (t: T, tax: string, claimable: boolean, weight = 'font-medium') =>
  claimable ? <span className={`${weight} text-green-700 dark:text-green-400`}>{tax}</span> : <span className="text-foreground-muted">{tax}<span className="block text-xs">{t('gst.notClaimable')}</span></span>
type SupRow = ITCData['supplierSummary'][number] & K
const supplierCols = (t: T): DataCol<SupRow>[] => [
  { key: 'supplier', label: t('gst.col.supplier'), sort: r => r.supplierName.toLowerCase(), render: r => <span className="block max-w-[220px] truncate font-medium text-foreground" title={r.supplierName}>{r.supplierName}</span> },
  { key: 'gstin', label: 'GSTIN', sort: r => r.gstin ?? '', render: r => <span className="font-mono text-xs text-foreground-secondary">{r.gstin}{!r.claimable && <span className="block italic text-foreground-muted">{r.gstin ? t('gst.col.badGstin') : t('gst.col.noGstin')}</span>}</span> },
  { key: 'pos', label: t('gst.col.pos'), num: true, sort: r => r.poCount, render: r => r.poCount },
  { key: 'taxable', label: t('gst.col.taxable'), num: true, sort: r => r.taxable, render: r => INR(r.taxable) },
  { key: 'tax', label: t('gst.col.itcTax'), num: true, sort: r => r.tax, render: r => itcTax(t, INR(r.tax), r.claimable) },
]
const itcCols = (t: T, fmtDate: FmtDate): DataCol<ITCRow & K>[] => [
  {
    key: 'po',
    label: t('gst.col.poNo'),
    sort: r => r.po_number,
    render: r => (
      <div className="space-y-0.5 whitespace-nowrap">
        <span className="font-medium text-foreground"><Ltr>{r.po_number}</Ltr></span>
        {r.grn_number && <div className="text-xs text-foreground-muted"><Ltr>{r.grn_number}</Ltr></div>}
      </div>
    ),
  },
  { key: 'date', label: t('gst.col.receivedOn'), sortType: 'date', sort: r => new Date(r.received_date).getTime() || 0, render: r => <span className="whitespace-nowrap text-foreground-secondary">{fmtDate(r.received_date)}</span> },
  { key: 'supplier', label: t('gst.col.supplier'), sort: r => (r.supplier_name ?? '').toLowerCase(), render: r => <span className="block max-w-[140px] truncate" title={r.supplier_name}>{r.supplier_name}</span> },
  { key: 'product', label: t('gst.col.product'), sort: r => (r.product_name ?? '').toLowerCase(), render: r => <span className="block max-w-[160px] truncate" title={r.product_name}>{r.product_name}</span> },
  { key: 'qty', label: t('gst.col.qty'), num: true, sort: r => Number(r.quantity) || 0, render: r => fmtQty(r.quantity) },
  { key: 'unit', label: t('gst.col.unitCost'), num: true, sort: r => parseFloat(r.unit_cost) || 0, render: r => money(r.unit_cost) },
  { key: 'rate', label: t('gst.col.gstPct'), num: true, sort: r => parseFloat(r.tax_rate) || 0, render: r => `${parseFloat(r.tax_rate)}%` },
  { key: 'taxable', label: t('gst.col.taxable'), num: true, sort: r => parseFloat(r.taxable_amount) || 0, render: r => money(r.taxable_amount) },
  { key: 'itc', label: 'ITC', num: true, sort: r => parseFloat(r.tax_amount) || 0, render: r => itcTax(t, money(r.tax_amount), r.claimable) },
]

const refundNote = (r: RefundRow, t: T) =>
  [r.export_type && t('gst.supply.export'), r.buyer_gstin && `GSTIN ${r.buyer_gstin}`, r.unpaid ? t(r.full ? 'gst.refunds.allUnpaid' : 'gst.refunds.partUnpaid') : r.full && t('gst.refunds.full'), r.left_out && t('gst.refunds.notInTotals')].filter(Boolean).join(' · ')
// One row per refund; the taxable value and tax it holds, one line per rate.
const perRate = (r: RefundRow, f: (l: RefundLine) => React.ReactNode) => (
  <div className="space-y-0.5">{r.lines.map((l, i) => <div key={i}>{f(l)}</div>)}</div>
)
const refundCols = (t: T, fmtDate: FmtDate): DataCol<RefundRow & K>[] => [
  {
    key: 'no',
    label: t('gst.col.invoiceNo'),
    sort: r => r.invoice_number,
    render: r => (
      <div className="space-y-0.5">
        <span className="whitespace-nowrap font-medium text-foreground"><Ltr>{r.invoice_number}</Ltr></span>
        {refundNote(r, t) && <div className="text-xs text-foreground-muted">{refundNote(r, t)}</div>}
      </div>
    ),
  },
  { key: 'date', label: t('gst.col.date'), sortType: 'date', sort: r => new Date(r.invoice_date).getTime() || 0, render: r => <span className="whitespace-nowrap text-foreground-secondary">{fmtDate(r.invoice_date)}</span> },
  { key: 'back', label: t('gst.col.refundedOn'), sortType: 'date', sort: r => new Date(r.refunded_at).getTime() || 0, render: r => <span className="whitespace-nowrap text-foreground-secondary">{fmtDate(r.refunded_at)}</span> },
  { key: 'amount', label: t('gst.col.amount'), num: true, sort: r => r.amount, render: r => <span className="font-medium text-foreground">{INR(r.amount)}</span> },
  { key: 'rate', label: t('gst.col.gstRate'), num: true, render: r => perRate(r, l => `${l.rate}%`) },
  { key: 'taxable', label: t('gst.col.taxable'), num: true, render: r => perRate(r, l => INR(l.taxable)) },
  { key: 'cgst', label: 'CGST', num: true, render: r => perRate(r, l => INR(l.cgst)) },
  { key: 'sgst', label: 'SGST', num: true, render: r => perRate(r, l => INR(l.sgst)) },
  { key: 'igst', label: 'IGST', num: true, render: r => perRate(r, l => INR(l.igst)) },
]

interface SourceRow {
  source: string
  label: string
  invoices: number
  total: number
}

const EXPORT_KEY: Record<Tab, string> = { gstr1: 'gst.gstr1', gstr3b: 'gst.gstr3b', irn: 'gst.irn', itc: 'gst.itc' }

const Note = ({ children }: { children: React.ReactNode }) => (
  <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-4 text-sm text-amber-700 dark:text-amber-400">{children}</div>
)

export default function GSTPage() {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const formatters = createFormatters(useLocale())
  const fmtDate: FmtDate = s => (s ? formatters.date(s, { day: '2-digit', month: 'short', year: 'numeric' }) || '—' : '—')
  const statuses = irnStatus(t, tc('status.cancelled'))
  const searchParams = useSearchParams()
  const router = useRouter()
  const tabParam = searchParams.get('tab') as Tab | null
  const validTabs: Tab[] = ['gstr1', 'gstr3b', 'irn', 'itc']
  const [tab, setTab] = useState<Tab>(tabParam && validTabs.includes(tabParam) ? tabParam : 'gstr1')

  function handleTabChange(id: Tab) {
    setTab(id)
    router.push(ap(`/admin/gst?tab=${id}`), { scroll: false })
  }
  const [preset, setPreset] = useState('this_month')
  const initial = getPresetRange('this_month')
  const [from, setFrom] = useState(initial.from)
  const [to, setTo] = useState(initial.to)
  const [loading, setLoading] = useState(true)
  const toast = useActionToast()

  const [gstr1Summary, setGstr1Summary] = useState<GSTSummary | null>(null)
  const [gstr1B2B, setGstr1B2B] = useState<InvoiceRow[]>([])
  const [gstr1B2C, setGstr1B2C] = useState<InvoiceRow[]>([])
  const [exported, setExported] = useState<InvoiceRow[]>([])
  const [table6a, setTable6a] = useState<ExportRow[]>([])
  const [hsnSummary, setHsnSummary] = useState<HsnRow[]>([])
  const [refunds, setRefunds] = useState<RefundRow[]>([])
  const [gstr3b, setGstr3b] = useState<GSTR3BData | null>(null)
  const [itcData, setItcData] = useState<ITCData | null>(null)
  // Revenue sources the report covers (null = all), every source a period has shown so far, and what was fetched last.
  const [sources, setSources] = useState<string[] | null>(null)
  const seen = useRef<string[]>([])
  const [bySource, setBySource] = useState<SourceRow[]>([])
  const [applied, setApplied] = useState({ from: initial.from, to: initial.to, sources })

  // Only the latest fetch lands: a quick source toggle drops the older answer.
  const fetchSeq = useRef(0)
  const fetchAll = useCallback(async (start: string, end: string, src: string[] | null, quiet = false) => {
    const n = ++fetchSeq.current
    if (!quiet) setLoading(true)
    const qs = `from=${start}&to=${end}${src ? `&sources=${encodeURIComponent(src.join('|'))}` : ''}`
    try {
      const [r1, r3b, itc] = await Promise.all([
        fetch(`/api/admin/gst/gstr1?${qs}`, { credentials: 'include' }),
        fetch(`/api/admin/gst/gstr3b?${qs}`, { credentials: 'include' }),
        fetch(`/api/admin/gst/itc?from=${start}&to=${end}`, { credentials: 'include' }),
      ])
      const [d1, d3b, ditc] = await Promise.all([r1.json(), r3b.json(), itc.json()])
      if (n !== fetchSeq.current) return
      if (!r1.ok) throw new Error(d1.error || t('gst.gstr1Failed'))
      if (!r3b.ok) throw new Error(d3b.error || t('gst.gstr3bFailed'))
      // A source that shows for the first time was never unticked: it is in.
      const fresh = ((d1.bySource || []) as SourceRow[]).map(b => b.source).filter(s => !seen.current.includes(s))
      seen.current = [...seen.current, ...fresh]
      if (src && fresh.length) {
        const wider = [...src, ...fresh]
        setSources(wider)
        return void fetchAll(start, end, wider, quiet)
      }
      setGstr1Summary(d1.summary)
      setGstr1B2B(d1.b2b || [])
      setGstr1B2C(d1.b2c || [])
      setExported(d1.exports || [])
      setTable6a(d1.table6a || [])
      setHsnSummary(d1.hsnSummary || [])
      setRefunds(d1.refunds || [])
      setBySource(d1.bySource || [])
      setGstr3b(d3b)
      setApplied({ from: start, to: end, sources: src })
      if (itc.ok) setItcData(ditc)
      else if (!quiet) {
        setItcData(null)
        toast.error(ditc.error || t('gst.noItc'))
      }
    } catch (e: any) {
      if (n === fetchSeq.current && !quiet) toast.error(e.message)
    } finally {
      if (n === fetchSeq.current) setLoading(false)
    }
  }, [toast, t])

  useEffect(() => {
    fetchAll(from, to, null)
  }, [])
  // The period shown, again; a fetch for a new period in flight wins.
  useLiveRefresh(() => {
    if (!loading) void fetchAll(applied.from, applied.to, sources, true)
  })

  function toggleSource(s: string) {
    const all = seen.current
    const cur = sources ?? all
    const next = cur.includes(s) ? cur.filter(x => x !== s) : [...cur, s]
    const src = all.every(x => next.includes(x)) ? null : next
    setSources(src)
    fetchAll(from, to, src)
  }

  function applyPreset(p: string) {
    setPreset(p)
    if (p !== 'custom') {
      const range = getPresetRange(p)
      setFrom(range.from)
      setTo(range.to)
      fetchAll(range.from, range.to, sources)
    }
  }

  function handleFetch() {
    fetchAll(from, to, sources)
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: 'gstr1', label: 'GSTR-1' },
    { id: 'gstr3b', label: 'GSTR-3B' },
    { id: 'irn', label: t('gst.tabs.irn') },
    { id: 'itc', label: t('gst.tabs.itc') },
  ]

  const allInvoices = [...gstr1B2B, ...gstr1B2C, ...exported]
  // Typed dates wait for Fetch Report; until then the figures are the old ones.
  const stale = !loading && (from !== applied.from || to !== applied.to || sources !== applied.sources)
  const figures = `transition-opacity ${stale ? 'opacity-60' : ''}`

  return (
    <PageBody>
      <PageHeader
        title={t('gst.title')}
        description={t('gst.description')}
        actions={
          <>
            <span data-tour="gst.export" className="inline-flex">
              <ExportButton exportKey={EXPORT_KEY[tab]} range={{ from, to }} filters={tab === 'itc' ? undefined : { sources: sources ?? undefined }} />
            </span>
            <span data-tour="gst.credentials" className="inline-flex">
              <TaxCredentialsGear />
            </span>
          </>
        }
      />

      <div data-tour="gst.periods" className="flex flex-wrap items-end gap-3">
        <SegmentedControl
          value={preset}
          onChange={applyPreset}
          options={[
            { value: 'this_month', label: t('gst.preset.thisMonth') },
            { value: 'last_month', label: t('gst.preset.lastMonth') },
            { value: 'this_quarter', label: t('gst.preset.thisQuarter') },
            { value: 'custom', label: t('gst.preset.custom') },
          ]}
        />
        <FormField label={t('gst.from')}>
          <DatePicker
            value={from}
            onChange={v => {
              setFrom(v)
              setPreset('custom')
            }}
          />
        </FormField>
        <FormField label={t('gst.to')}>
          <DatePicker
            value={to}
            onChange={v => {
              setTo(v)
              setPreset('custom')
            }}
          />
        </FormField>
        <button type="button" onClick={handleFetch} disabled={loading} className="control-md bg-accent-500 font-medium text-white hover:bg-accent-600 disabled:opacity-50">
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          {loading ? t('gst.fetching') : t('gst.fetch')}
        </button>
      </div>
      {stale && <p role="status" className="text-xs text-foreground-muted">{t('gst.selectRange')}</p>}

      {(bySource.length > 1 || sources) && (
        <div className={`flex flex-wrap items-center gap-1.5 ${figures}`} role="group" aria-label={t('gst.revenueSources')}>
          <span className="me-1 text-xs font-medium text-foreground-muted">{t('gst.revenueSources')}</span>
          {bySource.map(b => {
            const on = !sources || sources.includes(b.source)
            return (
              <button
                key={b.source}
                type="button"
                aria-pressed={on}
                disabled={loading}
                onClick={() => toggleSource(b.source)}
                className={`relative hit-44 rounded-full border px-2.5 py-1 text-xs transition-colors disabled:opacity-50 ${on ? 'border-accent-500 bg-accent-500/10 text-foreground' : 'border-border-default text-foreground-muted line-through'}`}
              >
                {b.label} · {b.invoices}
              </button>
            )
          })}
          {sources && (
            <button type="button" disabled={loading} onClick={() => { setSources(null); fetchAll(from, to, null) }} className="relative hit-44 text-xs text-accent-600 hover:underline">
              {t('gst.allSources')}
            </button>
          )}
        </div>
      )}

      {loading && <GstKpisSkeleton />}

      {gstr1Summary && !loading && (
        <div data-tour="gst.summary" className={figures}>
        <WidgetArea area="gst.returns.kpis">
          <Kpi label={t('gst.kpi.invoices')} value={String(gstr1Summary.totalInvoices)} sub={[t('gst.kpi.b2bB2c', { b2b: gstr1Summary.b2bCount, b2c: gstr1Summary.b2cCount }), gstr1Summary.exportCount && t('gst.kpi.exports', { count: gstr1Summary.exportCount })].filter(Boolean).join(' · ')} highlight />
          <Kpi label={t('gst.kpi.taxableValue')} value={INR(gstr1Summary.totalTaxable)} />
          <Kpi label="CGST" value={INR(gstr1Summary.totalCgst)} />
          <Kpi label="SGST" value={INR(gstr1Summary.totalSgst)} />
          <Kpi label="IGST" value={INR(gstr1Summary.totalIgst)} />
          <Kpi label={t('gst.kpi.totalTax')} value={INR(gstr1Summary.totalTax)} />
        </WidgetArea>
        {!!gstr1Summary.unpaidCount && <p className="mt-2 text-xs text-foreground-muted">{t('gst.unpaidNote', { count: gstr1Summary.unpaidCount })}</p>}
        </div>
      )}

      <div data-tour="gst.tabs">
        <Tabs tabs={tabs} value={tab} onChange={handleTabChange} />
      </div>

      {loading && <GstTabSkeleton tab={tab} />}

      {!loading && tab === 'gstr1' && (
        <div className={`space-y-4 ${figures}`}>
          {!gstr1Summary ? (
            <EmptyState title={t('gst.selectRange')} />
          ) : (
            <>
              <Card title={t('gst.b2bInvoices', { count: gstr1B2B.length })} flush>
                <DataTable bare paged autoCards sortNs="b2b" rows={keyed(gstr1B2B)} cols={invoiceCols(t, fmtDate, true)} rowKey={kk} empty={t('gst.noB2b')} />
              </Card>
              <Card title={t('gst.b2cInvoices', { count: gstr1B2C.length })} flush>
                <DataTable bare paged autoCards sortNs="b2c" rows={keyed(gstr1B2C)} cols={invoiceCols(t, fmtDate, false)} rowKey={kk} empty={t('gst.noB2c')} />
              </Card>
              {exported.length > 0 && (
                <Card title={t('gst.exports.title', { count: exported.length })} hint={table6a.some(r => !r.shippingBillNo) ? t('gst.exports.billLater') : undefined} flush>
                  <DataTable bare paged autoCards sortNs="exp" rows={keyed(table6a)} cols={exportCols(t, fmtDate)} rowKey={kk} />
                </Card>
              )}
              <Card title={t('gst.hsnSummary')} flush>
                <DataTable bare paged autoCards sortNs="hsn" rows={keyed(hsnSummary)} cols={hsnCols(t)} rowKey={kk} empty={t('gst.noHsn')} />
              </Card>
              {refunds.length > 0 && (
                <Card title={t('gst.refunds.title', { count: refunds.length })} hint={t('gst.refunds.note')} flush>
                  <DataTable bare paged autoCards sortNs="refunds" rows={keyed(refunds)} cols={refundCols(t, fmtDate)} rowKey={kk} />
                </Card>
              )}
            </>
          )}
        </div>
      )}

      {!loading && tab === 'gstr3b' && (
        <div className={`space-y-4 ${figures}`}>
          {gstr3b ? (
            <>
              <Card title={t('gst.gstr3bSummary')}>
                <Fields>
                  <Field label={t('gst.entity')} value={gstr3b.legalName} />
                  <Field label="GSTIN" value={gstr3b.gstin} mono />
                </Fields>
              </Card>
              <Card title={t('gst.outwardSupplies')}>
                <WidgetArea area="gst.returns.kpis_2">
                  <Kpi label={t('gst.kpi.taxableValue')} value={INR(gstr3b.table31.outwardTaxable.taxableValue)} />
                  <Kpi label={t('gst.kpi.integratedTax')} value={INR(gstr3b.table31.outwardTaxable.integratedTax)} />
                  <Kpi label={t('gst.kpi.centralTax')} value={INR(gstr3b.table31.outwardTaxable.centralTax)} />
                  <Kpi label={t('gst.kpi.stateTax')} value={INR(gstr3b.table31.outwardTaxable.stateTax)} />
                </WidgetArea>
              </Card>
              {!!gstr3b.table31.zeroRated?.taxableValue && (
                <Card title={t('gst.zeroRated')}>
                  <Fields>
                    <Field label={t('gst.kpi.taxableValue')} value={INR(gstr3b.table31.zeroRated.taxableValue)} />
                    <Field label={t('gst.kpi.integratedTax')} value={INR(gstr3b.table31.zeroRated.integratedTax)} />
                  </Fields>
                </Card>
              )}
              <Card title={t('gst.byRate')} flush>
                <DataTable bare paged autoCards sortNs="rate" rows={keyed(gstr3b.summary.byGstRate)} cols={rateCols(t)} rowKey={kk} empty={t('gst.noTaxLines')} />
              </Card>
              <Card title={t('gst.paymentOfTax')}>
                <WidgetArea area="gst.returns.kpis_3">
                  <Kpi label={t('gst.kpi.igstPayable')} value={INR(gstr3b.summary.totalIgst)} />
                  <Kpi label={t('gst.kpi.cgstPayable')} value={INR(gstr3b.summary.totalCgst)} />
                  <Kpi label={t('gst.kpi.sgstPayable')} value={INR(gstr3b.summary.totalSgst)} />
                  <Kpi label={t('gst.kpi.totalPayable')} value={INR(gstr3b.summary.totalTax)} highlight />
                </WidgetArea>
              </Card>
              <Note>
                <span className="font-semibold">{t('gst.table4NoteLabel')} </span>
                {t('gst.table4Note')}
              </Note>
            </>
          ) : (
            <EmptyState title={t('gst.fetchGstr3b')} />
          )}
        </div>
      )}

      {!loading && tab === 'irn' && (
        <div className={figures}>
        <Card
          title={t('gst.irnStatusTitle')}
          hint={allInvoices.length > 0 ? t('gst.irnHint', { generated: allInvoices.filter(r => r.irn).length, pending: allInvoices.filter(r => !r.irn && needsEInvoice(r)).length }) : undefined}
          flush
        >
          <DataTable
            bare
            sortNs="irn"
            rows={keyed(allInvoices)}
            cols={irnCols(t, fmtDate, statuses, tc('status.pending'))}
            rowKey={kk}
            empty={t('gst.noInvoices')}
            mobileCard={r => (
              <div data-list-card="" className="space-y-1 rounded-xl border border-border-default bg-surface-elevated px-4 py-3 text-sm max-md:mx-3">
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 break-words font-medium text-foreground"><Ltr>{r.invoice_number}</Ltr></span>
                  <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums text-foreground">{money(r.total_amount)}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-foreground-secondary">
                  <span>{fmtDate(r.invoice_date)}</span>
                  <StatusBadge status={r.irn_status} map={statuses} label={r.irn_status && statuses[r.irn_status] ? undefined : t('gst.noIrn')} />
                </div>
              </div>
            )}
          />
        </Card>
        </div>
      )}

      {!loading && tab === 'itc' && (
        <div className={`space-y-4 ${figures}`}>
          {itcData ? (
            <>
              <Card title={t('gst.itcLedger')}>
                <WidgetArea area="gst.returns.kpis_4">
                  <Kpi label={t('gst.kpi.poLineItems')} value={String(itcData.summary.lineCount)} sub={t('gst.kpi.fromReceivedPos')} />
                  <Kpi label={t('gst.kpi.totalTaxablePurchases')} value={INR(itcData.summary.totalTaxable)} />
                  <Kpi label={t('gst.kpi.totalItc')} value={INR(itcData.summary.totalTax)} sub={t('gst.kpi.verifySupplier')} highlight />
                  <Kpi label={t('gst.kpi.noGstin')} value={INR(itcData.summary.noGstinTax)} sub={`${t('gst.col.taxable')} ${INR(itcData.summary.noGstinTaxable)}`} />
                </WidgetArea>
              </Card>
              <Card title={t('gst.bySupplier')} flush>
                <DataTable bare paged autoCards sortNs="itcsup" rows={keyed(itcData.supplierSummary)} cols={supplierCols(t)} rowKey={kk} empty={t('gst.noSuppliers')} />
              </Card>
              <Card title={t('gst.lineDetail')} flush>
                <DataTable
                  bare
                  paged
                  sortNs="itc"
                  rows={keyed(itcData.rows)}
                  cols={itcCols(t, fmtDate)}
                  rowKey={kk}
                  empty={t('gst.noReceivedPos')}
                  mobileCard={r => (
                    <div data-list-card="" className="space-y-1 rounded-xl border border-border-default bg-surface-elevated px-4 py-3 text-sm max-md:mx-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-medium text-foreground [overflow-wrap:anywhere]"><Ltr>{r.po_number}</Ltr></div>
                          <div className="truncate text-xs text-foreground-secondary" title={r.supplier_name}>{r.supplier_name}</div>
                        </div>
                        <span className="shrink-0 whitespace-nowrap text-end tabular-nums">{itcTax(t, money(r.tax_amount), r.claimable, 'font-semibold')}</span>
                      </div>
                      <div className="flex items-start justify-between gap-3 text-xs text-foreground-muted">
                        <span className="min-w-0 break-words">{r.product_name}</span>
                        <span className="shrink-0 whitespace-nowrap">{fmtDate(r.received_date)}</span>
                      </div>
                    </div>
                  )}
                />
              </Card>
              <Note>
                <span className="font-semibold">{t('gst.noteLabel')} </span>
                {t('gst.itcNote')}
              </Note>
            </>
          ) : (
            <EmptyState title={t('gst.noItc')} body={t('gst.noItcBody')} />
          )}
        </div>
      )}
    </PageBody>
  )
}
