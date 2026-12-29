'use client'

import { useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import Papa from 'papaparse'
import { FileDown, FileUp, Loader2, X } from 'lucide-react'
import { Card } from '../_components/Card'
import BulkJobs, { type BulkItem } from '../_components/BulkJobs'
import { costAndBalance, fmtIn } from '../_components/finance'
import { useIndiaStore, useStoreCurrency } from '@controller/components/ecom/StoreRegion'
import { useToast } from '@/contexts/ToastContext'
import AIEnrichButton, { ECOM_ENRICH_ENDPOINT } from '@/components/admin/AIEnrichButton'
import { Segmented, fieldCls } from '../../_ui'
import { primaryBtn } from '../../onboard/ui'
import { DOCUMENT_TYPES, isDocumentType } from './columns'
import PdfLink from './PdfLink'
import Ltr from '@/components/ui/Ltr'

export interface Seller { name: string; gstin?: string; tax_id?: string; address?: string; phone?: string }
type Row = Record<string, string>

const BASE = '/api/ecom/svc/documents/documents/bulk'
const COLUMNS = ['reference', 'type', 'date', 'due_date', 'buyer_name', 'buyer_address', 'buyer_city', 'buyer_state', 'buyer_pincode', 'buyer_gstin', 'buyer_email', 'buyer_phone',
  'ship_to_name', 'ship_to_address', 'ship_to_city', 'ship_to_state', 'ship_to_pincode', 'item_description', 'hsn', 'quantity', 'unit', 'unit_price', 'gst_rate', 'discount', 'discount_pct', 'notes', 'terms',
  // Document-level (read from the first row of each reference)
  'doc_discount', 'doc_discount_pct', 'discount_label', 'shipping', 'charge_label', 'charge_amount', 'round_off', 'amount_paid']
const SAMPLE = [
  COLUMNS.join(','),
  'ORD-1001,invoice,,,Priya Sharma,"12 Lake View Rd",Chennai,Tamil Nadu,600042,,priya@example.com,,,,,,,Cordless drill 18V,8467,1,pc,6499,18,,,Thank you!,,,5,Festive offer,99,,,yes,',
  'ORD-1001,invoice,,,,,,,,,,,,,,,,Drill bit set (10 pc),8207,2,set,449,18,,10,,,,,,,,,,',
  'ORD-1002,invoice,,,Rahul Verma,"4 MG Road",Bengaluru,Karnataka,560001,29AAACR5055K1Z5,,,,,,,,Safety gloves,6116,10,pair,189,12,100,,,,,,,,Installation,500,,2000',
].join('\n')

// A store abroad: no GSTIN, HSN code or GST rate, and the postcode and tax ID under names it knows.
const COLUMNS_ABROAD = COLUMNS.filter(c => c !== 'hsn' && c !== 'gst_rate').map(c => c.replace('pincode', 'postcode').replace('gstin', 'tax_id'))
const ROWS_ABROAD: Row[] = [
  { reference: 'ORD-1001', type: 'invoice', buyer_name: 'Alex Morgan', buyer_address: '12 Sample Street', buyer_city: 'Sample Town', buyer_email: 'alex.morgan@example.com', item_description: 'Cordless drill 18V', quantity: '1', unit: 'pc', unit_price: '120', notes: 'Thank you!', doc_discount_pct: '5', discount_label: 'Special offer', shipping: '5' },
  { reference: 'ORD-1001', item_description: 'Drill bit set (10 pc)', quantity: '2', unit: 'set', unit_price: '15', discount_pct: '10' },
  { reference: 'ORD-1002', type: 'invoice', buyer_name: 'Sam Taylor', buyer_address: '4 Sample Square', buyer_city: 'Sample Town', item_description: 'Safety gloves', quantity: '10', unit: 'pair', unit_price: '5', discount: '5', charge_label: 'Installation', charge_amount: '40', amount_paid: '50' },
]
const SAMPLE_ABROAD = [COLUMNS_ABROAD, ...ROWS_ABROAD.map(r => COLUMNS_ABROAD.map(c => r[c] ?? ''))].map(cells => cells.join(',')).join('\n')

const party = (r: Row, p: 'buyer' | 'ship_to', india: boolean) => {
  const v = (k: string) => r[`${p}_${k}`]?.trim() || undefined
  if (!v('name')) return undefined
  const base = { name: v('name'), address: v('address'), city: v('city'), state: v('state'), pincode: v('pincode'), gstin: v('gstin'), email: v('email'), phone: v('phone') }
  return india ? base : { ...base, pincode: base.pincode ?? v('postcode'), tax_id: v('tax_id') }
}
// Grouping commas, spaces and any currency sign are dropped, whichever currency the sheet was typed in.
const num = (s: string | undefined) => (s?.trim() ? Number(s.replace(/[,\s\p{Sc}]/gu, '')) : undefined)

// Preview only (GST-inclusive prices assumed); the service computes the real totals.
function approxTotal(d: any) {
  const net = d.items.reduce((s: number, i: any) => { const g = i.quantity * i.unit_price; return s + g - (i.discount_pct != null ? (g * i.discount_pct) / 100 : i.discount ?? 0) }, 0)
  const off = d.discount ? Math.min(net, d.discount.amount ?? (net * d.discount.percent) / 100) : 0
  const total = net - off + (d.charges ?? []).reduce((s: number, c: any) => s + c.amount, 0)
  return d.round_off ? Math.round(total) : total
}

const ROW_ERRORS = {
  noReference: 'Row {row}: reference is empty',
  noBuyer: 'Row {row}: buyer_name is required on the first row of {ref}',
  bothDocDiscounts: 'Row {row}: use doc_discount or doc_discount_pct, not both',
  noItem: 'Row {row}: item_description is empty',
  badQuantity: 'Row {row}: quantity must be a number above 0',
  badPrice: 'Row {row}: unit_price must be a number',
  bothDiscounts: 'Row {row}: use discount or discount_pct, not both',
}
type Say = (id: keyof typeof ROW_ERRORS, values: Record<string, string | number>) => string
const english: Say = (id, values) => ROW_ERRORS[id].replace(/\{(\w+)\}/g, (_, k) => String(values[k]))

/** CSV rows → one document per `reference` (rows sharing it are its line items). */
export function groupRows(rows: Row[], fallbackType: string, say: Say = english, india = true) {
  const errors: string[] = []
  const docs = new Map<string, any>()
  rows.forEach((r, i) => {
    const line = i + 2
    const ref = r.reference?.trim()
    if (!ref) return void errors.push(say('noReference', { row: line }))
    let d = docs.get(ref)
    if (!d) {
      const buyer = party(r, 'buyer', india)
      if (!buyer) errors.push(say('noBuyer', { row: line, ref }))
      d = { reference: ref, type: r.type?.trim() || fallbackType, buyer, ship_to: party(r, 'ship_to', india), date: r.date?.trim() || undefined, due_date: r.due_date?.trim() || undefined, notes: r.notes?.trim() || undefined, terms: r.terms?.trim() || undefined, items: [] }
      const docAmt = num(r.doc_discount), docPct = num(r.doc_discount_pct)
      if (docAmt != null && docPct != null) errors.push(say('bothDocDiscounts', { row: line }))
      else if (docAmt != null || docPct != null) d.discount = { ...(docAmt != null ? { amount: docAmt } : { percent: docPct }), label: r.discount_label?.trim() || undefined }
      const charges = [['Shipping', num(r.shipping)], [r.charge_label?.trim() || 'Other charges', num(r.charge_amount)]].filter(([, a]) => a != null && (a as number) > 0)
      if (charges.length) d.charges = charges.map(([label, amount]) => ({ label, amount }))
      if (/^(1|y|yes|true)$/i.test(r.round_off?.trim() ?? '')) d.round_off = true
      if (num(r.amount_paid) != null) d.amount_paid = num(r.amount_paid)
      docs.set(ref, d)
    }
    const quantity = num(r.quantity), unit_price = num(r.unit_price)
    if (!r.item_description?.trim()) return void errors.push(say('noItem', { row: line }))
    if (!quantity || quantity <= 0 || Number.isNaN(quantity)) return void errors.push(say('badQuantity', { row: line }))
    if (unit_price == null || Number.isNaN(unit_price) || unit_price < 0) return void errors.push(say('badPrice', { row: line }))
    const discount = num(r.discount), discount_pct = num(r.discount_pct)
    if (discount != null && discount_pct != null) return void errors.push(say('bothDiscounts', { row: line }))
    d.items.push({ description: r.item_description.trim(), hsn: r.hsn?.trim() || undefined, quantity, unit: r.unit?.trim() || undefined, unit_price, gst_rate: num(r.gst_rate) ?? (india ? 18 : 0), discount: discount ?? 0, ...(discount_pct != null ? { discount_pct } : {}) })
  })
  return { docs: [...docs.values()].filter(d => d.items.length), errors }
}

// i18n-keys: controller.ecom.documents.types.*, controller.ecom.documents.typeNames.*, controller.ecom.documents.bulk.rowError.*, controller.ecom.documents.bulk.headers.*
/** `balance`: the wallet's rupees, what the cost is checked against; `wallet`: as the Wallet page shows it, the cost read in its
 *  currency too. */
export default function BulkDocuments({ seller, prices, balance, wallet }: { seller: Seller | null; prices: Record<string, number>; balance: number; wallet?: { balance: number; currency: string; perInr: number } }) {
  const t = useTranslations('controller.ecom')
  const { showToast } = useToast()
  // The documents are in the store's currency; what Jeffi charges for them is in rupees, read as the wallet is shown.
  const currency = useStoreCurrency()
  const india = useIndiaStore()
  const [type, setType] = useState('invoice')
  const [file, setFile] = useState<{ name: string; rows: Row[] } | null>(null)
  const [reference, setReference] = useState('')
  const [busy, setBusy] = useState(false)
  const [serverErrors, setServerErrors] = useState<string[]>([])
  const [refresh, setRefresh] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  const parsed = useMemo(() => (file ? groupRows(file.rows, type, (id, values) => t(`documents.bulk.rowError.${id}`, values), india) : null), [file, type, t, india])
  const cost = parsed ? parsed.docs.reduce((s, d) => s + (prices[d.type] ?? 0), 0) : 0

  const typeName = (v: string) => (isDocumentType(v) ? t(`documents.typeNames.${v}`) : v.replace('_', ' '))

  function onFile(f: File | undefined) {
    if (!f) return
    Papa.parse<Row>(f, {
      header: true, skipEmptyLines: 'greedy', transformHeader: h => h.trim().toLowerCase().replace(/\s+/g, '_'),
      complete: r => { setFile({ name: f.name, rows: r.data }); setServerErrors([]); setReference(f.name.replace(/\.csv$/i, '')) },
      error: () => showToast(t('documents.bulk.csvError'), 'error'),
    })
    if (input.current) input.current.value = ''
  }

  function sample() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([india ? SAMPLE : SAMPLE_ABROAD], { type: 'text/csv' }))
    a.download = 'bulk-documents-sample.csv'
    a.click()
    URL.revokeObjectURL(a.href)
  }

  async function start() {
    if (!parsed?.docs.length || !seller) return
    setBusy(true)
    const r = await fetch(BASE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type, seller, reference: reference || undefined, items: parsed.docs }) })
    const body = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) {
      setServerErrors((body.details ?? []).map((d: any) => `${parsed.docs[d.index]?.reference ?? `#${d.index + 1}`}: ${d.message}`))
      return showToast(body.message ?? t('documents.bulk.startError'), 'error')
    }
    showToast(t('documents.bulk.rendering', { total: body.total }), 'success')
    setFile(null)
    setRefresh(n => n + 1)
  }

  const errors = [...(parsed?.errors ?? []), ...serverErrors]
  const form = (
    <Card title={t('documents.bulk.newJob')}>
      {!seller ? (
        <p className="text-sm text-foreground-secondary [overflow-wrap:anywhere]">
          {t('documents.bulk.needBusiness')}{' '}
          <Link href="/dashboard/business#kyb-profile" className="font-semibold ecom-accent-text hover:underline">{t('documents.bulk.addBusiness')}</Link>
        </p>
      ) : !file ? (
        <div className="space-y-4">
          <p className="text-sm text-foreground-secondary [overflow-wrap:anywhere]">{t.rich('documents.bulk.intro', {
            code: chunks => <code>{chunks}</code>,
            strong: chunks => <strong>{chunks}</strong>,
            name: seller.name,
            gstin: seller.gstin || seller.tax_id ? ` · ${seller.gstin || seller.tax_id}` : '',
          })}</p>
          <div className="flex flex-wrap gap-2">
            <input ref={input} type="file" accept=".csv,text/csv" hidden onChange={e => onFile(e.target.files?.[0])} />
            <button type="button" onClick={() => input.current?.click()} className="ecom-sheen inline-flex min-h-11 max-md:min-h-control max-w-full items-center gap-1.5 rounded-full ecom-accent-bg px-4 text-sm font-semibold text-white ecom-focus"><FileUp className="w-4 h-4 shrink-0" /> <span className="truncate">{t('documents.bulk.uploadCsv')}</span></button>
            <button type="button" onClick={sample} className="inline-flex min-h-11 max-md:min-h-control max-w-full items-center gap-1.5 rounded-full border border-border-default px-4 text-sm font-semibold ecom-hover ecom-focus"><FileDown className="w-4 h-4 shrink-0" /> <span className="truncate">{t('documents.bulk.sampleCsv')}</span></button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">{file.name}</span>
            <span className="text-xs text-foreground-muted">{t('documents.bulk.summary', { rows: file.rows.length, docs: parsed!.docs.length })}</span>
            <button type="button" aria-label={t('documents.bulk.removeFile')} onClick={() => { setFile(null); setServerErrors([]) }} className="ms-auto inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-foreground-muted ecom-hover ecom-focus"><X className="w-4 h-4" /></button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-foreground-muted">{t('documents.bulk.fallbackType')}</span>
            <Segmented ariaLabel={t('documents.bulk.fallbackTypeAria')} size="sm" wrap="rows" value={type} onChange={setType} options={DOCUMENT_TYPES.map(k => ({ value: k, label: t(`documents.types.${k}`) }))} />
          </div>
          <label className="block text-xs text-foreground-muted">{t('documents.bulk.jobName')}
            <div className="mt-1 flex max-w-sm items-center gap-2"><input value={reference} onChange={e => setReference(e.target.value.slice(0, 120))} className={`block h-9 max-md:h-control w-full min-w-0 rounded-lg bg-surface-elevated px-3 text-sm text-foreground ${fieldCls}`} />
              <AIEnrichButton placement="inline" fieldLabel={t('documents.bulk.jobNameAi')} value={reference} onChange={v => setReference(v.slice(0, 120))} scope="mailer:write" endpoint={ECOM_ENRICH_ENDPOINT} format="plain" maxLength={120} write context={`A short internal name for a bulk document render job (${parsed?.docs.length ?? 0} documents of type ${type}).`} /></div>
          </label>
          {parsed!.docs.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-border-default">
              <table className="w-full text-xs">
                <thead className="org-sand text-foreground-secondary"><tr>{(['reference', 'type', 'buyer', 'items', 'total'] as const).map(h => <th key={h} className="px-3 py-1.5 text-start font-semibold">{t(`documents.bulk.headers.${h}`)}</th>)}</tr></thead>
                <tbody className="divide-y divide-border-default">
                  {parsed!.docs.slice(0, 5).map(d => (
                    <tr key={d.reference}><td className="px-3 py-1.5"><span className="block max-w-[6rem] truncate sm:max-w-[10rem]" title={d.reference}><Ltr>{d.reference}</Ltr></span></td><td className="px-3 py-1.5 capitalize">{typeName(d.type)}</td><td className="px-3 py-1.5"><span className="block max-w-[6rem] truncate sm:max-w-[10rem]" title={d.buyer?.name}>{d.buyer?.name ?? '—'}</span></td><td className="px-3 py-1.5">{d.items.length}</td>
                      <td className="px-3 py-1.5 tabular-nums">{fmtIn(approxTotal(d), currency)}</td></tr>
                  ))}
                </tbody>
              </table>
              {parsed!.docs.length > 5 && <p className="px-3 py-1.5 text-xs text-foreground-muted">{t('documents.bulk.more', { count: parsed!.docs.length - 5 })}</p>}
            </div>
          )}
          {errors.length > 0 && (
            <div className="rounded-lg org-rose p-3 text-xs org-burgundy-text [overflow-wrap:anywhere]">
              <div className="mb-1 font-semibold">{t('documents.bulk.problems', { count: errors.length })}</div>
              <ul className="list-disc space-y-0.5 ps-4">{errors.slice(0, 8).map(e => <li key={e}>{e}</li>)}</ul>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-3">
            <span className={`text-xs ${cost > balance ? 'org-burgundy-text font-semibold' : 'text-foreground-muted'}`}>
              {t(cost > balance ? 'documents.bulk.costShort' : 'documents.bulk.cost', costAndBalance(cost, balance, wallet))}
            </span>
            <button type="button" disabled={busy || !parsed!.docs.length || parsed!.errors.length > 0 || parsed!.docs.length > 1000} onClick={start}
              className={primaryBtn}>
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} {t('documents.bulk.render', { count: parsed!.docs.length })}
            </button>
          </div>
        </div>
      )}
    </Card>
  )

  return (
    <BulkJobs
      base={BASE}
      form={form}
      refreshKey={refresh}
      columns={[t('documents.bulk.headers.reference'), t('documents.bulk.document'), t('documents.columns.total'), '']}
      row={(it: BulkItem) => [
        <span key="r" className="block max-w-[14rem] truncate text-xs" title={it.reference ?? undefined}>{it.reference ?? '—'}</span>,
        it.result ? <span key="n" className="font-mono text-xs"><Ltr>{it.result.number}</Ltr><span className="ms-1.5 font-sans capitalize text-foreground-muted">{typeName(it.result.type)}</span></span> : '—',
        it.result ? <span key="t" className="tabular-nums">{fmtIn(it.result.totals.total, currency)}</span> : '—',
        it.result ? <span key="l" className="inline-flex items-center gap-3 text-xs"><a href={it.result.view_url} target="_blank" rel="noreferrer" className="max-md:relative max-md:hit-44 font-semibold org-brown hover:underline">{t('documents.view')}</a><PdfLink href={it.result.pdf_url} className="inline-flex items-center gap-1 font-semibold org-brown hover:underline" /></span> : null,
      ]}
    />
  )
}
