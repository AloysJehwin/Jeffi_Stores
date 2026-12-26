'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { DEFAULT_CURRENCY, formatNumber } from '@jeffi/i18n'
import { isRegistered } from '@jeffi/gst/src/e-invoice'
import { separateBilling } from '@jeffi/gst/src/order-address'
import { AlertTriangle, Check, Download, FileCheck, FilePen, FilePlus, Plus, QrCode, Rocket, Save, X } from 'lucide-react'
import { INVOICE_ALIASES, INVOICE_FIELDS, INVOICE_SEARCH } from '@jeffi/list-filters/fields'
import { TabAction, TabActionsPortal, PageHeader, PAYMENT_STATUS, StatusBadge, badgeCls, Dialog, DraftLockBadge, DraftLockBanner, EmptyState, Field, Fields, LockedFieldset, FormFooter, FormButton, fieldInputCls, InfiniteFooter, ListBusy, ListFilters, SortTh, fetchJson, useFilterQuery, useInfiniteList, useListSort, type SortCol, type StatusMap } from '@/components/admin/kit'
import { useDraftLock } from '@/hooks/useDraftLock'
import { lockHeaders } from '@/lib/client/draft-lock-client'
import { ap } from '@/lib/shared/admin-path'
import { useToast } from '@/contexts/ToastContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useCountryOptions } from '@/hooks/useCountryOptions'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import CountryPhoneInput from '@admin/app/(admin)/admin/warehouses/CountryPhoneInput'
import { addressCountryCode, addressFormat, postcodeLabel } from '@/lib/shared/address-formats'
import { moneyText } from '@/lib/orders/store-money'
import { indianMobileDigits, toE164 } from '@/lib/shared/phone'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { istToday } from '@/lib/overview/period'
import RowActions, { type RowAction } from '@/components/admin/RowActions'
import HoverCard from '@/components/ui/HoverCard'
import Popover from '@/components/ui/Popover'
import { gstRateValue } from '@/lib/catalog/gst-rates'
import { savedLinePrice } from '@/lib/documents/saved-line'
import AdminSelect from '@/components/admin/AdminSelect'
import LineItemsSection, {
  newLineItem,
  startGstRate,
  fetchSeedLineItem,
  type LineExtras,
  type LineItem as LILineItem,
  isBlankLine,
  validateLineItems,
  validateDraftLines,
  lineItemPayload,
  apiErrorMessage,
  insufficientMessage,
  withHeldStock,
} from '@/components/admin/LineItemsSection'
import BatchPickerModal, { type BatchPickerItem } from '@/components/admin/BatchPickerModal'
import SerialEntryModal, {
  type SerialItem,
  type SerialAssignment,
  SerialPicker,
} from '@/components/admin/SerialEntryModal'
import DatePicker from '@/components/ui/DatePicker'
import Toggle from '@/components/ui/Toggle'
import QrPaymentDialog, { createQrIntent, type QrIntent, type QrResult } from '@/components/admin/payments/QrPaymentDialog'
import InvoicesMobileList from './_components/InvoicesMobileList'
import { MobileSort } from '@/components/admin/kit/list-sort'
import { LoadingForm, LoadingTable } from '@/components/admin/kit/skeleton'
import { Pager, usePagedRows } from '@/components/admin/kit/pager'
import Ltr from '@/components/ui/Ltr'

// Sort column labels are catalog keys, translated at render.
// i18n-keys: admin.commerce.invoices.cols.*
const DRAFT_SORT_COLS: SortCol[] = [
  { key: 'order_number', label: 'orderNo' },
  { key: 'customer', label: 'customer' },
  { key: 'phone', label: 'phone' },
  { key: 'amount', label: 'amount', type: 'number' },
  { key: 'stock', label: 'stock', type: 'number' },
  { key: 'created', label: 'created', type: 'date' },
]

const DRAFT_SORT_VALUE: Record<string, (d: any) => string | number> = {
  order_number: d => String(d.order_number ?? ''),
  customer: d => String(d.customer_name ?? '').toLowerCase(),
  phone: d => String(d.customer_phone ?? ''),
  amount: d => Number(d.total_amount) || 0,
  // Lines short or out of stock: the worst drafts lead when sorted high-first.
  stock: d => Number(d.short_items ?? 0) + Number(d.out_of_stock_items ?? 0),
  created: d => String(d.created_at ?? ''),
}

// i18n-keys: admin.commerce.invoices.cols.*
const INVOICE_SORT_COLS: SortCol[] = [
  { key: 'invoice_number', label: 'invoiceNo' },
  { key: 'customer_name', label: 'customer' },
  { key: 'invoice_date', label: 'date', type: 'date' },
  { key: 'total_amount', label: 'amount', type: 'number' },
  { key: 'payment_status', label: 'payment' },
  { key: 'source', label: 'source' },
  { key: 'irn_status', label: 'irn' },
]

export interface Invoice {
  id: string
  order_number: string
  invoice_number: string
  invoice_date: string
  customer_name: string
  customer_phone: string
  customer_email: string
  total_amount: string
  taxable_amount: string
  cgst_amount: string
  sgst_amount: string
  igst_amount: string
  payment_status: string
  status: string
  source: string
  buyer_gstin: string | null
  irn: string | null
  irn_status: string | null
  eway_bill_no: string | null
  pdf_url: string | null
  /** The number is AJIO's: we hold no PDF of it. */
  ajio_invoice?: boolean
}

type LineItem = LILineItem

type View = 'list' | 'create' | 'edit'

// i18n-keys: admin.commerce.invoices.paymentModes.*
const PAYMENT_MODES = [
  { value: 'cash', key: 'cash', paid: true },
  { value: 'upi', key: 'upi', paid: true },
  { value: 'upi_qr', key: 'upiQr', paid: true },
  { value: 'credit', key: 'credit', paid: false },
]
// Abroad: cash, the shop's own card terminal, or credit; UPI and its QR are India's.
const PAYMENT_MODES_ABROAD = [
  { value: 'cash', key: 'cash', paid: true },
  { value: 'card', key: 'card', paid: true },
  { value: 'credit', key: 'credit', paid: false },
]

// i18n-keys: admin.commerce.financial.payMethod.*
// Ways a paid invoice may have been marked paid by that the form does not offer: shown as one more choice, so a save keeps it.
const KEPT_WAYS: Record<string, string> = {
  bank_transfer: 'financial.payMethod.bankTransfer',
  cheque: 'financial.payMethod.cheque',
  card: 'invoices.paymentModes.card',
  upi: 'invoices.paymentModes.upi',
}

// Order source -> catalog key.
const SOURCE_KEY: Record<string, string> = { online: 'online', offline: 'offline', cash_sale: 'offline', business: 'business' }

