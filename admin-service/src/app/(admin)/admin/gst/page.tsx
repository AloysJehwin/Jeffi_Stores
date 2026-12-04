'use client'

import { useState, useEffect, useCallback } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import DatePicker from '@/components/ui/DatePicker'
import { ap } from '@/lib/shared/admin-path'
import { Card, DataTable, EmptyState, Field, Fields, FormField, Kpi, KpiGrid, PageBody, PageHeader, StatusBadge, Tabs, badgeCls, useActionToast, type DataCol, type StatusMap } from '@/components/admin/kit'
import { fmtQty } from '@/lib/shared/number-display'
import { ExportButton } from '@/components/admin/export/ExportButton'
import TaxCredentialsGear from './_components/TaxCredentialsGear'
import { GstKpisSkeleton, GstTabSkeleton } from './_components/GstSkeleton'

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
  totalInvoiceValue: number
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
  irn: string | null
  irn_ack_no: string | null
  irn_ack_dt: string | null
  irn_status: string | null
}
interface GSTR3BData {
  gstin: string
  legalName: string
  table31: { outwardTaxable: { taxableValue: number; integratedTax: number; centralTax: number; stateTax: number } }
  summary: {
    totalInvoices: number
    totalTaxable: number
    totalCgst: number
    totalSgst: number
    totalIgst: number
    totalTax: number
    byGstRate: { gstRate: number; isIgst: boolean; taxable: number; cgst: number; sgst: number; igst: number }[]
  }
}
interface ITCRow {
  po_number: string
  order_date: string
  supplier_name: string
  supplier_gstin: string | null
  product_name: string
  quantity: number
  unit_cost: string
  tax_rate: string
  taxable_amount: string
  tax_amount: string
}
interface ITCData {
  summary: { lineCount: number; totalTaxable: number; totalTax: number }
  supplierSummary: { supplierName: string; gstin: string | null; poCount: number; taxable: number; tax: number }[]
  rows: ITCRow[]
}