function fmt(n: number) {
  return formatNumber(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const inputCls = fieldInputCls
const labelCls = 'block text-xs font-medium text-foreground-secondary mb-1.5'

export const SOURCE_STATUS: StatusMap = {
  online: { label: 'Online', tone: 'blue' },
  offline: { label: 'Offline', tone: 'muted' },
  cash_sale: { label: 'Offline', tone: 'muted' },
  business: { label: 'Business', tone: 'green' },
}

// Badge class strings; other lists still key on these.
export const PAYMENT_COLORS: Record<string, string> = Object.fromEntries(Object.entries(PAYMENT_STATUS).map(([k, v]) => [k, badgeCls(v.tone)]))
export const SOURCE_COLORS: Record<string, string> = Object.fromEntries(Object.entries(SOURCE_STATUS).map(([k, v]) => [k, badgeCls(v.tone)]))

// section 'drafts' (the Drafts tab) shows only the draft invoices awaiting finalization; 'list' the invoices.
// storeStateCode: the store's GST state code (Indian stores), so a buyer in another state is shown IGST.
export default function InvoicesClient({ canWrite = false, section = 'list', storeStateCode = '' }: { canWrite?: boolean; section?: 'list' | 'drafts'; storeStateCode?: string }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const ta = useTranslations('account')
  const f = useStoreFormatters()
  const fmtDate = (s: string) => (s ? f.date(s) : '')
  const india = useStoreIsIndia()
  const region = useStoreConfig().region
  const currency = region?.currency
  // Abroad each address has a country, the store's own until another one is chosen or loaded; an Indian invoice has none.
  // It names the state and the postcode, and the GSTIN field is an optional tax ID.
  const home = region?.country ?? 'IN'
  const countries = useCountryOptions()
  const countryOf = (address: any) => (india ? '' : addressCountryCode(address, home))
  const stateLabel = (c?: string) => (c ? ta(`addressFormat.region.${addressFormat(c).regionLabel}`) : t('invoices.form.state'))
  const postcodeText = (c?: string) => (c ? ta(`addressFormat.postcode.${postcodeLabel(c)}`) : t('invoices.form.postalCode'))
  const countryField = (id: string, value: string, onChange: (code: string) => void) => (
    <div>
      <label htmlFor={id} className={labelCls}>{ta('addressFormat.country')}</label>
      <AdminSelect id={id} options={countries} value={value} onChange={onChange} />
    </div>
  )
  const offeredModes = india ? PAYMENT_MODES : PAYMENT_MODES_ABROAD
  // A loaded phone: India keeps its 10 digits, abroad the saved E.164 number stays whole.
  // Abroad a saved number loads whole, in its saved (E.164) form.
  const loadedPhone = (raw: string, from: string) => (india ? raw.replace(/^\+?91/, '').replace(/\D/g, '').slice(-10) : toE164(raw, from) ?? raw)
  // Amounts in the store's currency; India keeps its rupee text.
  const cur = (v: string) => moneyText(parseFloat(v), currency, fmt(parseFloat(v)))
  const owed = (n: number) => moneyText(n, currency, f.number(n, { maximumFractionDigits: 2 }))
  // i18n-keys: admin.commerce.invoices.source.*
  const sourceText = (source: string) => t(`invoices.source.${SOURCE_KEY[source] ?? 'offline'}`)
  // i18n-keys: admin.commerce.invoices.cols.*
  const draftCols = DRAFT_SORT_COLS.map(c => ({ ...c, label: t(`invoices.cols.${c.label}`) }))
  // i18n-keys: admin.commerce.invoices.cols.*
  const invoiceCols = INVOICE_SORT_COLS.filter(c => india || c.key !== 'irn_status').map(c => ({ ...c, label: t(`invoices.cols.${c.label}`) }))
  const { showToast } = useToast()
  const confirm = useConfirm()
  const searchParams = useSearchParams()
  const router = useRouter()
  const [view, setViewState] = useState<View>(() => {
    const v = searchParams.get('view')
    return v === 'create' || v === 'edit' ? v : 'list'
  })
  const [editId, setEditId] = useState<string | null>(null)

  // sync view state when URL changes (browser back/forward)
  useEffect(() => {
    const v = searchParams.get('view')
    const next: View = v === 'create' || v === 'edit' ? v : 'list'
    setViewState(next)
    if (next === 'list') {
      resetForm()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  // open editor directly when ?edit=<id>&view=edit is in the URL (reload or direct link)
  const editIdRef = useRef<string | null>(null)
  useEffect(() => {
    const editParam = searchParams.get('edit')
    if (editParam && searchParams.get('view') === 'edit' && editIdRef.current !== editParam) {
      editIdRef.current = editParam
      openEdit(editParam)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams.toString()])

  // Deep-link preseed (scan → New Invoice): ?product=<id> with no ?edit seeds the
  // first line item of a fresh editor. Best-effort; skips if editing an existing invoice.
  const seededProductRef = useRef(false)
  useEffect(() => {
    if (seededProductRef.current) return
    const pid = searchParams.get('product')
    if (!pid || searchParams.get('edit')) return
    seededProductRef.current = true
    const vid = searchParams.get('variant')
    let cancelled = false
    fetchSeedLineItem(pid, vid, india).then(seed => {
      if (cancelled || !seed) return
      setItems(prev => (prev.length === 1 && !prev[0].product_id ? [seed] : [seed, ...prev]))
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function navigateView(next: View, id?: string) {
    setViewState(next)
    if (next === 'list') {
      editIdRef.current = null
      router.back()
    } else {
      const params = new URLSearchParams(window.location.search)
      params.set('view', next)
      if (id) params.set('edit', id)
      else params.delete('edit')
      router.push(ap(`/admin/invoices?${params.toString()}`), { scroll: false })
    }
  }

  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null)
  const [cancellingId, setCancellingId] = useState<string | null>(null)
  const [sendingEmailId, setSendingEmailId] = useState<string | null>(null)
  // Filters live in the URL (from / to is the invoice date, shared with the Overview period).
  const filters = useFilterQuery(INVOICE_FIELDS, { aliases: INVOICE_ALIASES })
  const { sort, dir } = useListSort()
  // The drafts strip loads every draft, so its headers sort in memory (?drafts.sort).
  const draftSort = useListSort('drafts')

  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [customerEmail, setCustomerEmail] = useState('')
  const [addressLine1, setAddressLine1] = useState('')
  const [addressLine2, setAddressLine2] = useState('')
  const [city, setCity] = useState('')
  const [state, setState] = useState('')
  const [postalCode, setPostalCode] = useState('')
  const [chosenCountry, setCountry] = useState('')
  const country = india ? undefined : chosenCountry || home
  const [buyerGstin, setBuyerGstin] = useState('')
  const [paymentMode, setPaymentMode] = useState('cash')
  const [keptWay, setKeptWay] = useState('')
  const paymentModes = keptWay && !offeredModes.some(m => m.value === keptWay) ? [...offeredModes, { value: keptWay, key: '', paid: true }] : offeredModes
  const modeText = (m: { value: string; key: string }) =>
    m.key ? t(`invoices.paymentModes.${m.key}`) : KEPT_WAYS[m.value] ? t(KEPT_WAYS[m.value]) : m.value.charAt(0).toUpperCase() + m.value.slice(1).replace(/_/g, ' ')
  const [qrIntent, setQrIntent] = useState<QrIntent | null>(null)

  // Buyer (Bill to) — separate from consignee
  const [buyerSame, setBuyerSame] = useState(true)
  // The accounts picked from the customer search; the order keeps its customer's while it carries their mail or phone.
  const [pickedCustomer, setPickedCustomer] = useState<string | null>(null)
  const [pickedBuyer, setPickedBuyer] = useState<string | null>(null)
  const customerId = buyerSame ? pickedCustomer : pickedBuyer
  const [buyerSearch, setBuyerSearch] = useState('')
  const [buyerResults, setBuyerResults] = useState<any[]>([])
  const [showBuyerDrop, setShowBuyerDrop] = useState(false)
  const buyerTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [buyerName, setBuyerName] = useState('')
  const [buyerPhone, setBuyerPhone] = useState('')
  const [buyerEmail, setBuyerEmail] = useState('')
  const [buyerAddr1, setBuyerAddr1] = useState('')
  const [buyerAddr2, setBuyerAddr2] = useState('')
  const [buyerCity, setBuyerCity] = useState('')
  const [buyerStateVal, setBuyerStateVal] = useState('')
  const [buyerPostalCode, setBuyerPostalCode] = useState('')
  const [chosenBuyerCountry, setBuyerCountry] = useState('')
  const buyerCountry = india ? undefined : chosenBuyerCountry || home
  const [buyerGstinBill, setBuyerGstinBill] = useState('')
  // An invoice carries one GSTIN: the bill-to party's when billed separately.
  const invoiceGstin = buyerSame ? buyerGstin : buyerGstinBill || buyerGstin
  // The "Buyer (Bill to)" every save sends, null while it is the consignee.
  const billTo = buyerSame
    ? null
    : {
        name: buyerName.trim() || customerName, phone: buyerPhone, email: buyerEmail, addressLine1: buyerAddr1,
        addressLine2: buyerAddr2, city: buyerCity, state: buyerStateVal, postalCode: buyerPostalCode, country: buyerCountry,
      }

  const [custSearch, setCustSearch] = useState('')
  const [custResults, setCustResults] = useState<any[]>([])
  const [showCustDrop, setShowCustDrop] = useState(false)
  const custBox = useRef<HTMLDivElement>(null)
  const buyerBox = useRef<HTMLDivElement>(null)
  const custTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [invoiceDate, setInvoiceDate] = useState('')
  const [notes, setNotes] = useState('')
  const [creditWarning, setCreditWarning] = useState<{ outstanding: number; creditLimit: number } | null>(null)
  const [items, setItems] = useState<LineItem[]>([newLineItem(india)])
  // The order's own discounts, delivery and services, which an amendment keeps: they count in its total.
  const [extras, setExtras] = useState<LineExtras>()
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [autoSaveStatus, setAutoSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const autoSaveInFlight = useRef(false)
  const [editLoading, setEditLoading] = useState(() => searchParams.get('view') === 'edit' && !!searchParams.get('edit'))
  const [drafts, setDrafts] = useState<any[]>([])
  const [draftsLoading, setDraftsLoading] = useState(false)
  const [finalizingId, setFinalizingId] = useState<string | null>(null)
  const [publishingId, setPublishingId] = useState<string | null>(null)
  const [editIsDraft, setEditIsDraft] = useState(false)
  // An amendment draft (AMD-…) is published onto its original, never finalized as a new invoice.
  const [editIsAmendment, setEditIsAmendment] = useState(false)
  const [amendsNumber, setAmendsNumber] = useState('')
  // A draft invoice belongs to the admin editing it; everyone else sees it read-only.
  const lock = useDraftLock({
    resourceType: 'invoice',
    resourceId: view === 'edit' && editIsDraft ? editId : null,
    // Approving a request for any draft saves the open draft first.
    flush: async () => {
      if (!autoSaveTimer.current) return
      clearTimeout(autoSaveTimer.current)
      autoSaveTimer.current = null
      await autoSaveDraft()
    },
  })

  // Delete the draft invoice: its holder, an unclaimed draft, or an owner role (audited).
  async function discardDraftInvoice() {
    const ok = await confirm({ title: t('invoices.discard.title'), message: t('invoices.discard.message'), confirmLabel: tc('actions.delete'), cancelLabel: t('invoices.discard.keep'), variant: 'danger' })
    if (!ok || !(await lock.discard())) return
    resetForm()
    navigateView('list')
    fetchDrafts()
  }

  // Batch picker for perishable line items
  const [batchPickerItem, setBatchPickerItem] = useState<BatchPickerItem | null>(null)
  const [batchAssignments, setBatchAssignments] = useState<Record<string, { batch_id: string; qty: number }[]>>({}) // lineItemId → [{batch_id, qty}]
  const [assignedBatchLabels, setAssignedBatchLabels] = useState<Record<string, string>>({}) // lineItemId → lot label(s)
  const [serialAssignments, setSerialAssignments] = useState<SerialAssignment[]>([])
  const [serialPickerItems, setSerialPickerItems] = useState<SerialItem[] | null>(null)
  // Inline (in-line-item) serial assignment: one SerialItem per serialized line,
  // fetched on demand. The modal path above still serves every other flow.
  const [inlineSerialItems, setInlineSerialItems] = useState<Record<string, SerialItem>>({})

  // Prune serial assignments whose line was removed or product cleared, so scanned
  // serials stay in lockstep with the current serialized lines (no orphans).
  useEffect(() => {
    const validIds = new Set(items.filter(it => it.product_id && it.serialized).map(it => it.id))
    setSerialAssignments(prev => {
      const next = prev.filter(sa => validIds.has(sa.order_item_id))
      return next.length === prev.length ? prev : next
    })
  }, [items])

  // Draft-list finalize batch/serial picker
  const [draftFinalizeId, setDraftFinalizeId] = useState<string | null>(null)
  const [draftBatchItems, setDraftBatchItems] = useState<BatchPickerItem[]>([])
  const [draftSerialItems, setDraftSerialItems] = useState<SerialItem[]>([])

  // Rows are ordered server-side (across all invoices) via ?sort&dir; 25 per page.
  const list = useInfiniteList<Invoice>({
    key: `${filters}|${sort}|${dir}`,
    pageSize: 25,
    getKey: i => i.id,
    fetchPage: async (p, signal) => {
      if (section === 'drafts') return { rows: [], total: 0 }
      const params = new URLSearchParams(filters)
      if (sort) {
        params.set('sort', sort)
        params.set('dir', dir)
      }
      params.set('page', String(p))
      const data = await fetchJson(`/api/admin/invoices?${params}`, signal)
      return { rows: data.invoices || [], total: data.total || 0 }
    },
  })
  const invoices = list.rows
  const sortedInvoices = invoices
  const loading = list.loading
  const fetchInvoices = list.reload

  // Quiet (after a change here or a live refresh): no skeleton, the drafts shown stay until the new list lands.
  const fetchDrafts = useCallback(async (quiet = true) => {
    if (!quiet) setDraftsLoading(true)
    try {
      const res = await fetch('/api/admin/invoices/drafts', { credentials: 'include' })
      if (res.ok) setDrafts((await res.json()).drafts || [])
    } catch {
      /* the drafts shown stay */
    } finally {
      if (!quiet) setDraftsLoading(false)
    }
  }, [])

  const sortedDrafts = (() => {
    const col = DRAFT_SORT_COLS.find(c => c.key === draftSort.sort)
    if (!col) return drafts
    const val = DRAFT_SORT_VALUE[col.key]
    const sign = draftSort.dir === 'asc' ? 1 : -1
    return [...drafts].sort((a, b) => {
      const x = val(a)
      const y = val(b)
      return (x < y ? -1 : x > y ? 1 : 0) * sign
    })
  })()
  const pagedDrafts = usePagedRows(sortedDrafts, 10, `${draftSort.sort}|${draftSort.dir}`)

  useEffect(() => {
    if (section === 'drafts') fetchDrafts(false)
  }, [fetchDrafts, section])
  useLiveRefresh(() => void fetchDrafts(), section === 'drafts')

  // Autosave draft every 30s when editing an existing draft
  useEffect(() => {
    if (!editId || !editIsDraft || lock.readOnly) return
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)
    autoSaveTimer.current = setTimeout(() => {
      void autoSaveDraft()
    }, 30000)
    return () => {
      if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)
    }
  }, [
    editId,
    editIsDraft,
    lock.readOnly,
    customerName,
    customerPhone,
    customerEmail,
    addressLine1,
    addressLine2,
    city,
    state,
    postalCode,
    country,
    invoiceGstin,
    buyerSame,
    buyerName,
    buyerPhone,
    buyerEmail,
    buyerAddr1,
    buyerAddr2,
    buyerCity,
    buyerStateVal,
    buyerPostalCode,
    buyerCountry,
    paymentMode,
    notes,
    items,
  ])

  async function finalizeDraft(id: string) {
    setFinalizingId(id)
    try {
      // Check if any items are perishable/serialized and need assignment
      const batchRes = await fetch(`/api/admin/inventory/batches/available?order_id=${id}`, { credentials: 'include' })
      const batchData = await batchRes.json()
      const hasBatch = batchData.items?.length > 0
      const hasSerial = batchData.serialized_items?.length > 0
      if (hasBatch || hasSerial) {
        setDraftFinalizeId(id)
        if (hasBatch) setDraftBatchItems(batchData.items)
        if (hasSerial) setDraftSerialItems(batchData.serialized_items)
        setFinalizingId(null)
        return
      }
      await doFinalizeDraft(id, [], [])
    } catch {
      showToast(t('invoices.toast.finalizeDraftFailed'), 'error')
      setFinalizingId(null)
    }
  }

  async function publishAmendmentDraft(id: string) {
    setPublishingId(id)
    try {
      const res = await fetch(`/api/admin/invoices/drafts/${id}/publish`, {
        method: 'POST',
        credentials: 'include',
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(apiErrorMessage(res, data, t('invoices.toast.publishFailed'), t), 'error')
        return
      }
      showToast(t('invoices.toast.publishedAs', { number: data.invoiceNumber || '' }), 'success')
      fetchDrafts()
      fetchInvoices()
    } catch {
      showToast(t('invoices.toast.publishFailed'), 'error')
    } finally {
      setPublishingId(null)
    }
  }

  async function doFinalizeDraft(
    id: string,
    batchAssignments: { order_item_id: string; batch_id: string; qty: number }[],
    serialAssignmentsArg: { order_item_id: string; serial_number: string }[]
  ) {
    setFinalizingId(id)
    try {
      const res = await fetch(`/api/admin/invoices/drafts/${id}/finalize`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ batch_assignments: batchAssignments, serial_assignments: serialAssignmentsArg }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(apiErrorMessage(res, data, t('invoices.toast.finalizeFailed'), t), 'error')
        return
      }
      // Final either way; say so when its mail did not go.
      if (data.emailed === false)
        showToast(t('invoices.toast.finalizedNotEmailed', { number: data.invoiceNumber || '', reason: String(data.emailError || '') }), 'warning')
      else showToast(t('invoices.toast.finalized', { number: data.invoiceNumber || '' }), 'success')
      fetchDrafts()
      fetchInvoices()
      if (data.invoiceUrl) window.open(data.invoiceUrl, '_blank')
    } catch {
      showToast(t('invoices.toast.finalizeDraftFailed'), 'error')
    } finally {
      setFinalizingId(null)
    }
  }

  function searchCustomers(q: string) {
    setCustSearch(q)
    if (custTimer.current) clearTimeout(custTimer.current)
    if (q.length < 2) {
      setCustResults([])
      setShowCustDrop(false)
      return
    }
    custTimer.current = setTimeout(async () => {
      const res = await fetch(`/api/admin/customers/search?q=${encodeURIComponent(q)}`)
      const data = await res.json()
      setCustResults(data.results || [])
      setShowCustDrop(true)
    }, 300)
  }

  async function checkCredit() {
    if (paymentMode !== 'credit' || !customerPhone.trim()) {
      setCreditWarning(null)
      return
    }
    const res = await fetch(`/api/admin/financial/receivables?customerPhone=${encodeURIComponent(customerPhone.trim())}`)
    const json = await res.json()
    if (json.summary?.total > 0 || json.rows?.[0]?.credit_limit > 0) {
      setCreditWarning({
        outstanding: json.summary.total,
        creditLimit: json.rows?.[0]?.credit_limit || 0,
      })
    } else {
      setCreditWarning(null)
    }
  }

  function selectCustomer(c: any) {
    setPickedCustomer(c.id)
    setCustomerName(c.addr_name || c.full_name || '')
    setCustomerPhone(loadedPhone(c.phone || '', countryOf(c)))
    setCustomerEmail(c.email || '')
    setAddressLine1(c.address_line1 || '')
    setAddressLine2(c.address_line2 || '')
    setCity(c.city || '')
    setState(c.state || '')
    setPostalCode(c.postal_code || '')
    setCountry(countryOf(c))
    setBuyerGstin(c.gst_number || '')
    setCustSearch('')
    setCustResults([])
    setShowCustDrop(false)
  }

  function searchBuyers(q: string) {
    setBuyerSearch(q)
    if (buyerTimer.current) clearTimeout(buyerTimer.current)
    if (q.length < 2) {
      setBuyerResults([])
      setShowBuyerDrop(false)
      return
    }
    buyerTimer.current = setTimeout(async () => {
      const res = await fetch(`/api/admin/customers/search?q=${encodeURIComponent(q)}`)
      const data = await res.json()
      setBuyerResults(data.results || [])
      setShowBuyerDrop(true)
    }, 300)
  }

  function selectBuyer(c: any) {
    setPickedBuyer(c.id)
    setBuyerName(c.addr_name || c.full_name || '')
    setBuyerPhone(loadedPhone(c.phone || '', countryOf(c)))
    setBuyerEmail(c.email || '')
    setBuyerAddr1(c.address_line1 || '')
    setBuyerAddr2(c.address_line2 || '')
    setBuyerCity(c.city || '')
    setBuyerStateVal(c.state || '')
    setBuyerPostalCode(c.postal_code || '')
    setBuyerCountry(countryOf(c))
    setBuyerGstinBill(c.gst_number || '')
    setBuyerSearch('')
    setBuyerResults([])
    setShowBuyerDrop(false)
  }

  function resetForm() {
    setPickedCustomer(null)
    setPickedBuyer(null)
    setCustomerName('')
    setCustomerPhone('')
    setCustomerEmail('')
    setAddressLine1('')
    setAddressLine2('')
    setCity('')
    setState('')
    setPostalCode('')
    setCountry('')
    setBuyerGstin('')
    setPaymentMode('cash')
    setKeptWay('')
    setInvoiceDate('')
    setNotes('')
    setItems([newLineItem(india)])
    setExtras(undefined)
    setFormError('')
    setEditId(null)
    setEditIsDraft(false)
    setEditIsAmendment(false)
    setAmendsNumber('')
    setCustSearch('')
    setCustResults([])
    setShowCustDrop(false)
    setBuyerSame(true)
    setBuyerSearch('')
    setBuyerResults([])
    setShowBuyerDrop(false)
    setBuyerName('')
    setBuyerPhone('')
    setBuyerEmail('')
    setBuyerAddr1('')
    setBuyerAddr2('')
    setBuyerCity('')
    setBuyerStateVal('')
    setBuyerPostalCode('')
    setBuyerCountry('')
    setBuyerGstinBill('')
    setBatchAssignments({})
    setSerialAssignments([])
    setSerialPickerItems(null)
  }

  async function openEdit(id: string) {
    editIdRef.current = id
    setEditLoading(true)
    try {
      // The names on the invoice, not their translation for the staff member reading: the form saves them.
      const res = await fetch(`/api/admin/orders/${id}?names=stored`, { credentials: 'include' })
      const data = await res.json()
      if (!res.ok) throw new Error('load failed')
      const order = data.order || data
      const orderItems: any[] = data.items || []
      const addr = order.shipping_address || {}

      setEditId(id)
      setPickedCustomer(null)
      setPickedBuyer(null)
      setCustomerName(order.customer_name || '')
      setCustomerPhone(loadedPhone(order.customer_phone || '', countryOf(addr)))
      setCustomerEmail(order.customer_email || '')
      setBuyerGstin(order.buyer_gstin || '')
      // The way it was paid; one whose QR is paid already shows UPI, as the QR choice asks for a new payment.
      const byQr = order.payment_mode === 'upi_qr' && (order.paid_via || 'upi_qr') === 'upi_qr'
      const way = order.payment_status !== 'paid' ? '' : byQr ? 'upi' : order.paid_via || 'cash'
      setKeptWay(way)
      setPaymentMode(way || 'credit')
      // An amendment keeps the day of the invoice it corrects.
      const dated = order.invoice_date ?? order.amends?.invoice_date
      setInvoiceDate(dated ? istToday(new Date(dated), region?.timeZone) : '')
      setAmendsNumber(order.amends?.invoice_number || '')
      setNotes(order.notes || '')

      setAddressLine1(addr.address_line1 || '')
      setAddressLine2(addr.address_line2 || '')
      setCity(addr.city || '')
      setState(addr.state || '')
      setPostalCode(addr.postal_code || '')
      setCountry(countryOf(addr))

      const billAddr = order.billing_address || {}
      const hasSeparateBilling = !!separateBilling({ ...addr, address_phone: addr.phone, billing_address: order.billing_address })
      setBuyerSame(!hasSeparateBilling)
      if (hasSeparateBilling) {
        // The buyer is the order's customer; the consignee is who the delivery address names.
        setCustomerName(addr.full_name || order.customer_name || '')
        setCustomerPhone(loadedPhone(addr.phone || '', countryOf(addr)))
        setCustomerEmail('')
        setBuyerGstin('')
        setBuyerName(billAddr.full_name || order.customer_name || '')
        setBuyerPhone(loadedPhone(billAddr.phone || order.customer_phone || '', countryOf(billAddr)))
        setBuyerEmail(order.customer_email || '')
        setBuyerAddr1(billAddr.address_line1 || '')
        setBuyerAddr2(billAddr.address_line2 || '')
        setBuyerCity(billAddr.city || '')
        setBuyerStateVal(billAddr.state || '')
        setBuyerPostalCode(billAddr.postal_code || '')
        setBuyerCountry(countryOf(billAddr))
        setBuyerGstinBill(order.buyer_gstin || '')
      }

      const amount = (v: unknown) => Number(v) || 0
      setExtras({
        discount: amount(order.discount_amount),
        businessDiscount: amount(order.business_discount_amount),
        shipping: amount(order.shipping_amount),
        codFee: amount(order.cod_fee_amount),
        services: amount(order.addons_amount),
      })
      setItems(
        orderItems.length > 0
          ? orderItems.map((it: any) => {
            const { price, discountPct } = savedLinePrice(it, order.currency || currency || DEFAULT_CURRENCY)
            return {
              id: it.id || Math.random().toString(36).slice(2),
              saved: true,
              product_id: it.product_id || null,
              is_custom: !it.product_id,
              product_name: it.product_name || '',
              product_sku: it.product_sku || '',
              variant_id: it.variant_id || null,
              sub_variant_id: it.sub_variant_id || null,
              variant_name: it.variant_name || '',
              hsn_code: it.hsn_code || '',
              // Abroad a saved line holds the rate of the store's own tax, which the typed price is not split by.
              gst_rate: india ? gstRateValue(parseFloat(it.gst_rate ?? startGstRate(india)) || 0) : startGstRate(false),
              quantity: String(Number(it.quantity ?? 1)),
              unit: !it.product_id ? it.buy_unit || 'PCS' : it.unit || 'pcs',
              buy_unit: it.product_id ? it.buy_unit || it.sold_unit || null : null,
              buy_mode: null,
              sell_unit_factor: Math.max(Number(it.sold_unit_factor) || 1, 1),
              sell_unit_dimension: null,
              available_units: [],
              selected_unit_key: '',
              unit_price: price,
              discount_pct: discountPct,
              mrp: price,
              ...withHeldStock(it.sub_variant?.inventory_quantity ?? it.variant?.inventory_quantity ?? it.inventory_quantity ?? null, it.held_quantity),
            }
          })
          : [newLineItem(india)]
      )

      setFormError('')
      // As saved: the address alone doesn't say whether it is a draft or an issued invoice being corrected.
      const isDraft = order.status === 'draft'
      setEditIsDraft(isDraft)
      setEditIsAmendment(isDraft && (!!order.draft_of_id || String(order.order_number || '').startsWith('AMD-')))
      navigateView('edit', id)
    } catch {
      showToast(t('invoices.toast.loadForEditFailed'), 'error')
      editIdRef.current = null
      if (searchParams.get('edit')) router.replace(ap('/admin/invoices?tab=drafts'), { scroll: false })
    } finally {
      setEditLoading(false)
    }
  }

  async function cancelInvoice(inv: Invoice) {
    setCancellingId(inv.id)
    try {
      const res = await fetch(`/api/admin/orders/${inv.id}/cancel`, { method: 'POST', credentials: 'include' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('invoices.toast.cancelFailed'))
      showToast(t('invoices.toast.cancelled', { number: inv.invoice_number }), 'success')
      fetchInvoices()
    } catch (err: any) {
      showToast(err.message, 'error')
    } finally {
      setCancellingId(null)
    }
  }

  async function sendInvoiceEmail(inv: Invoice) {
    setSendingEmailId(inv.id)
    try {
      const res = await fetch(`/api/admin/invoices/${inv.id}/resend-email`, { method: 'POST', credentials: 'include' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('invoices.toast.emailFailed'))
      showToast(t('invoices.toast.emailSent'), 'success')
    } catch (err: any) {
      showToast(err.message, 'error')
    } finally {
      setSendingEmailId(null)
    }
  }

  // What a draft stores. Half-filled lines (custom ones included) are kept; finalizing checks them.
  function draftBody() {
    return {
      customerName,
      customerPhone,
      customerEmail,
      addressLine1,
      addressLine2,
      city,
      state,
      postalCode,
      country,
      buyerGstin: invoiceGstin,
      billTo,
      customerId,
      paymentMode,
      invoiceDate,
      notes,
      items: items.filter(it => !isBlankLine(it)).map(lineItemPayload),
    }
  }

  function draftCheck(): string | null {
    if (!customerName.trim()) return t('invoices.validation.customerName')
    return validateDraftLines(items, t)
  }

  function goToDrafts() {
    setViewState('list')
    editIdRef.current = null
    router.replace(ap('/admin/invoices?tab=drafts'), { scroll: false })
  }

  // Save a new invoice as a draft without finalizing
  async function handleSaveDraft() {
    const problem = draftCheck()
    if (problem) {
      setFormError(problem)
      showToast(problem, 'error')
      return
    }
    setFormError('')
    setSubmitting(true)
    try {
      const res = await fetch('/api/admin/invoices/drafts', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...draftBody(), saveAsDraft: true }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const msg = apiErrorMessage(res, data, t('invoices.toast.saveDraftFailed'), t)
        setFormError(msg)
        showToast(msg, 'error')
        return
      }
      showToast(t('invoices.toast.savedAsDraft'), 'success')
      resetForm()
      goToDrafts()
    } catch (err: any) {
      setFormError(err.message || tc('status.failed'))
    } finally {
      setSubmitting(false)
    }
  }

  /** PATCH the open draft. Returns false (with the error shown) when it didn't save. */
  async function saveOpenDraft(): Promise<boolean> {
    if (!editId) return false
    const res = await fetch(`/api/admin/invoices/drafts/${editId}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...lockHeaders('invoice', editId) },
      body: JSON.stringify(draftBody()),
    })
    if (res.status === 423) {
      lock.markLocked(draftBody())
      return false
    }
    if (!res.ok) {
      const msg = apiErrorMessage(res, await res.json().catch(() => ({})), t('invoices.toast.saveDraftFailed'), t)
      setFormError(msg)
      showToast(msg, 'error')
      return false
    }
    return true
  }

  // Explicit "Save as Draft" while editing a draft
  async function handleSaveDraftEdit() {
    const problem = draftCheck()
    if (problem) {
      setFormError(problem)
      showToast(problem, 'error')
      return
    }
    setFormError('')
    setSubmitting(true)
    try {
      if (!(await saveOpenDraft())) return
      showToast(t('invoices.toast.draftSaved'), 'success')
      resetForm()
      goToDrafts()
    } catch (err: any) {
      setFormError(err.message || t('invoices.toast.saveDraftFailed'))
    } finally {
      setSubmitting(false)
    }
  }

  // Amendment drafts are published onto the original invoice
  async function handlePublishAmendmentEdit() {
    if (!editId) return
    const lineError = validateLineItems(items, t)
    if (lineError) {
      setFormError(lineError)
      showToast(lineError, 'error')
      return
    }
    setFormError('')
    setSubmitting(true)
    try {
      if (!(await saveOpenDraft())) return
      const res = await fetch(`/api/admin/invoices/drafts/${editId}/publish`, {
        method: 'POST',
        credentials: 'include',
        headers: lockHeaders('invoice', editId),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const msg = apiErrorMessage(res, data, t('invoices.toast.publishFailed'), t)
        setFormError(msg)
        showToast(msg, 'error')
        return
      }
      showToast(t('invoices.toast.published'), 'success')
      resetForm()
      // The draft is gone, and its page with it: on to the corrected invoice, not back.
      setViewState('list')
      editIdRef.current = null
      router.replace(ap(data.orderId ? `/admin/invoices/${data.orderId}/view` : '/admin/invoices'))
    } catch (err: any) {
      setFormError(err.message || t('invoices.toast.publishFailed'))
    } finally {
      setSubmitting(false)
    }
  }

  // Autosave existing draft — debounced
  async function autoSaveDraft() {
    if (!editId || !editIsDraft || lock.readOnly || autoSaveInFlight.current) return
    // Half-filled lines save too; only impossible values wait for the operator.
    if (draftCheck()) return
    autoSaveInFlight.current = true
    setAutoSaveStatus('saving')
    try {
      const res = await fetch(`/api/admin/invoices/drafts/${editId}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...lockHeaders('invoice', editId) },
        body: JSON.stringify(draftBody()),
      })
      if (res.status === 423) {
        setAutoSaveStatus('idle')
        lock.markLocked(draftBody())
        return
      }
      setAutoSaveStatus(res.ok ? 'saved' : 'error')
      if (!res.ok) setFormError(apiErrorMessage(res, await res.json().catch(() => ({})), t('invoices.toast.autosaveFailed'), t))
      setTimeout(() => setAutoSaveStatus('idle'), 2000)
    } catch {
      setAutoSaveStatus('error')
      setTimeout(() => setAutoSaveStatus('idle'), 2000)
    } finally {
      autoSaveInFlight.current = false
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    if (!customerName.trim()) {
      setFormError(t('invoices.validation.customerName'))
      return
    }
    if (!addressLine1.trim()) {
      setFormError(t('invoices.validation.addressLine1'))
      return
    }
    if (!city.trim()) {
      setFormError(t('invoices.validation.city'))
      return
    }
    if (!customerPhone.trim()) {
      setFormError(t('invoices.validation.phone'))
      return
    }
    const lineError = validateLineItems(items, t)
    if (lineError) {
      setFormError(lineError)
      showToast(lineError, 'error')
      return
    }
    setFormError('')
    setSubmitting(true)
    try {
      const body = {
        customerName,
        customerPhone,
        customerEmail,
        addressLine1,
        addressLine2,
        city,
        state,
        postalCode,
        country,
        buyerGstin: invoiceGstin,
        billTo,
        customerId,
        paymentMode,
        notes,
        items: items.filter(it => !isBlankLine(it)).map(lineItemPayload),
        batch_assignments: Object.entries(batchAssignments).flatMap(([order_item_id, batches]) =>
          batches.map(b => ({ order_item_id, batch_id: b.batch_id, qty: b.qty }))
        ),
        serial_assignments: serialAssignments,
      }
      if (paymentMode === 'upi_qr') {
        setQrIntent(await createQrIntent('invoice', body))
        return
      }
      const res = await fetch('/api/admin/orders/create', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const msg = apiErrorMessage(res, data, t('invoices.toast.saveInvoiceFailed'), t)
        setFormError(msg)
        showToast(msg, 'error')
        return
      }
      if (data.savedAsDraft) {
        showToast(insufficientMessage(t('invoices.toast.savedAsDraftNoStock'), data.insufficientItems), 'error')
      } else {
        showToast(t('invoices.toast.created', { number: data.invoiceNumber || '' }), 'success')
        if (data.invoiceUrl) window.open(data.invoiceUrl, '_blank')
      }
      resetForm()
      navigateView('list')
      fetchInvoices()
      fetchDrafts()
    } catch (err: any) {
      setFormError(err.message || tc('status.failed'))
    } finally {
      setSubmitting(false)
    }
  }

  async function newQr() {
    setQrIntent(null)
    const ev = { preventDefault() {} } as React.FormEvent
    await (editId ? handleFinalizeEdit(ev) : handleCreate(ev))
  }

  function qrDone(r: QrResult) {
    setQrIntent(null)
    showToast(t('invoices.toast.createdNoNumber'), 'success')
    resetForm()
    navigateView('list')
    fetchInvoices()
    fetchDrafts()
    if (r.resultUrl) window.open(r.resultUrl, '_blank')
  }

  async function handleEdit(e: React.FormEvent) {
    e.preventDefault()
    if (!editId) return
    if (!customerName.trim()) {
      setFormError(t('invoices.validation.customerName'))
      return
    }
    if (!addressLine1.trim()) {
      setFormError(t('invoices.validation.addressLine1'))
      return
    }
    if (!city.trim()) {
      setFormError(t('invoices.validation.city'))
      return
    }
    if (!customerPhone.trim()) {
      setFormError(t('invoices.validation.phone'))
      return
    }
    const lineError = validateLineItems(items, t)
    if (lineError) {
      setFormError(lineError)
      showToast(lineError, 'error')
      return
    }
    setFormError('')
    setSubmitting(true)
    try {
      const res = await fetch(`/api/admin/invoices/${editId}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...lockHeaders('invoice', editId) },
        body: JSON.stringify({
          customerName,
          customerPhone,
          customerEmail,
          addressLine1,
          addressLine2,
          city,
          state,
          postalCode,
          country,
          buyerGstin: invoiceGstin,
          billTo,
          customerId,
          paymentMode,
          invoiceDate,
          notes,
          items: items.filter(it => !isBlankLine(it)).map(lineItemPayload),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const msg = apiErrorMessage(res, data, t('invoices.toast.saveInvoiceFailed'), t)
        setFormError(msg)
        showToast(msg, 'error')
        if (res.status === 423) lock.markLocked()
        return
      }
      if (data.movedToDraft) {
        showToast(insufficientMessage(t('invoices.toast.movedToDraft'), data.insufficientItems), 'error')
      } else if (data.emailed === false) {
        showToast(t('invoices.toast.updatedNotEmailed', { reason: String(data.emailError || '') }), 'warning')
      } else {
        showToast(t('invoices.toast.updated'), 'success')
      }
      resetForm()
      navigateView('list')
      fetchInvoices()
      fetchDrafts()
    } catch (err: any) {
      setFormError(err.message || tc('status.failed'))
    } finally {
      setSubmitting(false)
    }
  }

  // Keep one SerialItem per serialized line so the inline panel knows how many
  // serials that line needs. Re-runs when a line's product or quantity changes.
  // Signature of what actually determines each line's serial requirement.
  const serialLineKey = items
    .filter(it => it.product_id && it.serialized)
    .map(
      it =>
        `${it.id}:${it.product_id}:${it.variant_id ?? ''}:${it.sub_variant_id ?? ''}:${it.quantity}:${it.sell_unit_factor ?? 1}`
    )
    .join('|')

  useEffect(() => {
    const serialLines = items.filter(it => it.product_id && it.serialized)
    if (serialLines.length === 0) {
      setInlineSerialItems({})
      return
    }
    let cancelled = false
    ;(async () => {
      const next: Record<string, SerialItem> = {}
      for (const item of serialLines) {
        const params = new URLSearchParams({
          product_id: item.product_id!,
          line_item_id: item.id,
          qty: String(
            (Number(item.quantity) || 1) *
              (item.sell_unit_factor && item.sell_unit_factor > 1 ? item.sell_unit_factor : 1)
          ),
        })
        if (item.variant_id) params.set('variant_id', item.variant_id)
        if (item.sub_variant_id) params.set('sub_variant_id', item.sub_variant_id)
        try {
          const res = await fetch(`/api/admin/inventory/batches/available?${params}`, { credentials: 'include' })
          const data = await res.json()
          const si = data.serialized_items?.[0]
          if (si) next[item.id] = si
        } catch {
          /* leave the line without an inline panel */
        }
      }
      if (!cancelled) setInlineSerialItems(next)
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serialLineKey])

  async function handleStockBadgeClick(item: LILineItem) {
    if (!item.product_id) return
    const params = new URLSearchParams({
      product_id: item.product_id,
      line_item_id: item.id,
      qty: String(
        (Number(item.quantity) || 1) * (item.sell_unit_factor && item.sell_unit_factor > 1 ? item.sell_unit_factor : 1)
      ),
    })
    if (item.variant_id) params.set('variant_id', item.variant_id)
    if (item.sub_variant_id) params.set('sub_variant_id', item.sub_variant_id)
    const res = await fetch(`/api/admin/inventory/batches/available?${params}`, { credentials: 'include' })
    const data = await res.json()
    if (data.serialized_items?.length > 0) {
      const pre = serialAssignments.filter(sa => sa.order_item_id === item.id).map(sa => sa.serial_number)
      setSerialPickerItems(
        data.serialized_items.map((si: SerialItem) => (si.order_item_id === item.id ? { ...si, preassigned: pre } : si))
      )
    } else if (data.items?.length > 0) {
      setBatchPickerItem(data.items[0])
    }
  }

  // A serialized unit added via a serial scan → auto-record it as this line's
  // assignment (deduped GLOBALLY by serial_number — a unit can't be on two lines).
  function handleSerialScanned(lineId: string, serial: { serial_number: string }) {
    setSerialAssignments(prev =>
      prev.some(sa => sa.serial_number === serial.serial_number)
        ? prev
        : [...prev, { order_item_id: lineId, serial_number: serial.serial_number }]
    )
  }

  // Quantity dropped below the assigned-serial count → trim the tail assignments.
  function handleQuantityReduced(lineId: string, keep: number) {
    setSerialAssignments(prev => {
      const forLine = prev.filter(sa => sa.order_item_id === lineId)
      if (forLine.length <= keep) return prev
      const trimmed = new Set(forLine.slice(keep).map(sa => sa.serial_number))
      return prev.filter(sa => !(sa.order_item_id === lineId && trimmed.has(sa.serial_number)))
    })
  }

  async function handleFinalizeEdit(e: React.FormEvent) {
    e.preventDefault()
    if (!editId) return
    if (!customerName.trim()) {
      setFormError(t('invoices.validation.customerName'))
      return
    }
    if (!addressLine1.trim()) {
      setFormError(t('invoices.validation.addressLine1'))
      return
    }
    if (!city.trim()) {
      setFormError(t('invoices.validation.city'))
      return
    }
    if (!customerPhone.trim()) {
      setFormError(t('invoices.validation.phone'))
      return
    }
    const lineError = validateLineItems(items, t)
    if (lineError) {
      setFormError(lineError)
      showToast(lineError, 'error')
      return
    }
    setFormError('')
    setSubmitting(true)
    try {
      const saveRes = await fetch(`/api/admin/invoices/${editId}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...lockHeaders('invoice', editId) },
        body: JSON.stringify({
          customerName,
          customerPhone,
          customerEmail,
          addressLine1,
          addressLine2,
          city,
          state,
          postalCode,
          country,
          buyerGstin: invoiceGstin,
          billTo,
          customerId,
          paymentMode,
          invoiceDate,
          notes,
          items: items.filter(it => !isBlankLine(it)).map(lineItemPayload),
        }),
      })
      const saveData = await saveRes.json().catch(() => ({}))
      if (!saveRes.ok) {
        const msg = apiErrorMessage(saveRes, saveData, t('invoices.toast.saveFailed'), t)
        setFormError(msg)
        showToast(msg, 'error')
        if (saveRes.status === 423) lock.markLocked()
        return
      }
      if (saveData.movedToDraft) {
        const msg = insufficientMessage(t('invoices.toast.cannotFinalize'), saveData.insufficientItems)
        setFormError(msg)
        showToast(msg, 'error')
        fetchDrafts()
        return
      }

      const finalBody = {
          batch_assignments:
            Object.keys(batchAssignments).length > 0
              ? items
                  .filter(li => batchAssignments[li.id]?.length > 0)
                  .flatMap(li => {
                    const saved = (saveData.savedItemIds || []).find(
                      (s: any) => s.product_id === li.product_id && (s.variant_id || null) === (li.variant_id || null)
                    )
                    if (!saved) return []
                    return (batchAssignments[li.id] || []).map(b => ({
                      order_item_id: saved.order_item_id,
                      batch_id: b.batch_id,
                      qty: b.qty,
                    }))
                  })
              : [],
          serial_assignments:
            serialAssignments.length > 0
              ? serialAssignments.map(sa => {
                  const li = items.find(it => it.id === sa.order_item_id)
                  if (!li) return sa
                  const saved = (saveData.savedItemIds || []).find(
                    (s: any) => s.product_id === li.product_id && (s.variant_id || null) === (li.variant_id || null)
                  )
                  return saved ? { ...sa, order_item_id: saved.order_item_id } : sa
                })
              : [],
      }
      if (paymentMode === 'upi_qr') {
        setQrIntent(await createQrIntent('invoice_draft_finalise', { draftId: editId, ...finalBody }))
        return
      }
      const finalRes = await fetch(`/api/admin/invoices/drafts/${editId}/finalize`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...lockHeaders('invoice', editId) },
        body: JSON.stringify(finalBody),
      })
      const finalData = await finalRes.json().catch(() => ({}))
      if (!finalRes.ok) {
        const msg = apiErrorMessage(finalRes, finalData, t('invoices.toast.finalizeFailed'), t)
        setFormError(msg)
        showToast(msg, 'error')
        if (finalRes.status === 423) lock.markLocked()
        return
      }
      if (finalData.emailed === false)
        showToast(t('invoices.toast.finalizedNotEmailed', { number: finalData.invoiceNumber || '', reason: String(finalData.emailError || '') }), 'warning')
      else showToast(t('invoices.toast.finalized', { number: finalData.invoiceNumber || '' }), 'success')
      resetForm()
      navigateView('list')
      fetchInvoices()
      fetchDrafts()
      if (finalData.invoiceUrl) window.open(finalData.invoiceUrl, '_blank')
    } catch (err: any) {
      setFormError(err.message || tc('status.failed'))
    } finally {
      setSubmitting(false)
    }
  }

  const selectedPayment = paymentModes.find(m => m.value === paymentMode)

  function renderForm(isEdit: boolean) {
    return (
      <>
        <QrPaymentDialog intent={qrIntent} onClose={() => setQrIntent(null)} onDone={qrDone} onNewQr={newQr} />
        {batchPickerItem && (
          <BatchPickerModal
            items={[batchPickerItem]}
            onConfirm={async assignments => {
              const map: Record<string, { batch_id: string; qty: number }[]> = { ...batchAssignments }
              const labelMap: Record<string, string> = { ...assignedBatchLabels }
              // Group assignments by order_item_id
              const byItem: Record<string, typeof assignments> = {}
              for (const a of assignments) {
                if (!byItem[a.order_item_id]) byItem[a.order_item_id] = []
                byItem[a.order_item_id].push(a)
              }
              for (const [order_item_id, itemAssignments] of Object.entries(byItem)) {
                map[order_item_id] = itemAssignments.map(a => ({ batch_id: a.batch_id, qty: a.qty }))
                const lots = itemAssignments.map(a => {
                  const batch = batchPickerItem?.batches.find(b => b.id === a.batch_id)
                  return batch?.lot_number || a.batch_id.slice(0, 8)
                })
                labelMap[order_item_id] = lots.join(', ')
              }
              setBatchAssignments(map)
              setAssignedBatchLabels(labelMap)
              setBatchPickerItem(null)

              // Check if this item is serialized — if so, prompt for serial numbers
              const lineItem = items.find(it => it.id === Object.keys(byItem)[0])
              if (lineItem?.serialized) {
                const totalQty = assignments.reduce((s, a) => s + a.qty, 0)
                const step = batchPickerItem?.qty_step && batchPickerItem.qty_step > 0 ? batchPickerItem.qty_step : 1
                setSerialPickerItems([
                  {
                    order_item_id: lineItem.id,
                    product_name: lineItem.product_name,
                    variant_name: lineItem.variant_name || null,
                    required_qty: totalQty,
                    required_serials: Math.round(totalQty / step),
                    qty_step: step,
                    already_assigned: false,
                    preassigned: serialAssignments
                      .filter(sa => sa.order_item_id === lineItem.id)
                      .map(sa => sa.serial_number),
                    product_id: lineItem.product_id || undefined,
                    variant_id: lineItem.variant_id || null,
                    sub_variant_id: lineItem.sub_variant_id || null,
                  },
                ])
              }
            }}
            onCancel={() => setBatchPickerItem(null)}
          />
        )}
        {serialPickerItems && (
          <SerialEntryModal
            items={serialPickerItems}
            onConfirm={assignments => {
              setSerialAssignments(prev => {
                const itemIds = new Set(assignments.map(a => a.order_item_id))
                // Drop confirmed serials from OTHER lines too — one unit, one line.
                const confirmedSerials = new Set(assignments.map(a => a.serial_number))
                const kept = prev.filter(a => !itemIds.has(a.order_item_id) && !confirmedSerials.has(a.serial_number))
                return [...kept, ...assignments]
              })
              setSerialPickerItems(null)
            }}
            onCancel={() => setSerialPickerItems(null)}
          />
        )}
        <div className="space-y-5 max-md:space-y-4">
          <PageHeader
            back={{ href: ap('/admin/invoices'), label: t('invoices.noun') }}
            title={isEdit ? t('invoices.form.editTitle') : t('invoices.form.newTitle')}
            description={
              !isEdit
                ? t('invoices.form.newDescription')
                : editIsAmendment && amendsNumber
                  ? t.rich('invoices.detail.amends', { number: amendsNumber, b: chunks => <strong>{chunks}</strong> })
                  : t('invoices.form.editDescription')
            }
          />
          {isEdit && editIsDraft && <DraftLockBanner lock={lock} scope="invoices:write" />}

          {formError && (
            <div className="[overflow-wrap:anywhere] rounded-xl border border-red-500/40 bg-red-500/5 px-4 py-3 text-sm text-red-600 dark:text-red-400">
              {formError}
            </div>
          )}

          <form onSubmit={isEdit ? (editIsDraft ? e => e.preventDefault() : handleEdit) : handleCreate} className="space-y-4">
            <LockedFieldset readOnly={lock.readOnly} className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Col 1 — Invoice Details */}
              <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5 flex flex-col gap-3">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('invoices.form.detailsHeading')}</h2>
                <div>
                  <label className={labelCls}>{t('invoices.form.invoiceDate')}</label>
                  <DatePicker value={invoiceDate} onChange={setInvoiceDate} disabled={editIsAmendment} />
                </div>
                <div>
                  <label className={labelCls}>{t('invoices.form.paymentMode')}</label>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2">
                    {paymentModes.map(m => (
                      <label
                        key={m.value}
                        className={`flex h-control min-w-0 whitespace-nowrap items-center gap-2 px-3 rounded-lg border cursor-pointer transition-colors ${paymentMode === m.value ? 'border-accent-500 bg-accent-500/10 text-foreground' : 'border-border-default bg-surface text-foreground-secondary hover:border-border-secondary'}`}
                      >
                        <input
                          type="radio"
                          name="paymentMode"
                          value={m.value}
                          checked={paymentMode === m.value}
                          onChange={() => setPaymentMode(m.value)}
                          className="accent-accent-500 shrink-0"
                        />
                        <span className="min-w-0 truncate text-sm font-medium" title={modeText(m)}>{modeText(m)}</span>
                      </label>
                    ))}
                  </div>
                  {!selectedPayment?.paid && (
                    <p className="text-xs text-amber-700 dark:text-amber-400 mt-2">
                      {t.rich('invoices.form.unpaidNote', { b: chunks => <strong>{chunks}</strong> })}
                    </p>
                  )}
                  {paymentMode === 'credit' && creditWarning && (
                    <div className="mt-2 px-3 py-2 rounded-lg bg-amber-500/5 border border-amber-500/40 text-xs text-amber-700 dark:text-amber-400 flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        {creditWarning.creditLimit > 0
                          ? t('invoices.form.creditLimitWarning', {
                              outstanding: owed(creditWarning.outstanding),
                              limit: owed(creditWarning.creditLimit),
                            })
                          : t('invoices.form.alreadyOutstanding', { amount: owed(creditWarning.outstanding) })}
                      </span>
                    </div>
                  )}
                </div>
                <div>
                  <label className={labelCls}>{t('invoices.form.notes')}</label>
                  <textarea
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                    rows={3}
                    className={inputCls + ' resize-none'}
                    placeholder={t('invoices.form.notesPlaceholder')}
                  />
                </div>
              </div>

              {/* Col 2 — Consignee (Ship to) */}
              <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5 flex flex-col gap-3">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">
                  {t.rich('invoices.form.consigneeHeading', { muted: chunks => <span className="text-foreground-muted font-normal">{chunks}</span> })}
                </h2>
                <div ref={custBox} className="relative">
                  <input
                    type="text"
                    value={custSearch}
                    onChange={e => searchCustomers(e.target.value)}
                    placeholder={t('invoices.form.searchCustomer')}
                    className={inputCls}
                  />
                  <Popover open={showCustDrop && custResults.length > 0} anchor={custBox} placement="bottom-start" sameWidth className="bg-surface-elevated border border-border-default rounded-lg shadow-lg max-h-48 overflow-y-auto">
                      {custResults.map(c => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => selectCustomer(c)}
                          className="w-full text-start px-3 py-2 max-md:min-h-control hover:bg-surface-secondary transition-colors"
                        >
                          <p className="text-sm font-medium text-foreground">{c.company_name || c.full_name}</p>
                          <p className="text-xs text-foreground-secondary">
                            {[c.city, c.state].filter(Boolean).join(', ')}
                          </p>
                        </button>
                      ))}
                  </Popover>
                </div>
                <div>
                  <label className={labelCls}>
                    {t('invoices.form.name')} <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={e => setCustomerName(e.target.value)}
                    required
                    className={inputCls}
                    placeholder={t('invoices.form.namePlaceholder')}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <div className="min-w-[11rem] flex-1">
                    <label className={labelCls}>{t('invoices.cols.phone')} <span className="text-red-500">*</span></label>
                    {india ? (
                    <div className="flex">
                      <span className="inline-flex h-control whitespace-nowrap items-center px-3 rounded-s-lg border border-e-0 border-border-secondary bg-surface-secondary text-foreground-secondary text-sm select-none shrink-0">
                        +91
                      </span>
                      <input
                        type="tel"
                        inputMode="numeric"
                        value={customerPhone}
                        onChange={e => setCustomerPhone(indianMobileDigits(e.target.value))}
                        onBlur={checkCredit}
                        className={inputCls + ' rounded-s-none min-w-0'}
                        // i18n-ignore
                        placeholder="XXXXXXXXXX"
                      />
                    </div>
                    ) : (
                      <div onBlur={checkCredit}>
                        <CountryPhoneInput value={customerPhone} onChange={setCustomerPhone} country={country ?? 'IN'} />
                      </div>
                    )}
                  </div>
                  <div className="min-w-[11rem] flex-1">
                    <label className={labelCls}>{t('invoices.detail.email')}</label>
                    <input type="email" value={customerEmail} onChange={e => setCustomerEmail(e.target.value)} className={inputCls} />
                  </div>
                </div>
                <div>
                  <label className={labelCls}>{t('invoices.form.addressLine1')} <span className="text-red-500">*</span></label>
                  <input
                    type="text"
                    value={addressLine1}
                    onChange={e => setAddressLine1(e.target.value)}
                    className={inputCls}
                    placeholder={t('invoices.form.addressLine1Placeholder')}
                  />
                </div>
                <div>
                  <label className={labelCls}>{t('invoices.form.addressLine2')}</label>
                  <input
                    type="text"
                    value={addressLine2}
                    onChange={e => setAddressLine2(e.target.value)}
                    className={inputCls}
                    placeholder={t('invoices.form.addressLine2Placeholder')}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={labelCls}>
                      {t('invoices.form.city')} <span className="text-red-500">*</span>
                    </label>
                    <input type="text" value={city} onChange={e => setCity(e.target.value)} className={inputCls} />
                  </div>
                  <div>
                    <label className={labelCls}>{stateLabel(country)}</label>
                    <input
                      type="text"
                      value={state}
                      onChange={e => setState(e.target.value)}
                      className={inputCls}
                      placeholder={india ? t('invoices.form.statePlaceholder') : undefined}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={labelCls}>{postcodeText(country)}</label>
                    <input
                      type="text"
                      value={postalCode}
                      onChange={e => setPostalCode(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  {country && countryField('invoice-country', country, setCountry)}
                  <div className={country && 'col-span-2'}>
                    {/* i18n-ignore */}
                    <label className={labelCls}>{india ? 'GSTIN' : t('invoices.form.taxId')}</label>
                    <input
                      type="text"
                      value={buyerGstin}
                      onChange={e => setBuyerGstin(e.target.value.toUpperCase())}
                      maxLength={india ? 15 : 20}
                      className={inputCls + ' font-mono'}
                      // i18n-ignore
                      placeholder={india ? '29XXXXX...' : undefined}
                    />
                  </div>
                </div>
              </div>

              {/* Col 3 — Buyer (Bill to) */}
              <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">
                    {t.rich('invoices.form.buyerHeading', { muted: chunks => <span className="text-foreground-muted font-normal">{chunks}</span> })}
                  </h2>
                  <div className="-my-px flex items-center gap-2">
                    <span className="text-xs text-foreground-secondary">{t('invoices.form.sameAsConsignee')}</span>
                    <Toggle checked={buyerSame} onChange={setBuyerSame} />
                  </div>
                </div>
                {!buyerSame && (
                  <>
                    <div ref={buyerBox} className="relative">
                      <input
                        type="text"
                        value={buyerSearch}
                        onChange={e => searchBuyers(e.target.value)}
                        placeholder={t('invoices.form.searchBuyer')}
                        className={inputCls}
                      />
                      <Popover open={showBuyerDrop && buyerResults.length > 0} anchor={buyerBox} placement="bottom-start" sameWidth className="bg-surface-elevated border border-border-default rounded-lg shadow-lg max-h-48 overflow-y-auto">
                          {buyerResults.map(c => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => selectBuyer(c)}
                              className="w-full text-start px-3 py-2 max-md:min-h-control hover:bg-surface-secondary transition-colors"
                            >
                              <p className="text-sm font-medium text-foreground">{c.company_name || c.full_name}</p>
                              <p className="text-xs text-foreground-secondary">
                                {[c.city, c.state].filter(Boolean).join(', ')}
                              </p>
                            </button>
                          ))}
                      </Popover>
                    </div>
                    <div>
                      <label className={labelCls}>{t('invoices.form.name')}</label>
                      <input
                        type="text"
                        value={buyerName}
                        onChange={e => setBuyerName(e.target.value)}
                        className={inputCls}
                        placeholder={t('invoices.form.buyerNamePlaceholder')}
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <div className="min-w-[11rem] flex-1">
                        <label className={labelCls}>{t('invoices.cols.phone')}</label>
                        {india ? (
                        <div className="flex">
                          <span className="inline-flex h-control whitespace-nowrap items-center px-3 rounded-s-lg border border-e-0 border-border-secondary bg-surface-secondary text-foreground-secondary text-sm select-none shrink-0">
                            +91
                          </span>
                          <input
                            type="tel"
                            inputMode="numeric"
                            value={buyerPhone}
                            onChange={e => setBuyerPhone(indianMobileDigits(e.target.value))}
                            className={inputCls + ' rounded-s-none min-w-0'}
                            // i18n-ignore
                            placeholder="XXXXXXXXXX"
                          />
                        </div>
                        ) : (
                          <CountryPhoneInput value={buyerPhone} onChange={setBuyerPhone} country={buyerCountry ?? 'IN'} />
                        )}
                      </div>
                      <div className="min-w-[11rem] flex-1">
                        <label className={labelCls}>{t('invoices.detail.email')}</label>
                        <input type="email" value={buyerEmail} onChange={e => setBuyerEmail(e.target.value)} className={inputCls} />
                      </div>
                    </div>
                    <div>
                      <label className={labelCls}>{t('invoices.form.addressLine1')}</label>
                      <input
                        type="text"
                        value={buyerAddr1}
                        onChange={e => setBuyerAddr1(e.target.value)}
                        className={inputCls}
                        placeholder={t('invoices.form.addressLine1Placeholder')}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>{t('invoices.form.addressLine2')}</label>
                      <input
                        type="text"
                        value={buyerAddr2}
                        onChange={e => setBuyerAddr2(e.target.value)}
                        className={inputCls}
                        placeholder={t('invoices.form.addressLine2Placeholder')}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className={labelCls}>{t('invoices.form.city')}</label>
                        <input
                          type="text"
                          value={buyerCity}
                          onChange={e => setBuyerCity(e.target.value)}
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>{stateLabel(buyerCountry)}</label>
                        <input
                          type="text"
                          value={buyerStateVal}
                          onChange={e => setBuyerStateVal(e.target.value)}
                          className={inputCls}
                          placeholder={india ? t('invoices.form.statePlaceholder') : undefined}
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className={labelCls}>{postcodeText(buyerCountry)}</label>
                        <input
                          type="text"
                          value={buyerPostalCode}
                          onChange={e => setBuyerPostalCode(e.target.value)}
                          className={inputCls}
                        />
                      </div>
                      {buyerCountry && countryField('invoice-buyer-country', buyerCountry, setBuyerCountry)}
                      <div className={buyerCountry && 'col-span-2'}>
                        {/* i18n-ignore */}
                        <label className={labelCls}>{india ? 'GSTIN' : t('invoices.form.taxId')}</label>
                        <input
                          type="text"
                          value={buyerGstinBill}
                          onChange={e => setBuyerGstinBill(e.target.value.toUpperCase())}
                          maxLength={india ? 15 : 20}
                          className={inputCls + ' font-mono'}
                          // i18n-ignore
                          placeholder={india ? '29XXXXX...' : undefined}
                        />
                      </div>
                    </div>
                  </>
                )}
                {buyerSame && (
                  <p className="text-xs text-foreground-muted">{t('invoices.form.billingSame')}</p>
                )}
              </div>
            </LockedFieldset>

            <LockedFieldset readOnly={lock.readOnly} className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
              <LineItemsSection
                writeScope="invoices:write"
                taxState={state}
                storeStateCode={storeStateCode}
                billTo={billTo && { gstin: invoiceGstin }}
                items={items}
                extras={isEdit ? extras : undefined}
                onChange={setItems}
                onStockBadgeClick={handleStockBadgeClick}
                assignedBatchLabels={assignedBatchLabels}
                onSerialScanned={handleSerialScanned}
                onQuantityReduced={handleQuantityReduced}
                lineAssignmentSummary={item => {
                  const si = inlineSerialItems[item.id]
                  if (!si) return null
                  const needed = si.required_serials ?? si.required_qty
                  const have = serialAssignments.filter(sa => sa.order_item_id === item.id).length
                  return { label: t('invoices.form.serialsSelected', { have, needed }), complete: have === needed }
                }}
                renderLineAssignment={item => {
                  const si = inlineSerialItems[item.id]
                  if (!si) return null
                  const mine = serialAssignments.filter(sa => sa.order_item_id === item.id).map(sa => sa.serial_number)
                  const selected = new Set(mine)
                  return (
                    <SerialPicker
                      // Scanned serials reach the picker as `preassigned`: they may be
                      // reserved and so absent from the in-stock list, and scan mode
                      // seeds its fields from this.
                      item={{ ...si, preassigned: mine }}
                      selected={selected}
                      autoFill={false}
                      onChange={next =>
                        setSerialAssignments(prev => [
                          ...prev.filter(sa => sa.order_item_id !== item.id),
                          ...Array.from(next).map(sn => ({ order_item_id: item.id, serial_number: sn })),
                        ])
                      }
                    />
                  )
                }}
              />
            </LockedFieldset>

            <FormFooter
              lock={isEdit && editIsDraft ? lock : null}
              discard={isEdit && editIsDraft && lock.canDiscard ? discardDraftInvoice : undefined}
              onCancel={() => {
                resetForm()
                navigateView('list')
              }}
              secondary={
                isEdit && editIsDraft && autoSaveStatus !== 'idle' ? (
                  <span className={`w-full order-first md:order-none md:w-auto ${autoSaveStatus === 'saving' ? 'text-foreground-muted' : autoSaveStatus === 'saved' ? 'text-green-700 dark:text-green-400' : 'text-red-500'}`}>
                    {autoSaveStatus === 'saving' ? t('invoices.form.autoSaving') : autoSaveStatus === 'saved' ? t('invoices.form.autoSaved') : t('invoices.form.autoSaveFailed')}
                  </span>
                ) : undefined
              }
            >
              {canWrite && (
                <div className="flex flex-wrap items-center gap-2">
                  {(!isEdit || editIsDraft) && (
                    <FormButton
                      type="button"
                      variant="secondary"
                      icon={FilePen}
                      disabled={submitting}
                      onClick={isEdit ? handleSaveDraftEdit : handleSaveDraft}
                    >
                      {submitting ? t('invoices.form.saving') : t('invoices.form.saveAsDraft')}
                    </FormButton>
                  )}
                  {isEdit && editIsDraft ? (
                    <FormButton
                      type="button"
                      icon={editIsAmendment ? Rocket : FileCheck}
                      disabled={submitting}
                      onClick={editIsAmendment ? handlePublishAmendmentEdit : handleFinalizeEdit}
                    >
                      {editIsAmendment ? (submitting ? t('invoices.form.publishing') : t('invoices.form.publishAmendment')) : submitting ? t('invoices.form.finalizing') : t('invoices.form.saveFinalize')}
                    </FormButton>
                  ) : (
                    <FormButton icon={isEdit ? Save : paymentMode === 'upi_qr' ? QrCode : FilePlus} disabled={submitting}>
                      {submitting ? (isEdit ? t('invoices.form.saving') : t('invoices.form.creating')) : isEdit ? t('invoices.form.saveChanges') : paymentMode === 'upi_qr' ? t('invoices.form.showQr') : t('invoices.form.create')}
                    </FormButton>
                  )}
                </div>
              )}
            </FormFooter>
          </form>
        </div>
      </>
    )
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedInvoice(null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  // Edit / View of a draft row, as icons; shared by the table and the phone cards.
  const draftIconActions = (draft: any): RowAction[] => {
    const amendment = !!draft.order_number?.startsWith('AMD-')
    return [
      {
        key: 'edit',
        kind: 'edit',
        hidden: !(draft.source === 'offline' && !amendment && canWrite),
        onSelect: () => openEdit(draft.id),
      },
      { key: 'view', kind: 'view', hidden: !(draft.source !== 'offline' || amendment), href: ap(`/admin/invoices/${draft.id}/view`) },
    ]
  }

  if (view === 'create') return renderForm(false)
  if (view === 'edit')
    return editLoading ? (
      <div className="space-y-5 max-md:space-y-4">
        <PageHeader back={{ href: ap('/admin/invoices'), label: t('invoices.noun') }} title={t('invoices.form.editTitle')} description={t('invoices.form.editDescription')} />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <LoadingForm footer={false} sections={[{ title: t('invoices.form.detailsHeading'), fields: [t('invoices.form.invoiceDate'), t('invoices.form.paymentMode'), t('invoices.form.notes')], cols: 1 }]} />
          <LoadingForm footer={false} sections={[{ title: t('invoices.form.consigneeTitle'), fields: [t('invoices.form.name'), t('invoices.cols.phone'), t('invoices.detail.email'), t('invoices.form.addressLine1'), t('invoices.form.addressLine2')], cols: 1 }]} />
          <LoadingForm footer={false} sections={[{ title: t('invoices.form.buyerTitle'), fields: [], cols: 1 }]} />
        </div>
        <LoadingForm sections={[{ title: t('invoices.form.lineItems'), fields: [t('invoices.form.product'), t('invoices.form.quantity'), t('invoices.form.price')], cols: 3 }]} />
      </div>
    ) : (
      renderForm(true)
    )

  return (
    <>
      {draftFinalizeId && draftBatchItems.length > 0 && (
        <BatchPickerModal
          items={draftBatchItems}
          onConfirm={assignments => {
            const id = draftFinalizeId
            setDraftFinalizeId(null)
            setDraftBatchItems([])
            doFinalizeDraft(id, assignments, [])
          }}
          onCancel={() => {
            setDraftFinalizeId(null)
            setDraftBatchItems([])
          }}
        />
      )}
      {draftFinalizeId && draftSerialItems.length > 0 && draftBatchItems.length === 0 && (
        <SerialEntryModal
          items={draftSerialItems}
          onConfirm={assignments => {
            const id = draftFinalizeId
            setDraftFinalizeId(null)
            setDraftSerialItems([])
            doFinalizeDraft(id, [], assignments)
          }}
          onCancel={() => {
            setDraftFinalizeId(null)
            setDraftSerialItems([])
          }}
        />
      )}
      <div className="space-y-5 max-md:space-y-4">
        {canWrite && (
          <TabActionsPortal>
            <TabAction onClick={() => navigateView('create')} icon={<Plus className="w-4 h-4" />} label={t('invoices.form.newTitle')} tour="invoices.new" />
          </TabActionsPortal>
        )}

        {section === 'list' && (
          <div data-tour="invoices.filters">
            <ListFilters
              entity="invoices" cards="invoices.list.kpis"
              fields={INVOICE_FIELDS}
              aliases={INVOICE_ALIASES}
              search={INVOICE_SEARCH}
              noun={t('invoices.noun')}
              tab="list"
              exportable
            />
          </div>
        )}

        {section === 'drafts' && !draftsLoading && drafts.length === 0 && (
          <EmptyState title={t('invoices.drafts.emptyTitle')} body={t('invoices.drafts.emptyBody')} />
        )}
        {section === 'drafts' && (draftsLoading || drafts.length > 0) && (
          <section className="overflow-hidden rounded-xl border border-amber-500/40 bg-amber-500/5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 px-4 py-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span className="text-sm font-semibold text-foreground">{t('invoices.drafts.title')}</span>
                {drafts.length > 0 && <span className={badgeCls('amber')}>{drafts.length}</span>}
              </div>
              <p className="text-xs text-foreground-muted">{t('invoices.drafts.subtitle')}</p>
            </div>

            {draftsLoading ? (
              <LoadingTable bare rows={4} columns={[...draftCols.map(c => c.label), t('invoices.cols.actions')]} numeric={draftCols.filter(c => c.key === 'amount').map(c => c.label)} />
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-amber-500/30 text-xs text-foreground-muted">
                        {draftCols.map(c => (
                          <SortTh key={c.key} col={c} ns="drafts" align={c.key === 'amount' ? 'right' : 'left'} className="px-4 py-2.5 font-medium" />
                        ))}
                        <th className="px-4 py-2.5 text-end font-medium">{t('invoices.cols.actions')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedDrafts.shown.map(draft => (
                        <tr key={draft.id} className="border-b border-amber-500/20 last:border-0 hover:bg-amber-500/5">
                          <td className="px-4 py-3 font-mono text-xs font-medium">
                            <a href={ap(`/admin/orders/${draft.id}/view`)} className="text-foreground hover:text-accent-500 hover:underline">
                              {draft.order_number}
                            </a>
                            <span className={`ms-2 ${badgeCls(draft.order_number?.startsWith('AMD-') ? 'blue' : 'amber')}`}>{draft.order_number?.startsWith('AMD-') ? t('invoices.badges.amendmentDraft') : t('invoices.badges.draft')}</span>
                            {draft.lock && <span className="ms-2"><DraftLockBadge lock={draft.lock} mine={draft.lock.mine} /></span>}
                          </td>
                          <td className="px-4 py-3 text-foreground">{draft.customer_name}</td>
                          <td className="px-4 py-3 text-xs text-foreground-secondary">{draft.customer_phone ? (india ? `+91 ${draft.customer_phone}` : draft.customer_phone) : '—'}</td>
                          <td className="px-4 py-3 text-end font-semibold tabular-nums text-foreground">{cur(draft.total_amount)}</td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <DraftStockPill draft={draft} />
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-xs text-foreground-secondary">{fmtDate(draft.created_at)}</td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-3 whitespace-nowrap">
                              {draft.order_number?.startsWith('AMD-') ? (
                                canWrite && (
                                  <button onClick={() => publishAmendmentDraft(draft.id)} disabled={publishingId === draft.id} className="text-xs font-semibold text-accent-500 hover:underline disabled:opacity-50">
                                    {publishingId === draft.id ? t('invoices.form.publishing') : t('invoices.form.publishAmendment')}
                                  </button>
                                )
                              ) : canWrite ? (
                                <button onClick={() => finalizeDraft(draft.id)} disabled={finalizingId === draft.id} className="text-xs font-semibold text-amber-700 hover:underline disabled:opacity-50 dark:text-amber-400">
                                  {finalizingId === draft.id ? t('invoices.form.finalizing') : t('invoices.drafts.finalize')}
                                </button>
                              ) : null}
                              <RowActions size="sm" actions={draftIconActions(draft)} />
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <MobileSort cols={draftCols} ns="drafts" className="px-4 pt-3" />
                <div className="divide-y divide-amber-500/20 md:hidden">
                  {pagedDrafts.shown.map(draft => (
                    <div key={draft.id} className="space-y-2 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-1 flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <a href={ap(`/admin/orders/${draft.id}/view`)} className="font-mono text-xs font-medium text-foreground hover:text-accent-500 hover:underline max-md:relative max-md:hit-44">
                              {draft.order_number}
                            </a>
                            <span className={badgeCls(draft.order_number?.startsWith('AMD-') ? 'blue' : 'amber')}>{draft.order_number?.startsWith('AMD-') ? t('invoices.badges.amendmentDraft') : t('invoices.badges.draft')}</span>
                            <DraftLockBadge lock={draft.lock} mine={draft.lock?.mine} />
                          </div>
                          <span className="shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums text-foreground">{cur(draft.total_amount)}</span>
                        </div>
                        <RowActions size="sm" className="-mt-1 shrink-0" actions={draftIconActions(draft)} />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 break-words text-sm text-foreground">{draft.customer_name}</span>
                        <span className="shrink-0 text-xs text-foreground-secondary">{fmtDate(draft.created_at)}</span>
                      </div>
                      {draft.customer_phone && <p className="text-xs text-foreground-secondary">{india && '+91 '}{draft.customer_phone}</p>}
                      <div className="pt-1">
                        <DraftStockPill draft={draft} />
                      </div>
                      {canWrite && (
                        <div className="flex gap-4">
                          {draft.order_number?.startsWith('AMD-') ? (
                            <button onClick={() => publishAmendmentDraft(draft.id)} disabled={publishingId === draft.id} className="inline-flex h-11 items-center text-xs font-semibold text-accent-500 disabled:opacity-50">
                              {publishingId === draft.id ? t('invoices.form.publishing') : t('invoices.form.publishAmendment')}
                            </button>
                          ) : (
                            <button onClick={() => finalizeDraft(draft.id)} disabled={finalizingId === draft.id} className="inline-flex h-11 items-center text-xs font-semibold text-amber-700 disabled:opacity-50 dark:text-amber-400">
                              {finalizingId === draft.id ? t('invoices.form.finalizing') : t('invoices.drafts.finalize')}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <Pager control={pagedDrafts.pager} noun={t('invoices.draftsNoun')} className="px-4 pb-3" />
              </>
            )}
          </section>
        )}

        {section === 'list' && <ListBusy busy={loading} dim={!loading}>{loading ? (
          <LoadingTable columns={[...invoiceCols.map(c => c.label), '']} numeric={invoiceCols.filter(c => c.type === 'number').map(c => c.label)} />
        ) : invoices.length === 0 ? (
          <EmptyState title={t('invoices.list.emptyTitle')} body={t('invoices.list.emptyBody')} />
        ) : (
          <>
            <div data-tour="invoices.table" className="hidden overflow-hidden rounded-xl border border-border-default bg-surface-elevated md:block">
              <div className="relative overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border-default bg-surface-secondary/50 text-xs text-foreground-muted">
                      {invoiceCols.map(c => (
                        <SortTh key={c.key} col={c} align={c.type === 'number' ? 'right' : 'left'} className="px-3 py-2.5 font-medium" />
                      ))}
                      <th className="px-3 py-2.5 text-end font-medium">
                        <span className="sr-only">{t('invoices.cols.actions')}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedInvoices.map(inv => (
                      <tr key={inv.id} className="cursor-pointer border-b border-border-default/60 last:border-0 hover:bg-surface-secondary/60" onClick={() => setSelectedInvoice(inv)}>
                        <td className="px-3 py-2.5" onClick={e => e.stopPropagation()}>
                          <HoverCard
                            trigger={
                              <a
                                href={ap(inv.source === 'cash_sale' ? `/admin/cash-sale/${inv.id}/view` : `/admin/invoices/${inv.id}/view`)}
                                className="font-mono text-sm font-semibold text-accent-500 hover:text-accent-600 hover:underline"
                              >
                                {inv.invoice_number}
                              </a>
                            }
                            align="left"
                            side="bottom"
                            width="260px"
                          >
                            <div className="space-y-2 p-3">
                              <p className="font-mono text-sm font-semibold text-foreground"><Ltr>{inv.invoice_number}</Ltr></p>
                              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                                <span className="text-foreground-muted">{t('invoices.cols.customer')}</span>
                                <span className="truncate font-medium text-foreground" title={inv.customer_name || undefined}>{inv.customer_name || '—'}</span>
                                {inv.customer_phone && (
                                  <>
                                    <span className="text-foreground-muted">{t('invoices.cols.phone')}</span>
                                    <span className="text-foreground">{india && '+91 '}{inv.customer_phone}</span>
                                  </>
                                )}
                                <span className="text-foreground-muted">{t('invoices.cols.date')}</span>
                                <span className="text-foreground">{fmtDate(inv.invoice_date)}</span>
                                <span className="text-foreground-muted">{t('invoices.list.total')}</span>
                                <span className="font-semibold text-foreground">{cur(inv.total_amount)}</span>
                                <span className="text-foreground-muted">{t('invoices.cols.payment')}</span>
                                <span>
                                  <StatusBadge status={inv.payment_status} map={PAYMENT_STATUS} />
                                </span>
                                <span className="text-foreground-muted">{t('invoices.cols.source')}</span>
                                <span className="text-foreground">{sourceText(inv.source)}</span>
                              </div>
                            </div>
                          </HoverCard>
                          {inv.order_number && <div className="mt-0.5 font-mono text-xs text-foreground-muted"><Ltr>{inv.order_number}</Ltr></div>}
                          {inv.ajio_invoice && <div className="mt-0.5 text-xs text-foreground-muted">{t('invoices.badges.ajioInvoice')}</div>}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-foreground">{inv.customer_name}</div>
                          {inv.customer_phone && <div className="mt-0.5 text-xs text-foreground-muted">{india && '+91 '}{inv.customer_phone}</div>}
                          {inv.buyer_gstin && <div className="mt-0.5 font-mono text-xs text-foreground-muted"><Ltr>{inv.buyer_gstin}</Ltr></div>}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-foreground-secondary">{fmtDate(inv.invoice_date)}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-end tabular-nums">
                          <div className="font-semibold text-foreground">{cur(inv.total_amount)}</div>
                          {india && parseFloat(inv.taxable_amount) > 0 && <div className="mt-0.5 text-xs text-foreground-muted">{t('invoices.list.taxableAmount', { amount: cur(inv.taxable_amount) })}</div>}
                        </td>
                        <td className="px-3 py-2.5">
                          <StatusBadge status={inv.payment_status} map={PAYMENT_STATUS} />
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap items-center gap-1">
                            <StatusBadge status={inv.source} map={SOURCE_STATUS} label={sourceText(inv.source)} />
                            {inv.status === 'cancelled' && <span className={badgeCls('red')}>{tc('status.cancelled')}</span>}
                          </div>
                        </td>
                        {india && <td className="px-3 py-2.5">
                          {inv.irn ? (
                            <span className={`${badgeCls(inv.irn_status === 'generated' ? 'green' : 'amber')} inline-flex items-center gap-1`}>
                              {inv.irn_status === 'generated' ? (
                                <>
                                  {/* i18n-ignore */}
                                  <Check className="h-3 w-3" /> IRN
                                </>
                              ) : (
                                t('invoices.badges.stub')
                              )}
                            </span>
                          ) : (
                            <span className="text-xs text-foreground-muted">—</span>
                          )}
                        </td>}
                        <td className="px-3 py-2.5 text-end" onClick={e => e.stopPropagation()}>
                          <RowActions
                            size="sm"
                            actions={
                              inv.source === 'cash_sale'
                                ? [
                                    { key: 'download-receipt', kind: 'download', label: t('invoices.list.downloadReceiptPdf'), href: `/api/admin/cash-sale/${inv.id}/receipt`, target: '_blank' },
                                    { key: 'view-sale', kind: 'open', label: t('invoices.list.viewSale'), href: ap(`/admin/cash-sale/${inv.id}/view`) },
                                  ]
                                : [
                                    { key: 'download-invoice', kind: 'download', label: t('invoices.list.downloadInvoicePdf'), href: `/api/orders/${inv.id}/invoice`, target: '_blank', hidden: !!inv.ajio_invoice },
                                    { key: 'view-invoice', kind: 'open', label: t('invoices.list.viewInvoice'), href: ap(`/admin/invoices/${inv.id}/view`) },
                                    {
                                      key: 'send-email',
                                      kind: 'email',
                                      label: t('invoices.list.sendEmailTo', { email: inv.customer_email }),
                                      hidden: !inv.customer_email,
                                      busy: sendingEmailId === inv.id,
                                      onSelect: () => sendInvoiceEmail(inv),
                                    },
                                    {
                                      key: 'edit',
                                      kind: 'edit',
                                      label: t('invoices.list.editInvoice'),
                                      scope: 'invoices:write',
                                      hidden: inv.source !== 'offline' || inv.status === 'cancelled' || isRegistered(inv),
                                      onSelect: () => openEdit(inv.id),
                                    },
                                    {
                                      key: 'cancel',
                                      label: t('invoices.cancelConfirm.title'),
                                      icon: X,
                                      variant: 'danger',
                                      scope: 'invoices:write',
                                      hidden: inv.source !== 'offline' || inv.status === 'cancelled',
                                      busy: cancellingId === inv.id,
                                      onSelect: () => cancelInvoice(inv),
                                      confirm: {
                                        title: t('invoices.cancelConfirm.title'),
                                        message: t('invoices.cancelConfirm.message', { number: inv.invoice_number }),
                                        confirmLabel: t('invoices.cancelConfirm.title'),
                                        cancelLabel: t('invoices.discard.keep'),
                                        variant: 'danger',
                                      },
                                    },
                                  ]
                            }
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <MobileSort cols={invoiceCols} className="mb-2" />
            <InvoicesMobileList invoices={invoices} canWrite={canWrite} sendingEmailId={sendingEmailId} cancellingId={cancellingId} onSendEmail={sendInvoiceEmail} onCancel={cancelInvoice} />
          </>
        )}</ListBusy>}
        {section === 'list' && <InfiniteFooter shown={invoices.length} control={list} noun={t('invoices.nounLower')} />}
        <InvoiceDetailModal inv={selectedInvoice} onClose={() => setSelectedInvoice(null)} />
      </div>
    </>
  )
}

function InvoiceDetailModal({ inv, onClose }: { inv: Invoice | null; onClose: () => void }) {
  const t = useTranslations('admin.commerce')
  const f = useStoreFormatters()
  const india = useStoreIsIndia()
  const currency = useStoreConfig().region?.currency
  const money = (v: string) => moneyText(parseFloat(v), currency, fmt(parseFloat(v)))
  const isCash = inv?.source === 'cash_sale'
  return (
    <Dialog
      open={!!inv}
      onClose={onClose}
      size="lg"
      zIndex="z-[300]"
      title={<span className="font-mono"><Ltr>{inv?.invoice_number}</Ltr></span>}
      description={inv && f.date(inv.invoice_date, { day: 'numeric', month: 'short', year: 'numeric' })}
      footer={
        inv &&
        (inv.ajio_invoice ? (
          <span className="text-sm text-foreground-muted [overflow-wrap:anywhere]">{t('invoices.badges.ajioInvoiceNumber', { number: inv.invoice_number })}</span>
        ) : (
          <a href={isCash ? `/api/admin/cash-sale/${inv.id}/receipt` : `/api/orders/${inv.id}/invoice`} target="_blank" rel="noopener noreferrer" className="control-md bg-accent-500 font-medium text-white hover:bg-accent-600">
            <Download className="h-4 w-4" />
            {isCash ? t('invoices.modal.receiptPdf') : t('invoices.modal.invoicePdf')}
          </a>
        ))
      }
    >
      {inv && (
        <div className="space-y-5 max-md:space-y-4">
          <div className="flex flex-wrap gap-2">
            <StatusBadge status={inv.payment_status} map={PAYMENT_STATUS} />
            <StatusBadge status={inv.source} map={SOURCE_STATUS} label={t(`invoices.source.${SOURCE_KEY[inv.source] ?? 'offline'}`)} />
            {inv.irn && (
              <span className={`${badgeCls(inv.irn_status === 'generated' ? 'green' : 'amber')} inline-flex items-center gap-1`}>
                {inv.irn_status === 'generated' ? (
                  <>
                    {/* i18n-ignore */}
                    <Check className="h-3 w-3" /> IRN
                  </>
                ) : (
                  t('invoices.badges.irnStub')
                )}
              </span>
            )}
          </div>
          <Fields>
            <Field
              label={t('invoices.cols.customer')}
              value={
                <span className="block">
                  <span className="font-semibold">{inv.customer_name}</span>
                  {inv.customer_phone && <span className="block text-xs text-foreground-secondary">{india && '+91 '}{inv.customer_phone}</span>}
                  {inv.customer_email && <span className="block text-xs text-foreground-secondary"><Ltr>{inv.customer_email}</Ltr></span>}
                  {inv.buyer_gstin && <span className="block font-mono text-xs text-foreground-secondary"><Ltr>{inv.buyer_gstin}</Ltr></span>}
                </span>
              }
            />
            <Field label={t('invoices.modal.order')} value={inv.order_number} mono />
          </Fields>
          <div className="grid grid-cols-2 gap-3 rounded-lg bg-surface-secondary p-3 sm:grid-cols-4 [&>*:last-child:nth-child(odd)]:col-span-2 sm:[&>*:last-child:nth-child(odd)]:col-span-1">
            {india && <Field label={t('invoices.modal.taxable')} value={<span className="font-semibold tabular-nums">{money(inv.taxable_amount)}</span>} />}
            {parseFloat(inv.cgst_amount) > 0 && (
              <Field
                label="CGST + SGST"
                value={
                  <span className="font-semibold tabular-nums">
                    {money(inv.cgst_amount)} + {money(inv.sgst_amount)}
                  </span>
                }
              />
            )}
            {parseFloat(inv.igst_amount) > 0 && <Field label="IGST" value={<span className="font-semibold tabular-nums">{money(inv.igst_amount)}</span>} />}
            <Field label={t('invoices.list.total')} value={<span className="font-bold tabular-nums">{money(inv.total_amount)}</span>} />
          </div>
        </div>
      )}
    </Dialog>
  )
}

// Inline stock-availability pill for the Draft Invoices table.
// Backend returns total_items / short_items / out_of_stock_items / stock_lines per draft.
// Hovering shows a per-item breakdown popup.
function DraftStockPill({ draft }: { draft: any }) {
  const t = useTranslations('admin.commerce')
  const total = Number(draft?.total_items ?? 0)
  const short = Number(draft?.short_items ?? 0)
  const oos = Number(draft?.out_of_stock_items ?? 0)
  const lines: Array<{
    product_name: string
    variant_name?: string
    buy_unit?: string
    raw_qty: number
    req_qty: number
    avail_qty: number
    ok: boolean
  }> = Array.isArray(draft?.stock_lines) ? draft.stock_lines : []

  const pill = (() => {
    if (total === 0) return <span className="text-xs text-foreground-muted">—</span>
    if (short === 0)
      return (
        <span className={`${badgeCls('green')} inline-flex items-center gap-1`}>
          <span className="w-1.5 h-1.5 rounded-full bg-green-500" />
          {t('invoices.stockPill.allInStock', { total })}
        </span>
      )
    if (oos > 0)
      return (
        <span className={`${badgeCls('red')} inline-flex items-center gap-1`}>
          <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
          {t('invoices.stockPill.outOfStock', { count: oos, total })}
        </span>
      )
    return (
      <span className={`${badgeCls('amber')} inline-flex items-center gap-1`}>
        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
        {t('invoices.stockPill.short', { count: short, total })}
      </span>
    )
  })()

  if (total === 0 || lines.length === 0) return pill

  const breakdown = (
    <>
      <span className="block text-xs font-semibold text-foreground mb-1.5">{t('invoices.stockPill.breakdown')}</span>
      {lines.map((l, i) => {
        const name = l.variant_name ? `${l.product_name} — ${l.variant_name}` : l.product_name
        const avail = Number(l.avail_qty)
        const req = Number(l.req_qty)
        const raw = Number(l.raw_qty)
        const isBulkUnit = l.buy_unit && l.buy_unit !== 'pc' && l.buy_unit !== 'pcs' && req !== raw
        const statusColor =
          avail <= 0
            ? 'text-red-600 dark:text-red-400'
            : avail < req
              ? 'text-amber-600 dark:text-amber-400'
              : 'text-green-600 dark:text-green-400'
        return (
          <span
            key={i}
            className="flex items-start justify-between gap-2 py-1 border-t border-border-default first:border-0"
          >
            <span className="text-xs text-foreground leading-snug truncate max-w-[150px]" title={name}>
              {name}
            </span>
            <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${statusColor}`}>
              {isBulkUnit ? t('invoices.stockPill.bulk', { raw, unit: l.buy_unit as string, count: req }) : t('invoices.stockPill.pcs', { count: req })}
              {' · '}{t('invoices.stockPill.stock', { count: avail })}
            </span>
          </span>
        )
      })}
    </>
  )

  // Hover uses the portalled card (the table wrapper clips absolute popups); keyboard focus keeps the inline one.
  return (
    <span className="group relative inline-flex">
      <HoverCard
        width="288px"
        delay={0}
        trigger={<span className="inline-flex" tabIndex={0}>{pill}</span>}
      >
        <span className="block p-2">{breakdown}</span>
      </HoverCard>
      <span
        className="pointer-events-none hidden group-has-[:focus-visible]:block absolute top-full start-0 md:left-1/2 md:-translate-x-1/2 mt-2 z-50
        w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-border-default bg-surface shadow-lg p-2"
      >
        {breakdown}
      </span>
    </span>
  )
}