const INR = (n: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(n)
const fmtDate = (s: string) =>
  s ? new Date(s).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'

// Local calendar day (toISOString would shift IST midnight back to the previous UTC day).
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function getPresetRange(preset: string): { from: string; to: string } {
  const now = new Date()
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
const IRN_STATUS: StatusMap = {
  generated: { label: 'Generated', tone: 'green' },
  stub: { label: 'Stub', tone: 'amber' },
  cancelled: { label: 'Cancelled', tone: 'red' },
}

type K = { _k: string }
const keyed = <T,>(rows: T[]): (T & K)[] => rows.map((r, i) => ({ ...r, _k: String(i) }))
const kk = (r: K) => r._k

const money = (v: string | number) => INR(typeof v === 'string' ? parseFloat(v) : v)
type Tax = { taxable: number; cgst: number; sgst: number; igst: number; total: number }
function taxCols<T>(pick: (r: T) => Tax, totalLabel = 'Total'): DataCol<T>[] {
  return [
    { key: 'taxable', label: 'Taxable', num: true, sort: r => pick(r).taxable, render: r => INR(pick(r).taxable) },
    { key: 'cgst', label: 'CGST', num: true, sort: r => pick(r).cgst, render: r => INR(pick(r).cgst) },
    { key: 'sgst', label: 'SGST', num: true, sort: r => pick(r).sgst, render: r => INR(pick(r).sgst) },
    { key: 'igst', label: 'IGST', num: true, sort: r => pick(r).igst, render: r => INR(pick(r).igst) },
    { key: 'total', label: totalLabel, num: true, sort: r => pick(r).total, render: r => <span className="font-medium text-foreground">{INR(pick(r).total)}</span> },
  ]
}
const invTax = (r: InvoiceRow): Tax => ({ taxable: parseFloat(r.taxable_amount), cgst: parseFloat(r.cgst_amount), sgst: parseFloat(r.sgst_amount), igst: parseFloat(r.igst_amount), total: parseFloat(r.total_amount) })
function invoiceCols(b2b: boolean): DataCol<InvoiceRow & K>[] {
  const gstin: DataCol<InvoiceRow & K>[] = b2b ? [{ key: 'gstin', label: 'GSTIN', sort: r => r.buyer_gstin ?? '', render: r => <span className="font-mono text-xs text-foreground-secondary">{r.buyer_gstin}</span> }] : []
  return [
    { key: 'no', label: 'Invoice No', sort: r => r.invoice_number, render: r => <span className="whitespace-nowrap font-medium text-foreground">{r.invoice_number}</span> },
    { key: 'date', label: 'Date', sortType: 'date', sort: r => new Date(r.invoice_date).getTime() || 0, render: r => <span className="whitespace-nowrap text-foreground-secondary">{fmtDate(r.invoice_date)}</span> },
    { key: 'customer', label: 'Customer', sort: r => (r.customer_name ?? '').toLowerCase(), render: r => <span className="block max-w-[200px] truncate" title={r.customer_name}>{r.customer_name}</span> },
    ...gstin,
    ...taxCols<InvoiceRow & K>(invTax),
  ]
}
const hsnCols: DataCol<HsnRow & K>[] = [
  { key: 'hsn', label: 'HSN Code', sort: r => r.hsnCode, render: r => <span className="font-mono font-medium text-foreground">{r.hsnCode}</span> },
  { key: 'rate', label: 'GST Rate', num: true, sort: r => r.gstRate, render: r => `${r.gstRate}%` },
  ...taxCols<HsnRow & K>(r => ({ taxable: r.taxableVal, cgst: r.cgstAmt, sgst: r.sgstAmt, igst: r.igstAmt, total: r.totalTax }), 'Total Tax'),
]
type RateRow = GSTR3BData['summary']['byGstRate'][number] & K
const rateCols: DataCol<RateRow>[] = [
  { key: 'rate', label: 'GST Rate', sortType: 'number', sort: r => r.gstRate, render: r => <span className="font-medium text-foreground">{r.gstRate}%</span> },
  { key: 'type', label: 'Supply Type', sort: r => (r.isIgst ? 'Inter-State' : 'Intra-State'), render: r => <span className="text-foreground-secondary">{r.isIgst ? 'Inter-State' : 'Intra-State'}</span> },
  ...taxCols<RateRow>(r => ({ taxable: r.taxable, cgst: r.cgst, sgst: r.sgst, igst: r.igst, total: r.cgst + r.sgst + r.igst }), 'Total Tax'),
]
const irnCols: DataCol<InvoiceRow & K>[] = [
  { key: 'no', label: 'Invoice No', sort: r => r.invoice_number, render: r => <span className="whitespace-nowrap font-medium text-foreground">{r.invoice_number}</span> },
  { key: 'date', label: 'Date', sortType: 'date', sort: r => new Date(r.invoice_date).getTime() || 0, render: r => <span className="whitespace-nowrap text-foreground-secondary">{fmtDate(r.invoice_date)}</span> },
  { key: 'customer', label: 'Customer', sort: r => (r.customer_name ?? '').toLowerCase(), render: r => <span className="block max-w-[160px] truncate" title={r.customer_name}>{r.customer_name}</span> },
  { key: 'type', label: 'Type', sort: r => (r.buyer_gstin ? 'B2B' : 'B2C'), render: r => <span className={badgeCls(r.buyer_gstin ? 'blue' : 'muted')}>{r.buyer_gstin ? 'B2B' : 'B2C'}</span> },
  { key: 'amount', label: 'Amount', num: true, sort: r => parseFloat(r.total_amount) || 0, render: r => <span className="font-medium text-foreground">{money(r.total_amount)}</span> },
  {
    key: 'irn',
    label: 'IRN',
    sort: r => r.irn ?? '',
    render: r => (
      <span className="block max-w-[120px] truncate font-mono text-xs text-foreground-secondary" title={r.irn || ''}>
        {r.irn ? r.irn.slice(0, 16) + '…' : <span className="text-amber-600 dark:text-amber-400">Pending</span>}
      </span>
    ),
  },
  { key: 'ack', label: 'Ack No', sort: r => r.irn_ack_no ?? '', render: r => <span className="text-xs text-foreground-secondary">{r.irn_ack_no || '—'}</span> },
  { key: 'ackdt', label: 'Ack Date', sortType: 'date', sort: r => (r.irn_ack_dt ? new Date(r.irn_ack_dt).getTime() : 0), render: r => <span className="whitespace-nowrap text-xs text-foreground-secondary">{r.irn_ack_dt ? fmtDate(r.irn_ack_dt) : '—'}</span> },
  { key: 'status', label: 'Status', sort: r => r.irn_status ?? '', render: r => <StatusBadge status={r.irn_status} map={IRN_STATUS} label={r.irn_status && IRN_STATUS[r.irn_status] ? undefined : 'No IRN'} /> },
]
type SupRow = ITCData['supplierSummary'][number] & K
const supplierCols: DataCol<SupRow>[] = [
  { key: 'supplier', label: 'Supplier', sort: r => r.supplierName.toLowerCase(), render: r => <span className="font-medium text-foreground">{r.supplierName}</span> },
  { key: 'gstin', label: 'GSTIN', sort: r => r.gstin ?? '', render: r => <span className="font-mono text-xs text-foreground-secondary">{r.gstin || <span className="italic text-foreground-muted">No GSTIN</span>}</span> },
  { key: 'pos', label: 'POs', num: true, sort: r => r.poCount, render: r => r.poCount },
  { key: 'taxable', label: 'Taxable', num: true, sort: r => r.taxable, render: r => INR(r.taxable) },
  { key: 'tax', label: 'ITC (Tax)', num: true, sort: r => r.tax, render: r => <span className="font-medium text-green-700 dark:text-green-400">{INR(r.tax)}</span> },
]
const itcCols: DataCol<ITCRow & K>[] = [
  { key: 'po', label: 'PO No', sort: r => r.po_number, render: r => <span className="whitespace-nowrap font-medium text-foreground">{r.po_number}</span> },
  { key: 'date', label: 'Date', sortType: 'date', sort: r => new Date(r.order_date).getTime() || 0, render: r => <span className="whitespace-nowrap text-foreground-secondary">{fmtDate(r.order_date)}</span> },
  { key: 'supplier', label: 'Supplier', sort: r => (r.supplier_name ?? '').toLowerCase(), render: r => <span className="block max-w-[140px] truncate" title={r.supplier_name}>{r.supplier_name}</span> },
  { key: 'product', label: 'Product', sort: r => (r.product_name ?? '').toLowerCase(), render: r => <span className="block max-w-[160px] truncate" title={r.product_name}>{r.product_name}</span> },
  { key: 'qty', label: 'Qty', num: true, sort: r => Number(r.quantity) || 0, render: r => fmtQty(r.quantity) },
  { key: 'unit', label: 'Unit Cost', num: true, sort: r => parseFloat(r.unit_cost) || 0, render: r => money(r.unit_cost) },
  { key: 'rate', label: 'GST %', num: true, sort: r => parseFloat(r.tax_rate) || 0, render: r => `${parseFloat(r.tax_rate)}%` },
  { key: 'taxable', label: 'Taxable', num: true, sort: r => parseFloat(r.taxable_amount) || 0, render: r => money(r.taxable_amount) },
  { key: 'itc', label: 'ITC', num: true, sort: r => parseFloat(r.tax_amount) || 0, render: r => <span className="font-medium text-green-700 dark:text-green-400">{money(r.tax_amount)}</span> },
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
  const [hsnSummary, setHsnSummary] = useState<HsnRow[]>([])
  const [gstr3b, setGstr3b] = useState<GSTR3BData | null>(null)
  const [itcData, setItcData] = useState<ITCData | null>(null)
  // Revenue sources the report covers (null = all) and the period it was fetched for: the export uses both.
  const [sources, setSources] = useState<string[] | null>(null)
  const [bySource, setBySource] = useState<SourceRow[]>([])
  const [applied, setApplied] = useState({ from: initial.from, to: initial.to })

  const fetchAll = useCallback(async (f: string, t: string, src: string[] | null) => {
    setLoading(true)
    const qs = `from=${f}&to=${t}${src ? `&sources=${encodeURIComponent(src.join('|'))}` : ''}`
    try {
      const [r1, r3b, itc] = await Promise.all([
        fetch(`/api/admin/gst/gstr1?${qs}`, { credentials: 'include' }),
        fetch(`/api/admin/gst/gstr3b?${qs}`, { credentials: 'include' }),
        fetch(`/api/admin/gst/itc?from=${f}&to=${t}`, { credentials: 'include' }),
      ])
      const [d1, d3b, ditc] = await Promise.all([r1.json(), r3b.json(), itc.json()])
      if (!r1.ok) throw new Error(d1.error || 'GSTR-1 failed')
      if (!r3b.ok) throw new Error(d3b.error || 'GSTR-3B failed')
      setGstr1Summary(d1.summary)
      setGstr1B2B(d1.b2b || [])
      setGstr1B2C(d1.b2c || [])
      setHsnSummary(d1.hsnSummary || [])
      setBySource(d1.bySource || [])
      setGstr3b(d3b)
      setApplied({ from: f, to: t })
      if (itc.ok) setItcData(ditc)
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    fetchAll(from, to, null)
  }, [])

  function toggleSource(s: string) {
    const all = bySource.map(b => b.source)
    const cur = sources ?? all
    const next = cur.includes(s) ? cur.filter(x => x !== s) : [...cur, s]
    const src = all.every(x => next.includes(x)) ? null : next
    setSources(src)
    fetchAll(applied.from, applied.to, src)
  }

  function applyPreset(p: string) {
    setPreset(p)
    if (p !== 'custom') {
      const range = getPresetRange(p)
      setFrom(range.from)
      setTo(range.to)
    }
  }

  function handleFetch() {
    fetchAll(from, to, sources)
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: 'gstr1', label: 'GSTR-1' },
    { id: 'gstr3b', label: 'GSTR-3B' },
    { id: 'irn', label: 'e-Invoice / IRN' },
    { id: 'itc', label: 'ITC Ledger' },
  ]

  const allInvoices = [...gstr1B2B, ...gstr1B2C]

  return (
    <PageBody>
      <PageHeader
        title="GST Compliance"
        description="GSTR-1 · GSTR-3B · e-Invoice status · ITC Ledger"
        actions={
          <>
            <ExportButton exportKey={EXPORT_KEY[tab]} range={applied} filters={sources && tab !== 'itc' ? { sources } : undefined} />
            <TaxCredentialsGear />
          </>
        }
      />

      <div className="flex flex-wrap items-end gap-3">
        <div className="inline-flex h-control max-w-full items-center overflow-x-auto rounded-lg border border-border-default bg-surface-elevated p-0.5">
          {[
            { key: 'this_month', label: 'This Month' },
            { key: 'last_month', label: 'Last Month' },
            { key: 'this_quarter', label: 'This Quarter' },
            { key: 'custom', label: 'Custom' },
          ].map(p => (
            <button
              key={p.key}
              type="button"
              onClick={() => applyPreset(p.key)}
              className={`h-full shrink-0 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors ${preset === p.key ? 'bg-accent-500 text-white' : 'text-foreground-secondary hover:text-foreground'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <FormField label="From">
          <DatePicker
            value={from}
            onChange={v => {
              setFrom(v)
              setPreset('custom')
            }}
          />
        </FormField>
        <FormField label="To">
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
          {loading ? 'Fetching…' : 'Fetch Report'}
        </button>
      </div>

      {bySource.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Revenue sources">
          <span className="mr-1 text-xs font-medium text-foreground-muted">Revenue sources</span>
          {bySource.map(b => {
            const on = !sources || sources.includes(b.source)
            return (
              <button
                key={b.source}
                type="button"
                aria-pressed={on}
                disabled={loading}
                onClick={() => toggleSource(b.source)}
                className={`rounded-full border px-2.5 py-1 text-xs transition-colors disabled:opacity-50 ${on ? 'border-accent-500 bg-accent-500/10 text-foreground' : 'border-border-default text-foreground-muted line-through'}`}
              >
                {b.label} · {b.invoices}
              </button>
            )
          })}
          {sources && (
            <button type="button" disabled={loading} onClick={() => { setSources(null); fetchAll(applied.from, applied.to, null) }} className="text-xs text-accent-600 hover:underline">
              All sources
            </button>
          )}
        </div>
      )}

      {loading && <GstKpisSkeleton />}

      {gstr1Summary && !loading && (
        <KpiGrid>
          <Kpi label="Invoices" value={String(gstr1Summary.totalInvoices)} sub={`${gstr1Summary.b2bCount} B2B · ${gstr1Summary.b2cCount} B2C`} highlight />
          <Kpi label="Taxable Value" value={INR(gstr1Summary.totalTaxable)} />
          <Kpi label="CGST" value={INR(gstr1Summary.totalCgst)} />
          <Kpi label="SGST" value={INR(gstr1Summary.totalSgst)} />
          <Kpi label="IGST" value={INR(gstr1Summary.totalIgst)} />
          <Kpi label="Total Tax" value={INR(gstr1Summary.totalTax)} />
        </KpiGrid>
      )}

      <Tabs tabs={tabs} value={tab} onChange={handleTabChange} />

      {loading && <GstTabSkeleton tab={tab} />}

      {!loading && tab === 'gstr1' && (
        <div className="space-y-4">
          {!gstr1Summary ? (
            <EmptyState title="Select a date range and click Fetch Report." />
          ) : (
            <>
              <Card title={`B2B Invoices (${gstr1B2B.length})`} flush>
                <DataTable bare paged autoCards sortNs="b2b" rows={keyed(gstr1B2B)} cols={invoiceCols(true)} rowKey={kk} empty="No B2B invoices in this period." />
              </Card>
              <Card title={`B2C Invoices (${gstr1B2C.length})`} flush>
                <DataTable bare paged autoCards sortNs="b2c" rows={keyed(gstr1B2C)} cols={invoiceCols(false)} rowKey={kk} empty="No B2C invoices in this period." />
              </Card>
              <Card title="HSN Summary" flush>
                <DataTable bare paged autoCards sortNs="hsn" rows={keyed(hsnSummary)} cols={hsnCols} rowKey={kk} empty="No HSN lines in this period." />
              </Card>
            </>
          )}
        </div>
      )}

      {!loading && tab === 'gstr3b' && (
        <div className="space-y-4">
          {gstr3b ? (
            <>
              <Card title="GSTR-3B Summary">
                <Fields>
                  <Field label="Entity" value={gstr3b.legalName} />
                  <Field label="GSTIN" value={gstr3b.gstin} mono />
                </Fields>
              </Card>
              <Card title="3.1 Details of Outward Supplies">
                <KpiGrid>
                  <Kpi label="Taxable Value" value={INR(gstr3b.table31.outwardTaxable.taxableValue)} />
                  <Kpi label="Integrated Tax (IGST)" value={INR(gstr3b.table31.outwardTaxable.integratedTax)} />
                  <Kpi label="Central Tax (CGST)" value={INR(gstr3b.table31.outwardTaxable.centralTax)} />
                  <Kpi label="State/UT Tax (SGST)" value={INR(gstr3b.table31.outwardTaxable.stateTax)} />
                </KpiGrid>
              </Card>
              <Card title="Tax Breakup by GST Rate" flush>
                <DataTable bare paged autoCards sortNs="rate" rows={keyed(gstr3b.summary.byGstRate)} cols={rateCols} rowKey={kk} empty="No tax lines in this period." />
              </Card>
              <Card title="6. Payment of Tax">
                <KpiGrid>
                  <Kpi label="IGST Payable" value={INR(gstr3b.summary.totalIgst)} />
                  <Kpi label="CGST Payable" value={INR(gstr3b.summary.totalCgst)} />
                  <Kpi label="SGST Payable" value={INR(gstr3b.summary.totalSgst)} />
                  <Kpi label="Total Payable" value={INR(gstr3b.summary.totalTax)} highlight />
                </KpiGrid>
              </Card>
              <Note>
                <span className="font-semibold">Note (Table 4 — ITC): </span>
                Input Tax Credit values are shown in the ITC Ledger tab. ITC is eligible only from received POs. Verify with purchase invoices before filing.
              </Note>
            </>
          ) : (
            <EmptyState title="Fetch data to view GSTR-3B." />
          )}
        </div>
      )}

      {!loading && tab === 'irn' && (
        <Card
          title="e-Invoice (IRN) Status"
          hint={allInvoices.length > 0 ? `${allInvoices.filter(r => r.irn).length} generated · ${allInvoices.filter(r => !r.irn).length} pending` : undefined}
          flush
        >
          <DataTable
            bare
            sortNs="irn"
            rows={keyed(allInvoices)}
            cols={irnCols}
            rowKey={kk}
            empty="No invoices in this period."
            mobileCard={r => (
              <div className="space-y-1 rounded-xl border border-border-default bg-surface-elevated px-4 py-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 break-words font-medium text-foreground">{r.invoice_number}</span>
                  <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums text-foreground">{money(r.total_amount)}</span>
                </div>
                <div className="flex items-center justify-between text-xs text-foreground-secondary">
                  <span>{fmtDate(r.invoice_date)}</span>
                  <StatusBadge status={r.irn_status} map={IRN_STATUS} label={r.irn_status && IRN_STATUS[r.irn_status] ? undefined : 'No IRN'} />
                </div>
              </div>
            )}
          />
        </Card>
      )}

      {!loading && tab === 'itc' && (
        <div className="space-y-4">
          {itcData ? (
            <>
              <Card title="Input Tax Credit Ledger">
                <KpiGrid>
                  <Kpi label="PO Line Items" value={String(itcData.summary.lineCount)} sub="From received POs" />
                  <Kpi label="Total Taxable Purchases" value={INR(itcData.summary.totalTaxable)} />
                  <Kpi label="Total ITC Claimable" value={INR(itcData.summary.totalTax)} sub="Verify with supplier invoices" highlight />
                </KpiGrid>
              </Card>
              <Card title="By Supplier" flush>
                <DataTable bare paged autoCards sortNs="itcsup" rows={keyed(itcData.supplierSummary)} cols={supplierCols} rowKey={kk} empty="No suppliers in this period." />
              </Card>
              <Card title="Line-level Detail" flush>
                <DataTable
                  bare
                  paged
                  sortNs="itc"
                  rows={keyed(itcData.rows)}
                  cols={itcCols}
                  rowKey={kk}
                  empty="No received purchase orders in this period."
                  mobileCard={r => (
                    <div className="space-y-1 rounded-xl border border-border-default bg-surface-elevated px-4 py-3 text-sm">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-medium text-foreground">{r.po_number}</div>
                          <div className="truncate text-xs text-foreground-secondary" title={r.supplier_name}>{r.supplier_name}</div>
                        </div>
                        <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums text-green-700 dark:text-green-400">{money(r.tax_amount)}</span>
                      </div>
                      <div className="text-xs text-foreground-muted">{r.product_name}</div>
                    </div>
                  )}
                />
              </Card>
              <Note>
                <span className="font-semibold">Note: </span>
                ITC is claimable only from suppliers with valid GSTIN. Verify all amounts against supplier tax invoices before filing GSTR-3B Table 4.
              </Note>
            </>
          ) : (
            <EmptyState title="No ITC data available." body="Ensure purchase orders are marked as received." />
          )}
        </div>
      )}
    </PageBody>
  )
}
