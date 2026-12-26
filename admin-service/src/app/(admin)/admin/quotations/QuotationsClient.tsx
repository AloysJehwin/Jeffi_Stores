'use client'

import { useState, useEffect, useRef } from 'react'
import QrPaymentDialog, { createQrIntent, type QrIntent, type QrResult } from '@/components/admin/payments/QrPaymentDialog'
import { useSearchParams, useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { quotationParties } from '@jeffi/gst/src/states'
import { AlertCircle, Check, CheckCircle2, Download, Eye, FileCheck, FilePen, Plus, ScanBarcode } from 'lucide-react'
import { QUOTATION_ALIASES, QUOTATION_FIELDS, QUOTATION_SEARCH } from '@jeffi/list-filters/fields'
import { TabAction, TabActionsPortal, PageHeader, QUOTATION_STATUS, StatusBadge, badgeCls, Dialog, DraftLockBadge, DraftLockBanner, EmptyState, LockedFieldset, FormFooter, FormButton, fieldInputCls, useActionToast, InfiniteFooter, ListBusy, ListFilters, SortTh, fetchJson, useFilterQuery, useInfiniteList, useListSort, type SortCol, Pager, usePagedList, EMBEDDED_PAGE_SIZE, useStoreDay } from '@/components/admin/kit'
import { LoadingForm, LoadingTable } from '@/components/admin/kit/skeleton'
import { useDraftLock } from '@/hooks/useDraftLock'
import { lockHeaders } from '@/lib/client/draft-lock-client'
import { useToast } from '@/contexts/ToastContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { addressInOneLine } from '@/lib/site/address-lines'
import CountryPhoneInput from '@admin/app/(admin)/admin/warehouses/CountryPhoneInput'
import { addressFormat, postcodeLabel } from '@/lib/shared/address-formats'
import { moneyText } from '@/lib/orders/store-money'
import { indianMobileDigits, storedPhone } from '@/lib/shared/phone'
import RowActions from '@/components/admin/RowActions'
import AdminSelect from '@/components/admin/AdminSelect'
import GoogleDocsActions from '@/components/admin/google-docs/GoogleDocsActions'
import { ap } from '@/lib/shared/admin-path'
import LineItemsSection, {
  LineItem,
  newLineItem,
  startGstRate,
  fetchSeedLineItem,
  isBlankLine,
  isCustomLine,
  validateLineItems,
  validateDraftLines,
  apiErrorMessage,
} from '@/components/admin/LineItemsSection'
import BatchPickerModal, {
  type BatchPickerItem,
  type BatchAssignment,
  type BatchOption,
  initSelections,
  expiryColor,
} from '@/components/admin/BatchPickerModal'
import SerialEntryModal, {
  type SerialItem,
  type SerialAssignment,
  SerialPicker,
} from '@/components/admin/SerialEntryModal'
import DatePicker from '@/components/ui/DatePicker'
import HoverCard from '@/components/ui/HoverCard'
import Popover from '@/components/ui/Popover'
import Toggle from '@/components/ui/Toggle'
import { lineItemExGst } from '@/lib/catalog/pricing'
import QuotationsMobileList from './_components/QuotationsMobileList'
import { MobileSort } from '@/components/admin/kit/list-sort'
import { round2 } from '@/lib/catalog/gst'
import Ltr from '@/components/ui/Ltr'

// Sort column labels are catalog keys, translated at render.
// i18n-keys: admin.commerce.quotations.cols.*
const QUOTE_SORT_COLS: SortCol[] = [
  { key: 'quote_number', label: 'quoteNo' },
  { key: 'quote_date', label: 'date', type: 'date' },
  { key: 'consignee_name', label: 'consignee' },
  { key: 'total_amount', label: 'total', type: 'number' },
  { key: 'status', label: 'status' },
]

export interface Quotation {
  id: string
  quote_number: string
  quote_date: string
  status: string
  consignee_name: string
  consignee_addr1: string
  consignee_addr2: string | null
  consignee_city: string
  consignee_state: string
  consignee_gstin: string | null
  consignee_phone: string | null
  consignee_pincode: string | null
  consignee_email: string | null
  buyer_same: boolean
  buyer_name: string | null
  buyer_addr1: string | null
  buyer_addr2: string | null
  buyer_city: string | null
  buyer_state: string | null
  buyer_gstin: string | null
  buyer_phone: string | null
  buyer_pincode: string | null
  buyer_email: string | null
  notes: string | null
  subtotal: number
  cgst_amount: number
  sgst_amount: number
  igst_amount?: number
  total_amount: number
  converted_order_id: string | null
  view_token: string | null
  from_rfq: boolean | null
  created_at: string
  /** Who holds the draft (list endpoint). */
  lock?: { ownerId: string; ownerName: string | null; lastActiveAt: string; mine: boolean } | null
}

type View = 'list' | 'editor'

// Badge class strings keyed by status; the mobile list reads these.
export const STATUS_COLORS: Record<string, string> = Object.fromEntries(Object.entries(QUOTATION_STATUS).map(([k, v]) => [k, badgeCls(v.tone)]))

function fmt2(n: number | string) {
  return formatNumber(Number(n), { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

// DD-Mon-YYYY in English; other languages use their own month names.
function fmtDate(d: string, locale: string, day: (d: string) => string) {
  if (!d) return ''
  if (locale !== 'en') return day(d)
  const dt = new Date(d)
  return `${String(dt.getDate()).padStart(2, '0')}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][dt.getMonth()]}-${dt.getFullYear()}`
}

// originState: the store's own state a new quotation starts in (empty abroad, or when none is saved).
// storeStateCode: the store's GST state code (Indian stores), so the live sums split the tax as the saved quotation does.
export default function QuotationsClient({ canWrite = false, section = 'list', originState = '', storeStateCode = '' }: { canWrite?: boolean; section?: 'list' | 'drafts'; originState?: string; storeStateCode?: string }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const ta = useTranslations('account')
  const locale = useLocale()
  const f = useStoreFormatters()
  const india = useStoreIsIndia()
  const region = useStoreConfig().region
  const { today } = useStoreDay()
  const currency = region?.currency
  // Under any regime but Indian GST a typed price is the price: no rate to take out of it, as the server reads 0.
  const takesGst = (region?.taxRegime ?? 'in_gst') === 'in_gst'
  // Abroad: the country's region and postcode labels, and the GSTIN field is an optional tax ID.
  const statePlaceholder = india ? t('quotations.form.state') : ta(`addressFormat.region.${addressFormat(region?.country ?? 'IN').regionLabel}`)
  const pinPlaceholder = india ? t('quotations.form.pincode') : ta(`addressFormat.postcode.${postcodeLabel(region?.country ?? 'IN')}`)
  const cur = (v: number | string) => moneyText(Number(v), currency, fmt2(v))
  // A loaded phone: India keeps its 10 digits, abroad the saved E.164 number stays whole.
  // Abroad a saved number loads whole, in its saved (E.164) form.
  const loadedPhone = (raw: string) => (india ? raw.replace(/^\+?91/, '').replace(/\D/g, '').slice(-10) : storedPhone(raw, region?.country ?? 'IN') ?? raw)
  const phoneCountry = region?.country ?? 'IN'
  // i18n-keys: admin.commerce.quotations.cols.*
  const quoteCols = QUOTE_SORT_COLS.map(c => ({ ...c, label: t(`quotations.cols.${c.label}`) }))
  // The convert dialog's payment choices (values go to the server).
  const convertOptions = [
    { value: 'cash', label: t('quotations.payment.cash'), desc: t('quotations.payment.cashDesc') },
    { value: 'bank_transfer', label: t('quotations.payment.bank'), desc: t('quotations.payment.bankDesc') },
    { value: 'credit', label: t('quotations.payment.credit'), desc: t('quotations.payment.creditDesc') },
    // UPI QR is India's.
    ...(india ? [{ value: 'upi_qr', label: 'UPI QR', desc: t('quotations.payment.upiQrDesc') }] : []),
  ]
  const { showToast } = useToast()
  const searchParams = useSearchParams()
  const router = useRouter()
  const [view, setViewState] = useState<View>(() => {
    return searchParams.get('view') === 'editor' ? 'editor' : 'list'
  })

  // sync view state when URL changes (browser back/forward)
  useEffect(() => {
    const next: View = searchParams.get('view') === 'editor' ? 'editor' : 'list'
    setViewState(next)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  // The URL names the draft (?view=editor&edit=<id>): load it on mount and whenever it changes.
  const urlEditId = searchParams.get('view') === 'editor' ? searchParams.get('edit') : null
  const [loadingDraft, setLoadingDraft] = useState(!!urlEditId)
  const loadedFromUrl = useRef<string | null>(null)
  useEffect(() => {
    if (!urlEditId) {
      loadedFromUrl.current = null
      setLoadingDraft(false)
      return
    }
    if (loadedFromUrl.current === urlEditId) return
    loadedFromUrl.current = urlEditId
    setLoadingDraft(true)
    void openEdit(urlEditId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlEditId])

  function navigateView(next: View) {
    setViewState(next)
    if (next === 'list') {
      router.back()
    } else {
      const params = new URLSearchParams(window.location.search)
      params.set('view', next)
      router.push(ap(`/admin/quotations?${params.toString()}`), { scroll: false })
    }
  }
  const [selectedQuote, setSelectedQuote] = useState<Quotation | null>(null)
  const toast = useActionToast()
  // Load/delete failures are action responses: toast, not a banner.
  const setError = (m: string) => {
    if (m) toast.error(m)
  }
  // Filters live in the URL (from / to is the quote date, shared with the Overview period).
  const filters = useFilterQuery(QUOTATION_FIELDS, { aliases: QUOTATION_ALIASES })
  const { sort, dir } = useListSort()

  const PAGE_SIZE = 25

  const [editId, setEditId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [autoSaveStatus, setAutoSaveStatus] = useState<'idle' | 'pending' | 'saving' | 'saved'>('idle')
  const [isFinal, setIsFinal] = useState(false)
  // A draft quotation belongs to the admin editing it; everyone else sees it read-only.
  const lock = useDraftLock({
    resourceType: 'quotation',
    resourceId: view === 'editor' && editId && !isFinal ? editId : null,
    // Approving a request for any draft saves the pending autosave first.
    flush: async () => {
      if (autoSaveStatus === 'pending') await save()
    },
  })
  const [downloading, setDownloading] = useState(false)
  const [convertingInvoice, setConvertingInvoice] = useState(false)
  const [convertedOrderId, setConvertedOrderId] = useState<string | null>(null)
  const [showConvertModal, setShowConvertModal] = useState(false)
  const [convertPendingQuoteId, setConvertPendingQuoteId] = useState<string | null>(null)
  const [convertPaymentMode, setConvertPaymentMode] = useState('cash')
  const [convertEnableDelivery, setConvertEnableDelivery] = useState(false)
  const [qrIntent, setQrIntent] = useState<QrIntent | null>(null)
  const qrArgs = useRef<{ quoteId: string; enableDelivery: boolean; batch?: BatchAssignment[]; serial?: SerialAssignment[] } | null>(null)
  const [convertResultOrderId, setConvertResultOrderId] = useState<string | null>(null)
  const [convertSavedAsDraft, setConvertSavedAsDraft] = useState(false)
  // Short with delivery on: the order made waits at Confirmed for its stock, else a draft invoice was saved.
  const [convertWaits, setConvertWaits] = useState(false)
  const [convertInsufficientItems, setConvertInsufficientItems] = useState<string[]>([])
  const [convertHasStockIssue, setConvertHasStockIssue] = useState(false)
  const [convertBatchPickerItems, setConvertBatchPickerItems] = useState<BatchPickerItem[] | null>(null)
  const [convertSerialPickerItems, setConvertSerialPickerItems] = useState<SerialItem[] | null>(null)
  const [pendingConvertArgs, setPendingConvertArgs] = useState<{
    quoteId: string
    paymentMode: string
    enableDelivery: boolean
  } | null>(null)
  const [convertStep, setConvertStep] = useState<'payment' | 'assign'>('payment')
  const [convertBatchSelections, setConvertBatchSelections] = useState<Record<string, Record<string, number>>>({})
  const [convertSerialSelections, setConvertSerialSelections] = useState<Record<string, Set<string>>>(() => ({}))
  // Scanner mode for the Assign Stock serial pickers (default on — scan fields).
  const [convertScanEnabled, setConvertScanEnabled] = useState(true)
  const [sendingEmailId, setSendingEmailId] = useState<string | null>(null)
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [quoteNumber, setQuoteNumber] = useState('')
  const [quoteDate, setQuoteDate] = useState(today)
  const [notes, setNotes] = useState('')

  const [cName, setCName] = useState('')
  const [cAddr1, setCAddr1] = useState('')
  const [cAddr2, setCAddr2] = useState('')
  const [cCity, setCCity] = useState('')
  const [cState, setCState] = useState(originState)
  const [cGstin, setCGstin] = useState('')
  const [cPhone, setCPhone] = useState('')
  const [cPincode, setCPincode] = useState('')
  const [cEmail, setCEmail] = useState('')

  const [buyerSame, setBuyerSame] = useState(true)
  const [bName, setBName] = useState('')
  const [bAddr1, setBAddr1] = useState('')
  const [bAddr2, setBAddr2] = useState('')
  const [bCity, setBCity] = useState('')
  const [bState, setBState] = useState(originState)
  const [bGstin, setBGstin] = useState('')
  const [bPhone, setBPhone] = useState('')
  const [bPincode, setBPincode] = useState('')
  const [bEmail, setBEmail] = useState('')

  const [items, setItems] = useState<LineItem[]>([newLineItem(india)])

  // Deep-link preseed (scan → New Quotation): ?product=<id> with no ?edit seeds the
  // first line of a fresh editor. Best-effort; skips when editing an existing quotation.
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

  const [custSearch, setCustSearch] = useState('')
  const [custResults, setCustResults] = useState<any[]>([])
  const [showCustDrop, setShowCustDrop] = useState(false)
  const custBox = useRef<HTMLDivElement>(null)
  const buyerBox = useRef<HTMLDivElement>(null)
  const custTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [buyerSearch, setBuyerSearch] = useState('')
  const [buyerResults, setBuyerResults] = useState<any[]>([])
  const [showBuyerDrop, setShowBuyerDrop] = useState(false)
  const buyerTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const isEditorMounted = useRef(false)

  // Ordered server-side across all quotations via ?sort&dir.
  const listKey = view === 'list' ? `${section}|${filters}|${sort}|${dir}` : null
  const fetchQuotes = async (p: number, signal: AbortSignal, size: number) => {
    const params = new URLSearchParams(section === 'drafts' ? '' : filters)
    if (section === 'drafts') params.set('status', 'draft')
    if (sort) {
      params.set('sort', sort)
      params.set('dir', dir)
    }
    params.set('page', String(p))
    params.set('pageSize', String(size))
    const data = await fetchJson(`/api/admin/quotations?${params}`, signal)
    return { rows: (data.quotations || []) as Quotation[], total: data.total || 0 }
  }
  const list = useInfiniteList<Quotation>({
    key: section === 'drafts' ? null : listKey,
    pageSize: PAGE_SIZE,
    getKey: q => q.id,
    fetchPage: (p, signal) => fetchQuotes(p, signal, PAGE_SIZE),
  })
  // The Drafts tab's list sits above the draft-lock table: a page at a time with arrows.
  const draftList = usePagedList<Quotation>({
    key: section === 'drafts' ? listKey : null,
    fetchPage: (p, signal) => fetchQuotes(p, signal, EMBEDDED_PAGE_SIZE),
  })
  const quotations = section === 'drafts' ? draftList.rows : list.rows
  const sortedQuotations = quotations
  const loading = section === 'drafts' ? draftList.loading : list.loading
  const loadList = section === 'drafts' ? draftList.reload : list.reload

  function newQuotation() {
    setEditId(null)
    setQuoteNumber('')
    setQuoteDate(today)
    setNotes('')
    setCName('')
    setCAddr1('')
    setCAddr2('')
    setCCity('')
    setCState(originState)
    setCGstin('')
    setCPhone('')
    setCPincode('')
    setCEmail('')
    setBuyerSame(true)
    setBName('')
    setBAddr1('')
    setBAddr2('')
    setBCity('')
    setBState(originState)
    setBGstin('')
    setBPhone('')
    setBPincode('')
    setBEmail('')
    setItems([newLineItem(india)])
    setSaveError('')
    setIsFinal(false)
    setAutoSaveStatus('idle')
    isEditorMounted.current = false
    navigateView('editor')
  }

  /** Row / link action: the URL carries the id; the loader effect fetches it. */
  function editQuotation(id: string) {
    const params = new URLSearchParams(window.location.search)
    params.set('view', 'editor')
    params.set('edit', id)
    router.push(ap(`/admin/quotations?${params.toString()}`), { scroll: false })
  }

  async function openEdit(id: string) {
    setSaveError('')
    try {
      const res = await fetch(`/api/admin/quotations/${id}`)
      const data = await res.json()
      if (!res.ok) throw new Error(apiErrorMessage(res, data, t('quotations.toast.loadFailed'), t))
      const q: Quotation = data.quotation
      setEditId(id)
      setQuoteNumber(q.quote_number)
      setQuoteDate(q.quote_date?.slice(0, 10) || today)
      setNotes(q.notes || '')
      setCName(q.consignee_name || '')
      setCAddr1(q.consignee_addr1 || '')
      setCAddr2(q.consignee_addr2 || '')
      setCCity(q.consignee_city || '')
      setCState(q.consignee_state || originState)
      setCGstin(q.consignee_gstin || '')
      setCPhone(loadedPhone(q.consignee_phone || ''))
      setCPincode(q.consignee_pincode || '')
      setCEmail(q.consignee_email || '')
      setBuyerSame(q.buyer_same)
      setBName(q.buyer_name || '')
      setBAddr1(q.buyer_addr1 || '')
      setBAddr2(q.buyer_addr2 || '')
      setBCity(q.buyer_city || '')
      setBState(q.buyer_state || originState)
      setBGstin(q.buyer_gstin || '')
      setBPhone(loadedPhone(q.buyer_phone || ''))
      setBPincode(q.buyer_pincode || '')
      setBEmail(q.buyer_email || '')
      const loadedItems: LineItem[] = (data.items || []).map((i: any) => {
        const gstRate = takesGst ? Number(i.gst_rate) || 0 : Number(startGstRate(false))
        const rateExGst = Number(i.rate) || 0
        // rate is pre-discount ex-GST; show unit_price as pre-discount incl. GST so the discount field is meaningful
        const unitPrice = round2(rateExGst * (1 + gstRate / 100))
        const discPct = Number(i.discount_pct) || 0
        const mrp = Number(i.mrp) || 0
        return {
          id: i.id || Math.random().toString(36).slice(2),
          product_id: i.product_id || null,
          is_custom: !i.product_id,
          product_name: i.description || '',
          product_sku: i.sku || '',
          variant_id: i.variant_id || null,
          sub_variant_id: i.sub_variant_id || null,
          variant_name: '',
          hsn_code: i.hsn_code || '',
          gst_rate: String(gstRate),
          quantity: Number(i.quantity) || 1,
          unit: i.unit || 'PCS',
          unit_price: unitPrice,
          discount_pct: discPct,
          mrp,
          inventory_quantity: i.inventory_quantity ?? null,
          buy_unit: i.buy_unit || null,
          buy_mode: i.buy_mode || null,
          sell_unit_factor: Number(i.sell_unit_factor) || 1,
          sell_unit_dimension: i.sell_unit_dimension || null,
          available_units: [],
        }
      })
      setItems(loadedItems.length ? loadedItems : [newLineItem(india)])
      setIsFinal(q.status === 'final')
      setConvertedOrderId(q.converted_order_id || null)
      setAutoSaveStatus('idle')
      isEditorMounted.current = false
      setViewState('editor')
    } catch (e: any) {
      loadedFromUrl.current = null
      setError(e?.message || t('quotations.toast.loadFailed'))
      showToast(e?.message || t('quotations.toast.loadFailed'), 'error')
      router.replace(ap('/admin/quotations?tab=drafts'), { scroll: false })
    } finally {
      setLoadingDraft(false)
    }
  }

  async function convertToInvoice(
    quoteId: string,
    paymentMode: string,
    enableDelivery: boolean,
    batchAssignments?: BatchAssignment[],
    serialAssignments?: SerialAssignment[]
  ) {
    // Before converting, check if any items need batch/serial selection
    if (!batchAssignments && !serialAssignments) {
      try {
        const res = await fetch(`/api/admin/inventory/batches/available?quotation_id=${quoteId}`, {
          credentials: 'include',
        })
        if (res.ok) {
          const data = await res.json()
          const hasBatch = data.items && data.items.length > 0
          const hasSerial = data.serialized_items && data.serialized_items.length > 0
          if (hasBatch || hasSerial) {
            // Skip assign step if any item has insufficient stock — server will save as draft
            const anyShortBatch =
              hasBatch &&
              data.items.some(
                (i: BatchPickerItem) =>
                  !i.already_assigned &&
                  i.batches.reduce((s: number, b: BatchOption) => s + b.quantity_remaining, 0) < i.required_qty
              )
            if (!anyShortBatch && !convertHasStockIssue) {
              setPendingConvertArgs({ quoteId, paymentMode, enableDelivery })
              if (hasBatch) {
                setConvertBatchPickerItems(data.items)
                const init: Record<string, Record<string, number>> = {}
                for (const item of data.items) {
                  if (!item.already_assigned) init[item.order_item_id] = initSelections(item)
                }
                setConvertBatchSelections(init)
              }
              if (hasSerial) {
                setConvertSerialPickerItems(data.serialized_items)
                setConvertSerialSelections(
                  Object.fromEntries(
                    data.serialized_items
                      .filter((i: SerialItem) => !i.already_assigned)
                      .map((i: SerialItem) => [i.order_item_id, new Set<string>()])
                  )
                )
              }
              setConvertStep('assign')
              return
            }
          }
        }
      } catch (_) {}
    }

    setConvertingInvoice(true)
    try {
      const payload = {
        paymentMode,
        enableDelivery,
        ...(batchAssignments && batchAssignments.length > 0 ? { batch_assignments: batchAssignments } : {}),
        ...(serialAssignments && serialAssignments.length > 0 ? { serial_assignments: serialAssignments } : {}),
      }
      if (paymentMode === 'upi_qr') {
        const intent = await createQrIntent('quotation_convert', { quotationId: quoteId, ...payload })
        qrArgs.current = { quoteId, enableDelivery, batch: batchAssignments, serial: serialAssignments }
        setShowConvertModal(false)
        setQrIntent(intent)
        return
      }
      const res = await fetch(`/api/admin/quotations/${quoteId}/convert-to-invoice`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(apiErrorMessage(res, data, t('quotations.toast.conversionFailed'), t), 'error')
        return
      }
      setConvertedOrderId(data.orderId)
      setConvertResultOrderId(data.orderId)
      loadList()
      if (data.savedAsDraft) {
        setConvertSavedAsDraft(true)
        setConvertWaits(enableDelivery)
        setConvertInsufficientItems(data.insufficientItems || [])
        const short = (data.insufficientItems || []).length
        showToast(
          enableDelivery
            ? t('quotations.toast.orderWaitsForStock', { count: short, shown: short })
            : t('quotations.toast.savedDraftNoStock', { count: short, shown: short }),
          'error'
        )
      } else if (data.emailed === false) {
        // The invoice stands but its mail did not go: stay, so the notice is read (opening the invoice reloads the page).
        setShowConvertModal(false)
        showToast(t('quotations.toast.invoiceCreatedNotEmailed', { number: String(data.invoiceNumber), reason: String(data.emailError || '') }), 'warning')
      } else {
        setShowConvertModal(false)
        showToast(t('quotations.toast.invoiceCreated', { number: String(data.invoiceNumber) }), 'success')
        if (data.orderId) window.location.href = ap(`/admin/invoices/${data.orderId}/view`)
      }
    } catch (e: any) {
      showToast(paymentMode === 'upi_qr' && e?.message ? e.message : t('quotations.toast.convertFailed'), 'error')
    } finally {
      setConvertingInvoice(false)
    }
  }

  function qrDone(r: QrResult) {
    setQrIntent(null)
    loadList()
    showToast(t('quotations.toast.invoiceCreatedPlain'), 'success')
    const id = r.resultRef
    window.location.href = r.resultUrl || ap(id ? `/admin/invoices/${id}/view` : '/admin/invoices')
  }

  function newQr() {
    const a = qrArgs.current
    setQrIntent(null)
    if (a) void convertToInvoice(a.quoteId, 'upi_qr', a.enableDelivery, a.batch, a.serial)
  }

  /** No status = autosave; 'draft' = the explicit Save as Draft; 'final' = finalise. */
  async function save(newStatus?: 'draft' | 'final') {
    // Never create or write while the saved draft is still loading.
    if (loadingDraft || (urlEditId && editId !== urlEditId)) return
    if (newStatus === 'final') {
      if (!cName.trim()) {
        setSaveError(t('quotations.validation.consigneeName'))
        return
      }
      if (!cAddr1.trim()) {
        setSaveError(t('quotations.validation.consigneeAddress'))
        return
      }
      if (!cCity.trim()) {
        setSaveError(t('quotations.validation.consigneeCity'))
        return
      }
      if (!cPhone.trim()) {
        setSaveError(t('quotations.validation.consigneePhone'))
        return
      }
      if (!buyerSame) {
        if (!bName.trim()) {
          setSaveError(t('quotations.validation.buyerName'))
          return
        }
        if (!bAddr1.trim()) {
          setSaveError(t('quotations.validation.buyerAddress'))
          return
        }
        if (!bCity.trim()) {
          setSaveError(t('quotations.validation.buyerCity'))
          return
        }
      }
    }
    // Finalising needs complete lines; a draft keeps half-filled ones (custom items included).
    const lineError =
      newStatus === 'final'
        ? validateLineItems(items, t)
        : !editId && !cName.trim()
          ? t('quotations.validation.nameForDraft')
          : validateDraftLines(items, t)
    if (lineError) {
      if (newStatus) {
        setSaveError(lineError)
        showToast(lineError, 'error')
      } else if (editId || items.some(i => !isBlankLine(i))) {
        setSaveError(t('quotations.toast.notSaved', { error: lineError }))
      }
      setAutoSaveStatus('idle')
      return
    }
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)
    setSaving(true)
    setSaveError('')
    setAutoSaveStatus('saving')
    try {
      const body = {
        quote_date: quoteDate,
        notes,
        consignee_name: cName,
        consignee_addr1: cAddr1,
        consignee_addr2: cAddr2 || null,
        consignee_city: cCity,
        consignee_state: cState,
        consignee_gstin: cGstin || null,
        consignee_phone: cPhone || null,
        consignee_pincode: cPincode || null,
        consignee_email: cEmail || null,
        buyer_same: buyerSame,
        buyer_name: buyerSame ? null : bName,
        buyer_addr1: buyerSame ? null : bAddr1,
        buyer_addr2: buyerSame ? null : bAddr2 || null,
        buyer_city: buyerSame ? null : bCity,
        buyer_state: buyerSame ? null : bState,
        buyer_gstin: buyerSame ? null : bGstin || null,
        buyer_phone: buyerSame ? null : bPhone || null,
        buyer_pincode: buyerSame ? null : bPincode || null,
        buyer_email: buyerSame ? null : bEmail || null,
        items: items
          .filter(i => !isBlankLine(i))
          .map(i => {
            const custom = isCustomLine(i)
            const gstRate = takesGst ? Number(i.gst_rate) || 0 : Number(startGstRate(false))
            const unitPrice = Number(i.unit_price) || 0
            // rate = per-piece ex-GST; product lines anchor on MRP, custom lines on the entered rate
            const inclGst = custom ? unitPrice : Number(i.mrp) || unitPrice
            return {
              description: i.product_name.trim(),
              hsn_code: i.hsn_code || null,
              gst_rate: gstRate,
              quantity: i.quantity,
              unit: custom ? (i.unit || 'PCS').trim().toUpperCase() : i.unit,
              buy_unit: custom ? null : i.buy_unit || null,
              rate: inclGst / (1 + gstRate / 100),
              discount_pct: Number(i.discount_pct) || 0,
              product_id: custom ? null : i.product_id,
              variant_id: custom ? null : i.variant_id || null,
              sub_variant_id: custom ? null : i.sub_variant_id || null,
              sell_unit_factor: custom ? 1 : i.sell_unit_factor || 1,
              sell_unit_dimension: custom ? null : i.sell_unit_dimension,
              is_custom: custom,
            }
          }),
        ...(newStatus ? { status: newStatus } : {}),
      }

      let res: Response
      if (editId) {
        res = await fetch(`/api/admin/quotations/${editId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', ...lockHeaders('quotation', editId) },
          body: JSON.stringify(body),
        })
      } else {
        res = await fetch('/api/admin/quotations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
      }
      const data = await res.json().catch(() => ({}))
      if (res.status === 423) {
        lock.markLocked(body)
        if (newStatus) showToast(data.error || t('quotations.toast.locked'), 'error')
        setAutoSaveStatus('idle')
        return
      }
      if (!res.ok) throw new Error(apiErrorMessage(res, data, t('quotations.toast.saveFailed'), t))
      if (!editId) {
        setEditId(data.quotation.id)
        loadedFromUrl.current = data.quotation.id
        if (!newStatus) {
          const params = new URLSearchParams(window.location.search)
          params.set('view', 'editor')
          params.set('edit', data.quotation.id)
          router.replace(ap(`/admin/quotations?${params.toString()}`), { scroll: false })
        }
      }
      setQuoteNumber(data.quotation.quote_number)
      setAutoSaveStatus('saved')
      setTimeout(() => setAutoSaveStatus('idle'), 2000)
      if (newStatus === 'final') {
        setIsFinal(true)
        navigateView('list')
        if (data.emailed === false) showToast(t('quotations.toast.finalNotEmailed', { reason: String(data.emailError || '') }), 'warning')
      } else if (newStatus === 'draft') {
        showToast(t('quotations.toast.draftSaved'), 'success')
        setViewState('list')
        router.replace(ap('/admin/quotations?tab=drafts'), { scroll: false })
      }
    } catch (e: any) {
      setSaveError(e.message || t('quotations.toast.saveFailed'))
      if (newStatus) showToast(e.message || t('quotations.toast.saveFailed'), 'error')
      setAutoSaveStatus('idle')
    } finally {
      setSaving(false)
    }
  }

  function scheduleAutoSave() {
    if (isFinal || lock.readOnly) return
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)
    setAutoSaveStatus('pending')
    autoSaveTimer.current = setTimeout(() => {
      save()
    }, 1500)
  }

  useEffect(() => {
    if (view !== 'editor' || loadingDraft) return
    if (!isEditorMounted.current) {
      isEditorMounted.current = true
      return
    }
    scheduleAutoSave()
  }, [
    quoteDate,
    notes,
    cName,
    cAddr1,
    cAddr2,
    cCity,
    cState,
    cGstin,
    cPhone,
    cPincode,
    cEmail,
    buyerSame,
    bName,
    bAddr1,
    bAddr2,
    bCity,
    bState,
    bGstin,
    bPhone,
    bPincode,
    bEmail,
    items,
    loadingDraft,
  ])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedQuote(null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  async function downloadPDF() {
    if (!editId) {
      await save()
    }
    if (!editId) return
    setDownloading(true)
    try {
      const res = await fetch(`/api/admin/quotations/${editId}/pdf`)
      if (!res.ok) throw new Error(t('quotations.toast.pdfFailed'))
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `quotation-${quoteNumber.replace(/\//g, '-')}.pdf`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e: any) {
      setSaveError(e.message || t('quotations.toast.downloadFailed'))
    } finally {
      setDownloading(false)
    }
  }

  async function startConvert(q: Quotation) {
    setConvertPendingQuoteId(q.id)
    setConvertPaymentMode('cash')
    setConvertEnableDelivery(false)
    setConvertSavedAsDraft(false)
    setConvertInsufficientItems([])
    setConvertHasStockIssue(false)
    setConvertStep('payment')
    setConvertBatchPickerItems(null)
    setConvertSerialPickerItems(null)
    setShowConvertModal(true)
    try {
      const res = await fetch(`/api/admin/quotations/${q.id}`)
      const data = await res.json()
      const qItems: any[] = data.items || []
      const stockIssue = qItems.some(item => {
        if (!item.product_id || item.inventory_quantity === null || item.inventory_quantity === undefined) return false
        const rawQty = parseFloat(item.quantity)
        const factor = parseFloat(item.sell_unit_factor)
        const baseQty = item.sell_unit_dimension === 'count' && factor > 1 ? rawQty * factor : rawQty
        return parseFloat(item.inventory_quantity) < baseQty
      })
      setConvertHasStockIssue(stockIssue)
      if (stockIssue) setConvertPaymentMode('credit')
    } catch (_) {
      // stock check is best-effort
    }
  }

  async function deleteQuote(id: string) {
    try {
      const res = await fetch(`/api/admin/quotations/${id}`, { method: 'DELETE' })
      if (!res.ok) {
        const d = await res.json()
        throw new Error(d.error)
      }
      list.setRows(prev => prev.filter(q => q.id !== id))
      draftList.setRows(prev => prev.filter(q => q.id !== id))
    } catch (e: any) {
      setError(e.message || t('quotations.toast.deleteFailed'))
    }
  }

  async function sendQuoteEmail(id: string) {
    setSendingEmailId(id)
    try {
      const res = await fetch(`/api/admin/quotations/${id}/resend-email`, { method: 'POST', credentials: 'include' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('quotations.toast.emailFailed'))
      showToast(t('quotations.toast.emailSent'), 'success')
    } catch (err: any) {
      showToast(err.message, 'error')
    } finally {
      setSendingEmailId(null)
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

  function selectCustomer(c: any) {
    setCName(c.addr_name || c.full_name || '')
    setCAddr1(c.address_line1 || '')
    setCAddr2(c.address_line2 || '')
    setCCity(c.city || '')
    setCState(c.state || originState)
    setCGstin(c.gst_number || '')
    setCPhone(loadedPhone(c.phone || ''))
    setCPincode(c.postal_code || '')
    setCEmail(c.email || '')
    setCustSearch('')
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
    setBName(c.addr_name || c.full_name || '')
    setBAddr1(c.address_line1 || '')
    setBAddr2(c.address_line2 || '')
    setBCity(c.city || '')
    setBState(c.state || originState)
    setBGstin(c.gst_number || '')
    setBPhone(loadedPhone(c.phone || ''))
    setBPincode(c.postal_code || '')
    setBEmail(c.email || '')
    setBuyerSearch('')
    setShowBuyerDrop(false)
  }

  const inputCls = fieldInputCls
  const labelCls = 'block text-xs font-medium text-foreground-secondary mb-1.5'

  if (view === 'list') {
    return (
      <div className="space-y-5 max-md:space-y-4">
        {canWrite && (
          <TabActionsPortal>
            <TabAction onClick={newQuotation} icon={<Plus className="w-4 h-4" />} label={t('quotations.newQuotation')} tour="quotations.new" />
          </TabActionsPortal>
        )}

        {section === 'list' && (
          <div data-tour="quotations.filters">
            <ListFilters
              entity="quotations" cards="quotations.list.kpis"
              fields={QUOTATION_FIELDS}
              aliases={QUOTATION_ALIASES}
              search={QUOTATION_SEARCH}
              noun={t('quotations.noun')}
              tab="list"
              exportable
            />
          </div>
        )}

        <ListBusy busy={loading || (section === 'drafts' && draftList.pager.loading)} dim={!loading}>
        {loading ? (
          <LoadingTable columns={[...quoteCols.map(c => c.label), '']} numeric={quoteCols.filter(c => c.type === 'number').map(c => c.label)} />
        ) : quotations.length === 0 ? (
          section === 'drafts' ? (
            <EmptyState title={t('quotations.list.noDrafts')} />
          ) : (
            <EmptyState title={t('quotations.list.emptyTitle')} body={t('quotations.list.emptyBody')} />
          )
        ) : (
          <>
            <div data-tour="quotations.table" className="hidden overflow-hidden rounded-xl border border-border-default bg-surface-elevated md:block">
              <div className="relative overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border-default bg-surface-secondary/50 text-xs text-foreground-muted">
                      {quoteCols.map(c => (
                        <SortTh key={c.key} col={c} align={c.type === 'number' ? 'right' : 'left'} className="px-3 py-2.5 font-medium" />
                      ))}
                      <th className="px-3 py-2.5 text-end font-medium">
                        <span className="sr-only">{t('quotations.cols.actions')}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedQuotations.map(q => (
                      <tr key={q.id} className="cursor-pointer border-b border-border-default/60 last:border-0 hover:bg-surface-secondary/60" onClick={() => setSelectedQuote(q)}>
                        <td className="px-3 py-2.5 font-mono font-semibold" onClick={e => e.stopPropagation()}>
                          <HoverCard
                            trigger={
                              <a href={ap(`/admin/quotations/${q.id}/view`)} className="text-accent-500 hover:text-accent-600 hover:underline">
                                {q.quote_number}
                              </a>
                            }
                            align="left"
                            side="bottom"
                            width="260px"
                          >
                            <div className="space-y-2 p-3">
                              <p className="font-mono text-sm font-semibold text-foreground"><Ltr>{q.quote_number}</Ltr></p>
                              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 font-sans text-xs font-normal">
                                <span className="text-foreground-muted">{t('quotations.cols.customer')}</span>
                                <span className="truncate font-medium text-foreground" title={q.consignee_name || undefined}>{q.consignee_name || '—'}</span>
                                {q.consignee_phone && (
                                  <>
                                    <span className="text-foreground-muted">{t('quotations.cols.phone')}</span>
                                    <span className="text-foreground"><Ltr>{q.consignee_phone}</Ltr></span>
                                  </>
                                )}
                                {q.consignee_city && (
                                  <>
                                    <span className="text-foreground-muted">{t('quotations.cols.city')}</span>
                                    <span className="text-foreground">
                                      {q.consignee_city}
                                      {q.consignee_state ? `, ${q.consignee_state}` : ''}
                                    </span>
                                  </>
                                )}
                                <span className="text-foreground-muted">{t('quotations.cols.date')}</span>
                                <span className="text-foreground">{fmtDate(q.quote_date, locale, d => f.date(d))}</span>
                                <span className="text-foreground-muted">{t('quotations.cols.total')}</span>
                                <span className="font-semibold text-foreground">{cur(q.total_amount)}</span>
                                <span className="text-foreground-muted">{t('quotations.cols.status')}</span>
                                <span>
                                  <StatusBadge status={q.status} map={QUOTATION_STATUS} />
                                </span>
                              </div>
                            </div>
                          </HoverCard>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-foreground-secondary">{fmtDate(q.quote_date, locale, d => f.date(d))}</td>
                        <td className="px-3 py-2.5 text-foreground">{q.consignee_name || '—'}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-end font-semibold tabular-nums text-foreground">{cur(q.total_amount)}</td>
                        <td className="px-3 py-2.5">
                          <StatusBadge status={q.status} map={QUOTATION_STATUS} />
                          {q.lock && <span className="ms-1.5"><DraftLockBadge lock={q.lock} mine={q.lock.mine} /></span>}
                        </td>
                        <td className="px-3 py-2.5" onClick={e => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1">
                            <RowActions
                              size="sm"
                              actions={[
                                { key: 'edit', kind: 'edit', label: tc('actions.edit'), hidden: q.status !== 'draft' || q.from_rfq || !canWrite, onSelect: () => editQuotation(q.id) },
                                { key: 'view', kind: 'open', label: t('quotations.list.viewDetail'), href: ap(`/admin/quotations/${q.id}/view`) },
                                { key: 'download', kind: 'download', label: t('quotations.downloadPdf'), href: `/api/admin/quotations/${q.id}/pdf`, target: '_blank' },
                                {
                                  key: 'email',
                                  kind: 'email',
                                  label: t('quotations.list.sendEmailTo', { email: String(q.consignee_email) }),
                                  hidden: q.status !== 'final' || !q.consignee_email,
                                  busy: sendingEmailId === q.id,
                                  onSelect: () => sendQuoteEmail(q.id),
                                },
                              ]}
                            />
                            {q.status === 'final' && !q.converted_order_id && canWrite && (
                              <button onClick={() => startConvert(q)} title={t('quotations.convert.title')} className="control-sm whitespace-nowrap bg-accent-500 font-semibold text-white hover:bg-accent-600 disabled:opacity-50">
                                {t('quotations.list.toInvoice')}
                              </button>
                            )}
                            {q.status === 'final' && q.converted_order_id && (
                              <a href={ap(`/admin/invoices/${q.converted_order_id}/view`)} className={`${badgeCls('blue')} hover:opacity-80`}>
                                {t('quotations.list.invoicedLink')}
                              </a>
                            )}
                            <RowActions
                              size="sm"
                              actions={[
                                {
                                  key: 'delete',
                                  kind: 'delete',
                                  label: tc('actions.delete'),
                                  hidden: q.status !== 'draft' || !canWrite,
                                  onSelect: () => deleteQuote(q.id),
                                  confirm: { title: t('quotations.list.deleteTitle'), message: t('quotations.list.deleteMessage'), confirmLabel: tc('actions.delete'), variant: 'danger' },
                                },
                              ]}
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="md:hidden">
              <MobileSort cols={quoteCols} className="mb-2" />
              <QuotationsMobileList quotations={sortedQuotations} canWrite={canWrite} sendingEmailId={sendingEmailId} onSendEmail={sendQuoteEmail} onDelete={deleteQuote} onConvert={startConvert} />
            </div>
          </>
        )}
        </ListBusy>
        {section === 'drafts' ? <Pager control={draftList.pager} noun={t('quotations.draftsNoun')} /> : <InfiniteFooter shown={quotations.length} control={list} noun={t('quotations.nounLower')} />}
        <QuotationDetailModal q={selectedQuote} onClose={() => setSelectedQuote(null)} />
        <QrPaymentDialog intent={qrIntent} onClose={() => setQrIntent(null)} onDone={qrDone} onNewQr={newQr} />
        <Dialog
          open={showConvertModal}
          onClose={() => !convertingInvoice && (setShowConvertModal(false), setConvertSavedAsDraft(false))}
          zIndex="z-[400]"
          size={convertStep === 'assign' ? 'xl' : 'md'}
          hideClose={convertSavedAsDraft}
          title={convertSavedAsDraft ? (convertWaits ? t('quotations.convert.waitingTitle') : t('quotations.convert.savedTitle')) : convertStep === 'assign' && (convertBatchPickerItems || convertSerialPickerItems) ? t('quotations.convert.assignTitle') : t('quotations.convert.title')}
          description={
            !convertSavedAsDraft && convertStep === 'assign' && (convertBatchPickerItems || convertSerialPickerItems) ? (
              <span className="flex flex-wrap items-center gap-3">
                <span>
                  {convertBatchPickerItems && convertSerialPickerItems
                    ? t('quotations.convert.assignBoth')
                    : convertBatchPickerItems
                      ? t('quotations.convert.selectBatches')
                      : t('quotations.convert.selectSerials')}
                </span>
                {convertSerialPickerItems && (
                        <button
                          type="button"
                          onClick={() => setConvertScanEnabled(v => !v)}
                          title={
                            convertScanEnabled
                              ? t('quotations.convert.scanOnHint')
                              : t('quotations.convert.scanOffHint')
                          }
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold h-control-sm px-2.5 rounded-full border transition-colors ${
                            convertScanEnabled
                              ? 'border-accent-500 bg-accent-500/10 text-foreground'
                              : 'border-border-default text-foreground-muted hover:bg-surface-secondary'
                          }`}
                        >
                          <ScanBarcode className="w-3.5 h-3.5" />
                          {convertScanEnabled ? t('quotations.convert.scanOn') : t('quotations.convert.scanOff')}
                        </button>
                      )}
              </span>
            ) : undefined
          }
        >
          {convertSavedAsDraft ? (
            <>
              <div className="space-y-4">
                <div className="flex items-start gap-3 p-3 rounded-lg bg-orange-500/5 border border-orange-500/40">
                  <AlertCircle className="w-5 h-5 text-orange-500 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-orange-700 dark:text-orange-400">
                      {t('quotations.convert.someOutOfStock')}
                    </p>
                    <p className="text-xs text-orange-600 dark:text-orange-400 mt-0.5">
                      {convertWaits ? t('quotations.convert.waitingNote') : t('quotations.convert.savedNote')}
                    </p>
                  </div>
                </div>
                {convertInsufficientItems.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide mb-2">
                      {t('quotations.convert.itemsNeedingStock')}
                    </p>
                    <ul className="space-y-1">
                      {convertInsufficientItems.map((name, i) => (
                        <li key={i} className="text-sm text-foreground-secondary flex items-center gap-2">
                          <span className="w-1.5 h-1.5 rounded-full bg-orange-400 shrink-0" />
                          {name}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <p className="text-xs text-foreground-muted">
                  {convertWaits ? t('quotations.convert.waitingReplenish') : t('quotations.convert.replenishNote')}
                </p>
              </div>
              <div className="-mx-5 -mb-5 mt-5 flex flex-wrap justify-end gap-2 border-t border-border-default px-5 py-3">
                <button
                  onClick={() => {
                    setShowConvertModal(false)
                    setConvertSavedAsDraft(false)
                  }}
                  className="px-4 h-control text-sm rounded-lg border border-border-default text-foreground hover:bg-surface-secondary transition-colors"
                >
                  {tc('actions.close')}
                </button>
                {convertResultOrderId && (
                  <a
                    href={ap(convertWaits ? `/admin/orders/${convertResultOrderId}` : `/admin/invoices/${convertResultOrderId}/view`)}
                    className="inline-flex h-control items-center whitespace-nowrap px-4 text-sm rounded-lg bg-accent-500 hover:bg-accent-600 text-white font-semibold transition-colors"
                  >
                    {convertWaits ? t('quotations.convert.viewOrder') : t('quotations.convert.viewDraftInvoice')}
                  </a>
                )}
              </div>
            </>
          ) : convertStep === 'assign' && (convertBatchPickerItems || convertSerialPickerItems) ? (
            <>
              <div className="space-y-6 max-md:space-y-4">
                {convertBatchPickerItems && (
                  <>
                    {convertBatchPickerItems && convertSerialPickerItems && (
                      <p className="text-xs font-semibold text-foreground-muted uppercase tracking-wide">
                        {t('quotations.convert.batchProducts')}
                      </p>
                    )}
                    {convertBatchPickerItems.filter(i => !i.already_assigned && i.batches.length === 0).length >
                      0 && (
                      <div className="bg-red-500/5 border border-red-500/40 rounded-lg p-4">
                        <p className="text-sm font-semibold text-red-600 dark:text-red-400 mb-1">
                          {t('quotations.convert.noBatches')}
                        </p>
                        <ul className="text-sm text-red-600 dark:text-red-400 list-disc ms-4 space-y-0.5">
                          {convertBatchPickerItems
                            .filter(i => !i.already_assigned && i.batches.length === 0)
                            .map(i => (
                              <li key={i.order_item_id}>
                                {t('quotations.convert.requiresUnits', { name: `${i.product_name}${i.variant_name ? ` / ${i.variant_name}` : ''}`, count: Number(i.required_qty), shown: i.required_qty })}
                              </li>
                            ))}
                        </ul>
                        <p className="text-xs text-red-500 mt-2">
                          {t('quotations.convert.grnNote')}
                        </p>
                      </div>
                    )}
                    {convertBatchPickerItems
                      .filter(i => !i.already_assigned && i.batches.length > 0)
                      .map(item => {
                        const sel = convertBatchSelections[item.order_item_id] ?? {}
                        const allocated = Object.values(sel).reduce((s, q) => s + q, 0)
                        const isOver = allocated > item.required_qty
                        const isFull = allocated >= item.required_qty
                        function setQty(batchId: string, val: number, maxAvail: number) {
                          setConvertBatchSelections(s => {
                            const prev = { ...(s[item.order_item_id] ?? {}) }
                            if (val <= 0) delete prev[batchId]
                            else prev[batchId] = Math.min(val, maxAvail)
                            return { ...s, [item.order_item_id]: prev }
                          })
                        }
                        function toggleBatch(batchId: string, maxAvail: number) {
                          setConvertBatchSelections(s => {
                            const prev = { ...(s[item.order_item_id] ?? {}) }
                            if (prev[batchId]) {
                              delete prev[batchId]
                            } else {
                              const already = Object.values(prev).reduce((a, b) => a + b, 0)
                              const needed = Math.max(0, item.required_qty - already)
                              prev[batchId] = Math.min(maxAvail, needed > 0 ? needed : item.required_qty)
                            }
                            return { ...s, [item.order_item_id]: prev }
                          })
                        }
                        return (
                          <div key={item.order_item_id}>
                            <div className="flex items-center justify-between gap-2 mb-2">
                              <div className="min-w-0">
                                <p className="font-semibold text-foreground text-sm break-words">
                                  {item.product_name}
                                  {item.variant_name ? ` / ${item.variant_name}` : ''}
                                </p>
                                <p className="text-xs text-foreground-muted">{t('quotations.convert.required', { count: Number(item.required_qty), shown: item.required_qty })}</p>
                              </div>
                              <div
                                className={`shrink-0 text-sm font-semibold px-2 py-0.5 rounded ${isOver ? 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400' : isFull ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'}`}
                              >
                                {allocated} / {item.required_qty}
                              </div>
                            </div>
                            <div className="border border-border-default rounded-lg overflow-hidden overflow-x-auto">
                              <table className="table-stack w-full text-sm">
                                <thead className="bg-surface border-b border-border-default">
                                  <tr>
                                    <th className="px-1.5 py-2 sm:px-3 text-start text-xs text-foreground-muted font-medium w-8"></th>
                                    <th className="px-1.5 py-2 sm:px-3 text-start text-xs text-foreground-muted font-medium">
                                      {t('quotations.convert.lot')}
                                    </th>
                                    <th className="px-1.5 py-2 sm:px-3 text-start text-xs text-foreground-muted font-medium">
                                      {t('quotations.convert.expiry')}
                                    </th>
                                    <th className="px-1.5 py-2 sm:px-3 text-end text-xs text-foreground-muted font-medium">
                                      {t('quotations.convert.available')}
                                    </th>
                                    <th className="px-1.5 py-2 sm:px-3 text-start text-xs text-foreground-muted font-medium">
                                      {t('quotations.convert.take')}
                                    </th>
                                    <th className="hidden sm:table-cell px-1.5 py-2 sm:px-3 text-start text-xs text-foreground-muted font-medium">
                                      {t('quotations.convert.location')}
                                    </th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-border-default">
                                  {item.batches.map((batch, idx) => {
                                    const isChecked = !!sel[batch.id]
                                    const qty = sel[batch.id] ?? 0
                                    return (
                                      <tr
                                        key={batch.id}
                                        className={`transition-colors ${isChecked ? 'bg-accent-500/10' : 'hover:bg-surface cursor-pointer'}`}
                                        onClick={() => toggleBatch(batch.id, batch.quantity_remaining)}
                                      >
                                        <td className="px-1.5 py-2.5 sm:px-3" onClick={e => e.stopPropagation()}>
                                          <input
                                            type="checkbox"
                                            checked={isChecked}
                                            onChange={() => toggleBatch(batch.id, batch.quantity_remaining)}
                                            className="accent-accent-500"
                                          />
                                        </td>
                                        <td data-label={t('quotations.convert.lot')} className="px-1.5 py-2.5 sm:px-3 font-mono text-xs text-foreground">
                                          {batch.lot_number || <span className="text-foreground-muted">—</span>}
                                          {idx === 0 && (
                                            <span className="ms-1.5 text-[10px] bg-accent-500/10 text-accent-600 px-1.5 py-0.5 rounded font-medium">
                                              {/* i18n-ignore */}
                                              FIFO
                                            </span>
                                          )}
                                        </td>
                                        <td data-label={t('quotations.convert.expiry')} className={`px-1.5 py-2.5 sm:px-3 text-xs ${expiryColor(batch.expiry_date)}`}>
                                          {batch.expiry_date ? (
                                            f.date(batch.expiry_date, {
                                              day: 'numeric',
                                              month: 'short',
                                              year: 'numeric',
                                            })
                                          ) : (
                                            <span className="text-foreground-muted">—</span>
                                          )}
                                        </td>
                                        <td data-label={t('quotations.convert.available')} className="px-1.5 py-2.5 sm:px-3 text-end text-xs tabular-nums text-foreground">
                                          {batch.quantity_remaining}
                                          {batch.quantity_remaining < item.required_qty && (
                                            <span className="ms-1 text-orange-500 text-[10px]">{t('quotations.convert.low')}</span>
                                          )}
                                        </td>
                                        <td data-label={t('quotations.convert.take')} className="px-1.5 py-2.5 sm:px-3" onClick={e => e.stopPropagation()}>
                                          {isChecked ? (
                                            <div className="flex items-center gap-1 max-md:justify-end max-md:gap-2">
                                              <button
                                                type="button"
                                                onClick={() => setQty(batch.id, qty - 1, batch.quantity_remaining)}
                                                disabled={qty <= 1}
                                                aria-label={t('lineItems.decrease')}
                                                title={t('lineItems.decrease')}
                                                className="relative hit-44 w-[26px] h-[26px] flex items-center justify-center rounded border border-border-default bg-surface text-foreground hover:bg-surface-elevated disabled:opacity-30 text-xs font-bold transition-colors"
                                              >
                                                ‹
                                              </button>
                                              <input
                                                type="number"
                                                min={1}
                                                max={batch.quantity_remaining}
                                                value={qty}
                                                onChange={e => {
                                                  const v = parseInt(e.target.value)
                                                  if (!isNaN(v)) setQty(batch.id, v, batch.quantity_remaining)
                                                }}
                                                className="field-xs w-12 text-center font-medium text-foreground tabular-nums border border-border-default bg-surface focus:outline-none focus:ring-1 focus:ring-accent-500"
                                              />
                                              <button
                                                type="button"
                                                onClick={() => setQty(batch.id, qty + 1, batch.quantity_remaining)}
                                                disabled={qty >= batch.quantity_remaining}
                                                aria-label={t('lineItems.increase')}
                                                title={t('lineItems.increase')}
                                                className="relative hit-44 w-[26px] h-[26px] flex items-center justify-center rounded border border-border-default bg-surface text-foreground hover:bg-surface-elevated disabled:opacity-30 text-xs font-bold transition-colors"
                                              >
                                                ›
                                              </button>
                                            </div>
                                          ) : (
                                            <span className="text-foreground-muted text-xs">—</span>
                                          )}
                                        </td>
                                        <td data-label={t('quotations.convert.location')} className="hidden sm:table-cell px-1.5 py-2.5 sm:px-3 font-mono text-xs text-foreground-muted">
                                          {batch.location || <span>—</span>}
                                        </td>
                                      </tr>
                                    )
                                  })}
                                </tbody>
                              </table>
                            </div>
                            {isOver && (
                              <p className="text-xs text-orange-600 mt-1">
                                {t('quotations.convert.overAllocated', { allocated, required: item.required_qty })}
                              </p>
                            )}
                          </div>
                        )
                      })}
                  </>
                )}
                {convertSerialPickerItems &&
                  convertSerialPickerItems.filter(i => !i.already_assigned).length > 0 && (
                    <>
                      {convertBatchPickerItems && (
                        <div className="border-t border-border-default pt-4">
                          <p className="text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-4">
                            {t('quotations.convert.serializedProducts')}
                          </p>
                        </div>
                      )}
                      {convertSerialPickerItems
                        .filter(i => !i.already_assigned)
                        .map(item => (
                          <SerialPicker
                            key={item.order_item_id}
                            item={item}
                            selected={convertSerialSelections[item.order_item_id] || new Set()}
                            onChange={next =>
                              setConvertSerialSelections(s => ({ ...s, [item.order_item_id]: next }))
                            }
                            scanEnabled={convertScanEnabled}
                          />
                        ))}
                    </>
                  )}
              </div>
              <div className="-mx-5 -mb-5 mt-5 flex flex-wrap justify-between gap-3 border-t border-border-default px-5 py-3">
                <button
                  onClick={() => setConvertStep('payment')}
                  className="px-4 h-control text-sm font-medium text-foreground border border-border-default rounded-lg hover:bg-surface transition-colors"
                >
                  {t('quotations.convert.back')}
                </button>
                <button
                  onClick={() => {
                    const batchAssignments: BatchAssignment[] = []
                    if (convertBatchPickerItems) {
                      for (const [order_item_id, batchQtys] of Object.entries(convertBatchSelections)) {
                        for (const [batch_id, qty] of Object.entries(batchQtys)) {
                          if (qty > 0) batchAssignments.push({ order_item_id, batch_id, qty })
                        }
                      }
                    }
                    const serialAssignments: SerialAssignment[] = []
                    if (convertSerialPickerItems) {
                      for (const item of convertSerialPickerItems.filter(i => !i.already_assigned)) {
                        for (const sn of convertSerialSelections[item.order_item_id] || []) {
                          serialAssignments.push({ order_item_id: item.order_item_id, serial_number: sn })
                        }
                      }
                    }
                    if (pendingConvertArgs) {
                      const args = pendingConvertArgs
                      setPendingConvertArgs(null)
                      convertToInvoice(
                        args.quoteId,
                        args.paymentMode,
                        args.enableDelivery,
                        batchAssignments.length ? batchAssignments : undefined,
                        serialAssignments.length ? serialAssignments : undefined
                      )
                    }
                  }}
                  disabled={
                    convertBatchPickerItems?.some(i => !i.already_assigned && i.batches.length === 0) ||
                    convertBatchPickerItems
                      ?.filter(i => !i.already_assigned && i.batches.length > 0)
                      .some(item => {
                        const allocated = Object.values(convertBatchSelections[item.order_item_id] ?? {}).reduce(
                          (s, q) => s + q,
                          0
                        )
                        return allocated < item.required_qty || allocated > item.required_qty
                      }) ||
                    convertSerialPickerItems
                      ?.filter(i => !i.already_assigned)
                      .some(
                        item =>
                          (convertSerialSelections[item.order_item_id]?.size ?? 0) !==
                          (item.required_serials ?? item.required_qty)
                      )
                  }
                  className="px-4 h-control text-sm font-medium bg-accent-500 hover:bg-accent-600 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg transition-colors"
                >
                  {t('quotations.convert.confirmConvert')}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="space-y-5 max-md:space-y-4">
                <div>
                  <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide mb-3">
                    {t('quotations.convert.paymentMode')}
                  </p>
                  {convertHasStockIssue && (
                    <div className="mb-3 flex items-start gap-2 p-2.5 rounded-lg bg-orange-500/5 border border-orange-500/40">
                      <AlertCircle className="w-4 h-4 text-orange-500 shrink-0 mt-0.5" />
                      <p className="text-xs text-orange-700 dark:text-orange-400">
                        {t('quotations.convert.insufficientNote')}
                      </p>
                    </div>
                  )}
                  <div className="space-y-2">
                    {convertOptions
                      .filter(
                        opt => !convertHasStockIssue || (opt.value !== 'cash' && opt.value !== 'bank_transfer')
                      )
                      .map(opt => (
                        <label
                          key={opt.value}
                          className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${convertPaymentMode === opt.value ? 'border-accent-500 bg-accent-500/10' : 'border-border-default hover:bg-surface-secondary'}`}
                        >
                          <input
                            type="radio"
                            name="paymentMode"
                            value={opt.value}
                            checked={convertPaymentMode === opt.value}
                            onChange={() => setConvertPaymentMode(opt.value)}
                            className="mt-0.5 accent-accent-500"
                          />
                          <div>
                            <p className="text-sm font-medium text-foreground">{opt.label}</p>
                            <p className="text-xs text-foreground-secondary">{opt.desc}</p>
                          </div>
                        </label>
                      ))}
                  </div>
                </div>
                <div>
                  <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide mb-3">
                    {t('quotations.convert.delivery')}
                  </p>
                  <label className="flex items-start gap-3 p-3 rounded-lg border border-border-default hover:bg-surface-secondary cursor-pointer transition-colors">
                    <input
                      type="checkbox"
                      checked={convertEnableDelivery}
                      onChange={e => setConvertEnableDelivery(e.target.checked)}
                      className="mt-0.5 accent-accent-500"
                    />
                    <div>
                      <p className="text-sm font-medium text-foreground">{t('quotations.convert.enableTracking')}</p>
                      <p className="text-xs text-foreground-secondary">
                        {india ? t('quotations.convert.delhiveryNote') : t('quotations.convert.abroad.trackingNote')}
                      </p>
                    </div>
                  </label>
                </div>
              </div>
              <div className="-mx-5 -mb-5 mt-5 flex flex-wrap justify-end gap-2 border-t border-border-default px-5 py-3">
                <button
                  onClick={() => setShowConvertModal(false)}
                  disabled={convertingInvoice}
                  className="px-4 h-control text-sm rounded-lg border border-border-default text-foreground hover:bg-surface-secondary transition-colors"
                >
                  {tc('actions.cancel')}
                </button>
                <button
                  onClick={() =>
                    convertPendingQuoteId &&
                    convertToInvoice(convertPendingQuoteId, convertPaymentMode, convertEnableDelivery)
                  }
                  disabled={convertingInvoice || !convertPendingQuoteId}
                  className="px-4 h-control text-sm rounded-lg bg-accent-500 hover:bg-accent-600 text-white font-semibold disabled:opacity-50 transition-colors"
                >
                  {convertingInvoice ? t('quotations.convert.converting') : convertPaymentMode === 'upi_qr' ? t('quotations.convert.showQr') : t('quotations.convert.convertArrow')}
                </button>
              </div>
            </>
          )}
        </Dialog>
      </div>
    )
  }

  if (loadingDraft)
    return (
      <div className="space-y-5 max-md:space-y-4">
        <PageHeader back={{ href: ap('/admin/quotations'), label: t('quotations.noun') }} title={t('quotations.single')} />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <LoadingForm footer={false} sections={[{ title: t('quotations.form.quoteDetails'), fields: [t('quotations.form.quoteNumber'), t('quotations.cols.date'), t('quotations.form.notesOptional')], cols: 1 }]} />
          <LoadingForm footer={false} sections={[{ title: t('quotations.form.consigneeTitle'), fields: [t('quotations.form.nameCompany'), t('quotations.form.address'), t('quotations.form.phoneEmail'), india ? 'GSTIN' : t('financial.abroad.taxId')], cols: 1 }]} />
          <LoadingForm footer={false} sections={[{ title: t('quotations.form.buyerTitle'), fields: [], cols: 1 }]} />
        </div>
        <LoadingForm sections={[{ title: t('quotations.form.lineItems'), fields: [t('quotations.form.product'), t('quotations.form.quantity'), t('quotations.form.rate')], cols: 3 }]} />
      </div>
    )

  return (
    <div className="space-y-5 max-md:space-y-4">
      <PageHeader
        back={{ href: ap('/admin/quotations'), label: t('quotations.noun') }}
        title={editId ? quoteNumber : t('quotations.newQuotation')}
        badges={editId ? <StatusBadge status={isFinal ? 'final' : 'draft'} map={QUOTATION_STATUS} /> : undefined}
        description={isFinal ? t('quotations.form.finalisedDescription') : editId ? t('quotations.form.updateDescription') : t('quotations.form.newDescription')}
      />
      {editId && !isFinal && <DraftLockBanner lock={lock} scope="quotations:write" />}

      {isFinal && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-green-500/40 bg-green-500/5 px-4 py-3 text-sm text-foreground">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {convertedOrderId ? (
              <span>{t('quotations.form.convertedBanner')}</span>
            ) : (
              <span>{t('quotations.form.finalisedBanner')}</span>
            )}
          </div>
          {!convertedOrderId && editId && (
            <button
              onClick={() => {
                setConvertPendingQuoteId(editId)
                setConvertPaymentMode('cash')
                setConvertEnableDelivery(false)
                setConvertSavedAsDraft(false)
                setConvertInsufficientItems([])
                const stockIssue = items.some(item => {
                  if (!item.product_id || item.inventory_quantity === null || item.inventory_quantity === undefined)
                    return false
                  const rawQty = parseFloat(String(item.quantity))
                  const factor = parseFloat(String(item.sell_unit_factor))
                  const baseQty = item.sell_unit_dimension === 'count' && factor > 1 ? rawQty * factor : rawQty
                  return parseFloat(String(item.inventory_quantity)) < baseQty
                })
                setConvertHasStockIssue(stockIssue)
                if (stockIssue) setConvertPaymentMode('credit')
                setConvertStep('payment')
                setConvertBatchPickerItems(null)
                setConvertSerialPickerItems(null)
                setShowConvertModal(true)
              }}
              className="control-md shrink-0 whitespace-nowrap bg-accent-500 font-semibold text-white hover:bg-accent-600 disabled:opacity-50"
            >
              {convertingInvoice ? t('quotations.convert.converting') : t('quotations.form.convertCta')}
            </button>
          )}
          {convertedOrderId && (
            <a
              href={ap(`/admin/invoices/${convertedOrderId}/view`)}
              className="control-md shrink-0 whitespace-nowrap border border-green-500/40 font-semibold text-green-700 hover:bg-green-500/10 dark:text-green-400"
            >
              {t('quotations.viewInvoiceArrow')}
            </a>
          )}
        </div>
      )}

      {saveError && (
        <div className="[overflow-wrap:anywhere] rounded-xl border border-red-500/40 bg-red-500/5 px-4 py-3 text-sm text-red-600 dark:text-red-400">
          {saveError}
        </div>
      )}

      <LockedFieldset readOnly={lock.readOnly} className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-3">{t('quotations.form.quoteDetails')}</h2>
          <div className="space-y-3">
            <div>
              <label className={labelCls}>{t('quotations.form.quoteNumber')}</label>
              <input
                value={quoteNumber || t('quotations.form.autoNumber')}
                readOnly
                className={inputCls + ' bg-surface text-foreground-secondary cursor-not-allowed'}
              />
            </div>
            <div>
              <label className={labelCls}>{t('quotations.cols.date')}</label>
              <DatePicker value={quoteDate} onChange={setQuoteDate} disabled={isFinal} />
            </div>
            <div>
              <label className={labelCls}>{t('quotations.form.notesOptional')}</label>
              <textarea
                value={notes}
                onChange={e => setNotes(e.target.value)}
                rows={2}
                disabled={isFinal}
                className={inputCls + ' resize-none'}
                placeholder={t('quotations.form.notesPlaceholder')}
              />
              <GoogleDocsActions
                key={editId ?? 'new'}
                linkKey={editId ? `quotation:${editId}:notes` : null}
                title={`${quoteNumber || 'Quotation'}: notes and terms`}
                value={notes}
                onChange={setNotes}
                disabled={isFinal}
              />
            </div>
          </div>
        </div>

        <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('quotations.form.consigneeTitle')}</h2>
          </div>
          <div ref={custBox} className="relative mb-2">
            <input
              type="text"
              value={custSearch}
              onChange={e => searchCustomers(e.target.value)}
              placeholder={t('quotations.form.searchCustomer')}
              disabled={isFinal}
              className={inputCls}
            />
            <Popover open={showCustDrop && custResults.length > 0} anchor={custBox} placement="bottom-start" sameWidth className="bg-surface-elevated border border-border-default rounded-lg shadow-lg max-h-48 overflow-y-auto">
                {custResults.map(c => (
                  <button
                    key={c.id}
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
          <div className="space-y-2">
            <input
              value={cName}
              onChange={e => setCName(e.target.value)}
              placeholder={t('quotations.form.nameCompany')}
              disabled={isFinal}
              className={inputCls}
            />
            <input
              value={cAddr1}
              onChange={e => setCAddr1(e.target.value)}
              placeholder={t('quotations.form.addressLine1')}
              disabled={isFinal}
              className={inputCls}
            />
            <input
              value={cAddr2}
              onChange={e => setCAddr2(e.target.value)}
              placeholder={t('quotations.form.addressLine2')}
              disabled={isFinal}
              className={inputCls}
            />
            <div className="flex gap-2">
              <input
                value={cCity}
                onChange={e => setCCity(e.target.value)}
                placeholder={t('quotations.cols.city')}
                disabled={isFinal}
                className={inputCls + ' min-w-0'}
              />
              <input
                value={cState}
                onChange={e => setCState(e.target.value)}
                placeholder={statePlaceholder}
                disabled={isFinal}
                className={inputCls + ' min-w-0'}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {india ? (
              <div className="flex min-w-[11rem] flex-1">
                <span className="inline-flex items-center px-3 rounded-s-lg border border-e-0 border-border-secondary bg-surface-secondary text-foreground-secondary text-sm select-none shrink-0">
                  +91
                </span>
                <input
                  type="tel"
                  inputMode="numeric"
                  value={cPhone}
                  onChange={e => setCPhone(indianMobileDigits(e.target.value))}
                  // i18n-ignore
                  placeholder="XXXXXXXXXX"
                  disabled={isFinal}
                  className={inputCls + ' rounded-s-none min-w-0'}
                />
              </div>
              ) : (
                <div className="min-w-[11rem] flex-1">
                  <CountryPhoneInput value={cPhone} onChange={setCPhone} country={phoneCountry} disabled={isFinal} />
                </div>
              )}
              <input
                type="email"
                value={cEmail}
                onChange={e => setCEmail(e.target.value)}
                placeholder={t('quotations.form.emailPlaceholder')}
                disabled={isFinal}
                className={inputCls + ' min-w-[11rem] flex-1'}
              />
            </div>
            <input
              value={cPincode}
              onChange={e => setCPincode(e.target.value)}
              placeholder={pinPlaceholder}
              disabled={isFinal}
              className={inputCls + ' font-mono'}
            />
            <input
              value={cGstin}
              onChange={e => setCGstin(e.target.value.toUpperCase())}
              // i18n-ignore
              placeholder={india ? '00XXXXX0000X0Z0' : t('invoices.form.taxId')}
              disabled={isFinal}
              className={inputCls + ' font-mono'}
            />
          </div>
        </div>

        <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mb-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('quotations.form.buyerTitle')}</h2>
            <Toggle
              checked={buyerSame}
              onChange={setBuyerSame}
              disabled={isFinal}
              label={t('quotations.form.sameAsConsignee')}
              size="sm"
            />
          </div>
          {buyerSame ? (
            <p className="text-foreground-secondary text-xs py-4 text-center">{t('quotations.form.usingSame')}</p>
          ) : (
            <div className="space-y-2">
              <div ref={buyerBox} className="relative">
                <input
                  type="text"
                  value={buyerSearch}
                  onChange={e => searchBuyers(e.target.value)}
                  placeholder={t('quotations.form.searchCustomer')}
                  disabled={isFinal}
                  className={inputCls}
                />
                <Popover open={showBuyerDrop && buyerResults.length > 0} anchor={buyerBox} placement="bottom-start" sameWidth className="bg-surface-elevated border border-border-default rounded-lg shadow-lg max-h-48 overflow-y-auto">
                    {buyerResults.map(c => (
                      <button
                        key={c.id}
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
              <input
                value={bName}
                onChange={e => setBName(e.target.value)}
                placeholder={t('quotations.form.nameCompany')}
                disabled={isFinal}
                className={inputCls}
              />
              <input
                value={bAddr1}
                onChange={e => setBAddr1(e.target.value)}
                placeholder={t('quotations.form.addressLine1')}
                disabled={isFinal}
                className={inputCls}
              />
              <input
                value={bAddr2}
                onChange={e => setBAddr2(e.target.value)}
                placeholder={t('quotations.form.addressLine2')}
                disabled={isFinal}
                className={inputCls}
              />
              <div className="flex gap-2">
                <input
                  value={bCity}
                  onChange={e => setBCity(e.target.value)}
                  placeholder={t('quotations.cols.city')}
                  disabled={isFinal}
                  className={inputCls + ' min-w-0'}
                />
                <input
                  value={bState}
                  onChange={e => setBState(e.target.value)}
                  placeholder={statePlaceholder}
                  disabled={isFinal}
                  className={inputCls + ' min-w-0'}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                {india ? (
                <div className="flex min-w-[11rem] flex-1">
                  <span className="inline-flex items-center px-3 rounded-s-lg border border-e-0 border-border-secondary bg-surface-secondary text-foreground-secondary text-sm select-none shrink-0">
                    +91
                  </span>
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={bPhone}
                    onChange={e => setBPhone(indianMobileDigits(e.target.value))}
                    // i18n-ignore
                    placeholder="XXXXXXXXXX"
                    disabled={isFinal}
                    className={inputCls + ' rounded-s-none min-w-0'}
                  />
                </div>
                ) : (
                  <div className="min-w-[11rem] flex-1">
                    <CountryPhoneInput value={bPhone} onChange={setBPhone} country={phoneCountry} disabled={isFinal} />
                  </div>
                )}
                <input
                  type="email"
                  value={bEmail}
                  onChange={e => setBEmail(e.target.value)}
                  placeholder={t('quotations.form.emailPlaceholder')}
                  disabled={isFinal}
                  className={inputCls + ' min-w-[11rem] flex-1'}
                />
              </div>
              <input
                value={bPincode}
                onChange={e => setBPincode(e.target.value)}
                placeholder={pinPlaceholder}
                disabled={isFinal}
                className={inputCls + ' font-mono'}
              />
              <input
                value={bGstin}
                onChange={e => setBGstin(e.target.value.toUpperCase())}
                // i18n-ignore
                placeholder={india ? '00XXXXX0000X0Z0' : t('invoices.form.taxId')}
                disabled={isFinal}
                className={inputCls + ' font-mono'}
              />
            </div>
          )}
        </div>
      </LockedFieldset>

      <LockedFieldset readOnly={lock.readOnly} className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
        <LineItemsSection
          writeScope="quotations:write"
          taxState={cState}
          storeStateCode={storeStateCode}
          billTo={
            quotationParties({
              consignee_state: cState, consignee_gstin: cGstin, buyer_same: buyerSame, buyer_name: bName, buyer_addr1: bAddr1,
              buyer_city: bCity, buyer_state: bState, buyer_gstin: bGstin,
            }).billTo
          }
          items={isFinal ? items : items}
          onChange={isFinal ? () => {} : setItems}
        />
      </LockedFieldset>

      <FormFooter
        lock={editId && !isFinal ? lock : null}
        onCancel={() => navigateView('list')}
        cancelLabel={tc('actions.back')}
        secondary={
          autoSaveStatus === 'pending' ? (
            <span>{t('quotations.form.unsaved')}</span>
          ) : autoSaveStatus === 'saving' ? (
            <span className="animate-pulse">{t('quotations.form.saving')}</span>
          ) : autoSaveStatus === 'saved' ? (
            <span className="inline-flex items-center gap-1 text-green-700 dark:text-green-400">
              <Check className="h-3 w-3" /> {tc('status.saved')}
            </span>
          ) : undefined
        }
      >
        <FormButton type="button" variant="secondary" icon={Download} onClick={downloadPDF} disabled={downloading || saving}>
          {downloading ? t('quotations.form.generating') : t('quotations.downloadPdf')}
        </FormButton>
        {!isFinal && canWrite && (
          <>
            <FormButton type="button" variant="secondary" icon={FilePen} onClick={() => save('draft')} disabled={saving || lock.readOnly}>
              {saving ? t('quotations.form.saving') : t('quotations.form.saveAsDraft')}
            </FormButton>
            <FormButton type="button" icon={FileCheck} onClick={() => save('final')} disabled={saving || lock.readOnly}>
              {saving ? t('quotations.form.saving') : t('quotations.form.saveFinalize')}
            </FormButton>
          </>
        )}
      </FormFooter>

      <QrPaymentDialog intent={qrIntent} onClose={() => setQrIntent(null)} onDone={qrDone} onNewQr={newQr} />
      <Dialog
        open={showConvertModal}
        onClose={() => !convertingInvoice && (setShowConvertModal(false), setConvertSavedAsDraft(false))}
        zIndex="z-[400]"
        size={convertStep === 'assign' ? 'xl' : 'md'}
        hideClose={convertSavedAsDraft}
        title={convertSavedAsDraft ? (convertWaits ? t('quotations.convert.waitingTitle') : t('quotations.convert.savedTitle')) : convertStep === 'assign' && (convertBatchPickerItems || convertSerialPickerItems) ? t('quotations.convert.assignTitle') : t('quotations.convert.title')}
        description={
          !convertSavedAsDraft && convertStep === 'assign' && (convertBatchPickerItems || convertSerialPickerItems) ? (
            <span className="flex flex-wrap items-center gap-3">
              <span>
                {convertBatchPickerItems && convertSerialPickerItems
                  ? t('quotations.convert.assignBoth')
                  : convertBatchPickerItems
                    ? t('quotations.convert.selectBatches')
                    : t('quotations.convert.selectSerials')}
              </span>
              {convertSerialPickerItems && (
                      <button
                        type="button"
                        onClick={() => setConvertScanEnabled(v => !v)}
                        title={
                          convertScanEnabled
                            ? t('quotations.convert.scanOnHint')
                            : t('quotations.convert.scanOffHint')
                        }
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold h-control-sm px-2.5 rounded-full border transition-colors ${
                          convertScanEnabled
                            ? 'border-accent-500 bg-accent-500/10 text-foreground'
                            : 'border-border-default text-foreground-muted hover:bg-surface-secondary'
                        }`}
                      >
                        <ScanBarcode className="w-3.5 h-3.5" />
                        {convertScanEnabled ? t('quotations.convert.scanOn') : t('quotations.convert.scanOff')}
                      </button>
                    )}
            </span>
          ) : undefined
        }
      >
        {convertSavedAsDraft ? (
          <>
            <div className="space-y-4">
              <div className="flex items-start gap-3 p-3 rounded-lg bg-orange-500/5 border border-orange-500/40">
                <AlertCircle className="w-5 h-5 text-orange-500 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-orange-700 dark:text-orange-400">
                    {t('quotations.convert.someOutOfStock')}
                  </p>
                  <p className="text-xs text-orange-600 dark:text-orange-400 mt-0.5">
                    {convertWaits ? t('quotations.convert.waitingNote') : t('quotations.convert.savedNote')}
                  </p>
                </div>
              </div>
              {convertInsufficientItems.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide mb-2">
                    {t('quotations.convert.itemsNeedingStock')}
                  </p>
                  <ul className="space-y-1">
                    {convertInsufficientItems.map((name, i) => (
                      <li key={i} className="text-sm text-foreground-secondary flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-orange-400 shrink-0" />
                        {name}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="text-xs text-foreground-muted">
                {convertWaits ? t('quotations.convert.waitingReplenish') : t('quotations.convert.replenishNote')}
              </p>
            </div>
            <div className="-mx-5 -mb-5 mt-5 flex flex-wrap justify-end gap-2 border-t border-border-default px-5 py-3">
              <button
                onClick={() => {
                  setShowConvertModal(false)
                  setConvertSavedAsDraft(false)
                }}
                className="px-4 h-control text-sm rounded-lg border border-border-default text-foreground hover:bg-surface-secondary transition-colors"
              >
                {tc('actions.close')}
              </button>
              {convertResultOrderId && (
                <a
                  href={ap(convertWaits ? `/admin/orders/${convertResultOrderId}` : `/admin/invoices/${convertResultOrderId}/view`)}
                  className="inline-flex h-control items-center whitespace-nowrap px-4 text-sm rounded-lg bg-accent-500 hover:bg-accent-600 text-white font-semibold transition-colors"
                >
                  {convertWaits ? t('quotations.convert.viewOrder') : t('quotations.convert.viewDraftInvoice')}
                </a>
              )}
            </div>
          </>
        ) : convertStep === 'assign' && (convertBatchPickerItems || convertSerialPickerItems) ? (
          <>
            <div className="space-y-6 max-md:space-y-4">
              {convertBatchPickerItems && (
                <>
                  {convertBatchPickerItems && convertSerialPickerItems && (
                    <p className="text-xs font-semibold text-foreground-muted uppercase tracking-wide">
                      {t('quotations.convert.batchProducts')}
                    </p>
                  )}
                  {convertBatchPickerItems.filter(i => !i.already_assigned && i.batches.length === 0).length >
                    0 && (
                    <div className="bg-red-500/5 border border-red-500/40 rounded-lg p-4">
                      <p className="text-sm font-semibold text-red-600 dark:text-red-400 mb-1">
                        {t('quotations.convert.noBatches')}
                      </p>
                      <ul className="text-sm text-red-600 dark:text-red-400 list-disc ms-4 space-y-0.5">
                        {convertBatchPickerItems
                          .filter(i => !i.already_assigned && i.batches.length === 0)
                          .map(i => (
                            <li key={i.order_item_id}>
                              {t('quotations.convert.requiresUnits', { name: `${i.product_name}${i.variant_name ? ` / ${i.variant_name}` : ''}`, count: Number(i.required_qty), shown: i.required_qty })}
                            </li>
                          ))}
                      </ul>
                      <p className="text-xs text-red-500 mt-2">
                        {t('quotations.convert.grnNote')}
                      </p>
                    </div>
                  )}
                  {convertBatchPickerItems
                    .filter(i => !i.already_assigned && i.batches.length > 0)
                    .map(item => {
                      const sel = convertBatchSelections[item.order_item_id] ?? {}
                      const allocated = Object.values(sel).reduce((s, q) => s + q, 0)
                      const isOver = allocated > item.required_qty
                      const isFull = allocated >= item.required_qty
                      function setQty2(batchId: string, val: number, maxAvail: number) {
                        setConvertBatchSelections(s => {
                          const prev = { ...(s[item.order_item_id] ?? {}) }
                          if (val <= 0) delete prev[batchId]
                          else prev[batchId] = Math.min(val, maxAvail)
                          return { ...s, [item.order_item_id]: prev }
                        })
                      }
                      function toggleBatch2(batchId: string, maxAvail: number) {
                        setConvertBatchSelections(s => {
                          const prev = { ...(s[item.order_item_id] ?? {}) }
                          if (prev[batchId]) {
                            delete prev[batchId]
                          } else {
                            const already = Object.values(prev).reduce((a, b) => a + b, 0)
                            const needed = Math.max(0, item.required_qty - already)
                            prev[batchId] = Math.min(maxAvail, needed > 0 ? needed : item.required_qty)
                          }
                          return { ...s, [item.order_item_id]: prev }
                        })
                      }
                      return (
                        <div key={item.order_item_id}>
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <div className="min-w-0">
                              <p className="font-semibold text-foreground text-sm break-words">
                                {item.product_name}
                                {item.variant_name ? ` / ${item.variant_name}` : ''}
                              </p>
                              <p className="text-xs text-foreground-muted">{t('quotations.convert.required', { count: Number(item.required_qty), shown: item.required_qty })}</p>
                            </div>
                            <div
                              className={`shrink-0 text-sm font-semibold px-2 py-0.5 rounded ${isOver ? 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400' : isFull ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'}`}
                            >
                              {allocated} / {item.required_qty}
                            </div>
                          </div>
                          <div className="border border-border-default rounded-lg overflow-hidden overflow-x-auto">
                            <table className="table-stack w-full text-sm">
                              <thead className="bg-surface border-b border-border-default">
                                <tr>
                                  <th className="px-1.5 py-2 sm:px-3 text-start text-xs text-foreground-muted font-medium w-8"></th>
                                  <th className="px-1.5 py-2 sm:px-3 text-start text-xs text-foreground-muted font-medium">
                                    {t('quotations.convert.lot')}
                                  </th>
                                  <th className="px-1.5 py-2 sm:px-3 text-start text-xs text-foreground-muted font-medium">
                                    {t('quotations.convert.expiry')}
                                  </th>
                                  <th className="px-1.5 py-2 sm:px-3 text-end text-xs text-foreground-muted font-medium">
                                    {t('quotations.convert.available')}
                                  </th>
                                  <th className="px-1.5 py-2 sm:px-3 text-start text-xs text-foreground-muted font-medium">
                                    {t('quotations.convert.take')}
                                  </th>
                                  <th className="hidden sm:table-cell px-1.5 py-2 sm:px-3 text-start text-xs text-foreground-muted font-medium">
                                    {t('quotations.convert.location')}
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border-default">
                                {item.batches.map((batch, idx) => {
                                  const isChecked = !!sel[batch.id]
                                  const qty = sel[batch.id] ?? 0
                                  return (
                                    <tr
                                      key={batch.id}
                                      className={`transition-colors ${isChecked ? 'bg-accent-500/10' : 'hover:bg-surface cursor-pointer'}`}
                                      onClick={() => toggleBatch2(batch.id, batch.quantity_remaining)}
                                    >
                                      <td className="px-1.5 py-2.5 sm:px-3" onClick={e => e.stopPropagation()}>
                                        <input
                                          type="checkbox"
                                          checked={isChecked}
                                          onChange={() => toggleBatch2(batch.id, batch.quantity_remaining)}
                                          className="accent-accent-500"
                                        />
                                      </td>
                                      <td data-label={t('quotations.convert.lot')} className="px-1.5 py-2.5 sm:px-3 font-mono text-xs text-foreground">
                                        {batch.lot_number || <span className="text-foreground-muted">—</span>}
                                        {idx === 0 && (
                                          <span className="ms-1.5 text-[10px] bg-accent-500/10 text-accent-600 px-1.5 py-0.5 rounded font-medium">
                                            {/* i18n-ignore */}
                                            FIFO
                                          </span>
                                        )}
                                      </td>
                                      <td data-label={t('quotations.convert.expiry')} className={`px-1.5 py-2.5 sm:px-3 text-xs ${expiryColor(batch.expiry_date)}`}>
                                        {batch.expiry_date ? (
                                          f.date(batch.expiry_date, {
                                            day: 'numeric',
                                            month: 'short',
                                            year: 'numeric',
                                          })
                                        ) : (
                                          <span className="text-foreground-muted">—</span>
                                        )}
                                      </td>
                                      <td data-label={t('quotations.convert.available')} className="px-1.5 py-2.5 sm:px-3 text-end text-xs tabular-nums text-foreground">
                                        {batch.quantity_remaining}
                                        {batch.quantity_remaining < item.required_qty && (
                                          <span className="ms-1 text-orange-500 text-[10px]">{t('quotations.convert.low')}</span>
                                        )}
                                      </td>
                                      <td data-label={t('quotations.convert.take')} className="px-1.5 py-2.5 sm:px-3" onClick={e => e.stopPropagation()}>
                                        {isChecked ? (
                                          <div className="flex items-center gap-1 max-md:justify-end max-md:gap-2">
                                            <button
                                              type="button"
                                              onClick={() => setQty2(batch.id, qty - 1, batch.quantity_remaining)}
                                              disabled={qty <= 1}
                                              aria-label={t('lineItems.decrease')}
                                              title={t('lineItems.decrease')}
                                              className="relative hit-44 w-[26px] h-[26px] flex items-center justify-center rounded border border-border-default bg-surface text-foreground hover:bg-surface-elevated disabled:opacity-30 text-xs font-bold transition-colors"
                                            >
                                              ‹
                                            </button>
                                            <input
                                              type="number"
                                              min={1}
                                              max={batch.quantity_remaining}
                                              value={qty}
                                              onChange={e => {
                                                const v = parseInt(e.target.value)
                                                if (!isNaN(v)) setQty2(batch.id, v, batch.quantity_remaining)
                                              }}
                                              className="field-xs w-12 text-center font-medium text-foreground tabular-nums border border-border-default bg-surface focus:outline-none focus:ring-1 focus:ring-accent-500"
                                            />
                                            <button
                                              type="button"
                                              onClick={() => setQty2(batch.id, qty + 1, batch.quantity_remaining)}
                                              disabled={qty >= batch.quantity_remaining}
                                              aria-label={t('lineItems.increase')}
                                              title={t('lineItems.increase')}
                                              className="relative hit-44 w-[26px] h-[26px] flex items-center justify-center rounded border border-border-default bg-surface text-foreground hover:bg-surface-elevated disabled:opacity-30 text-xs font-bold transition-colors"
                                            >
                                              ›
                                            </button>
                                          </div>
                                        ) : (
                                          <span className="text-foreground-muted text-xs">—</span>
                                        )}
                                      </td>
                                      <td data-label={t('quotations.convert.location')} className="hidden sm:table-cell px-1.5 py-2.5 sm:px-3 font-mono text-xs text-foreground-muted">
                                        {batch.location || <span>—</span>}
                                      </td>
                                    </tr>
                                  )
                                })}
                              </tbody>
                            </table>
                          </div>
                          {isOver && (
                            <p className="text-xs text-orange-600 mt-1">
                              {t('quotations.convert.overAllocated', { allocated, required: item.required_qty })}
                            </p>
                          )}
                        </div>
                      )
                    })}
                </>
              )}
              {convertSerialPickerItems && convertSerialPickerItems.filter(i => !i.already_assigned).length > 0 && (
                <>
                  {convertBatchPickerItems && (
                    <div className="border-t border-border-default pt-4">
                      <p className="text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-4">
                        {t('quotations.convert.serializedProducts')}
                      </p>
                    </div>
                  )}
                  {convertSerialPickerItems
                    .filter(i => !i.already_assigned)
                    .map(item => (
                      <SerialPicker
                        key={item.order_item_id}
                        item={item}
                        selected={convertSerialSelections[item.order_item_id] || new Set()}
                        onChange={next => setConvertSerialSelections(s => ({ ...s, [item.order_item_id]: next }))}
                        scanEnabled={convertScanEnabled}
                      />
                    ))}
                </>
              )}
            </div>
            <div className="-mx-5 -mb-5 mt-5 flex flex-wrap justify-between gap-3 border-t border-border-default px-5 py-3">
              <button
                onClick={() => setConvertStep('payment')}
                className="px-4 h-control text-sm font-medium text-foreground border border-border-default rounded-lg hover:bg-surface transition-colors"
              >
                {t('quotations.convert.back')}
              </button>
              <button
                onClick={() => {
                  const batchAssignments: BatchAssignment[] = []
                  if (convertBatchPickerItems) {
                    for (const [order_item_id, batchQtys] of Object.entries(convertBatchSelections)) {
                      for (const [batch_id, qty] of Object.entries(batchQtys)) {
                        if (qty > 0) batchAssignments.push({ order_item_id, batch_id, qty })
                      }
                    }
                  }
                  const serialAssignments: SerialAssignment[] = []
                  if (convertSerialPickerItems) {
                    for (const item of convertSerialPickerItems.filter(i => !i.already_assigned)) {
                      for (const sn of convertSerialSelections[item.order_item_id] || []) {
                        serialAssignments.push({ order_item_id: item.order_item_id, serial_number: sn })
                      }
                    }
                  }
                  if (pendingConvertArgs) {
                    const args = pendingConvertArgs
                    setPendingConvertArgs(null)
                    convertToInvoice(
                      args.quoteId,
                      args.paymentMode,
                      args.enableDelivery,
                      batchAssignments.length ? batchAssignments : undefined,
                      serialAssignments.length ? serialAssignments : undefined
                    )
                  }
                }}
                disabled={
                  convertBatchPickerItems?.some(i => !i.already_assigned && i.batches.length === 0) ||
                  convertBatchPickerItems
                    ?.filter(i => !i.already_assigned && i.batches.length > 0)
                    .some(item => {
                      const allocated = Object.values(convertBatchSelections[item.order_item_id] ?? {}).reduce(
                        (s, q) => s + q,
                        0
                      )
                      return allocated < item.required_qty || allocated > item.required_qty
                    }) ||
                  convertSerialPickerItems
                    ?.filter(i => !i.already_assigned)
                    .some(
                      item =>
                        (convertSerialSelections[item.order_item_id]?.size ?? 0) !==
                        (item.required_serials ?? item.required_qty)
                    )
                }
                className="px-4 h-control text-sm font-medium bg-accent-500 hover:bg-accent-600 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg transition-colors"
              >
                {t('quotations.convert.confirmConvert')}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="space-y-5 max-md:space-y-4">
              <div>
                <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide mb-3">
                  {t('quotations.convert.paymentMode')}
                </p>
                {convertHasStockIssue && (
                  <div className="mb-3 flex items-start gap-2 p-2.5 rounded-lg bg-orange-500/5 border border-orange-500/40">
                    <AlertCircle className="w-4 h-4 text-orange-500 shrink-0 mt-0.5" />
                    <p className="text-xs text-orange-700 dark:text-orange-400">
                      {t('quotations.convert.insufficientNote')}
                    </p>
                  </div>
                )}
                <div className="space-y-2">
                  {convertOptions
                    .filter(opt => !convertHasStockIssue || (opt.value !== 'cash' && opt.value !== 'bank_transfer'))
                    .map(opt => (
                      <label
                        key={opt.value}
                        className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${convertPaymentMode === opt.value ? 'border-accent-500 bg-accent-500/10' : 'border-border-default hover:bg-surface-secondary'}`}
                      >
                        <input
                          type="radio"
                          name="paymentMode"
                          value={opt.value}
                          checked={convertPaymentMode === opt.value}
                          onChange={() => setConvertPaymentMode(opt.value)}
                          className="mt-0.5 accent-accent-500"
                        />
                        <div>
                          <p className="text-sm font-medium text-foreground">{opt.label}</p>
                          <p className="text-xs text-foreground-secondary">{opt.desc}</p>
                        </div>
                      </label>
                    ))}
                </div>
              </div>
              <div>
                <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide mb-3">
                  {t('quotations.convert.delivery')}
                </p>
                <label className="flex items-start gap-3 p-3 rounded-lg border border-border-default hover:bg-surface-secondary cursor-pointer transition-colors">
                  <input
                    type="checkbox"
                    checked={convertEnableDelivery}
                    onChange={e => setConvertEnableDelivery(e.target.checked)}
                    className="mt-0.5 accent-accent-500"
                  />
                  <div>
                    <p className="text-sm font-medium text-foreground">{t('quotations.convert.enableTracking')}</p>
                    <p className="text-xs text-foreground-secondary">
                      {india ? t('quotations.convert.delhiveryNote') : t('quotations.convert.abroad.trackingNote')}
                    </p>
                  </div>
                </label>
              </div>
            </div>
            <div className="-mx-5 -mb-5 mt-5 flex flex-wrap justify-end gap-2 border-t border-border-default px-5 py-3">
              <button
                onClick={() => setShowConvertModal(false)}
                disabled={convertingInvoice}
                className="px-4 h-control text-sm rounded-lg border border-border-default text-foreground hover:bg-surface-secondary transition-colors"
              >
                {tc('actions.cancel')}
              </button>
              <button
                onClick={() =>
                  convertPendingQuoteId &&
                  convertToInvoice(convertPendingQuoteId, convertPaymentMode, convertEnableDelivery)
                }
                disabled={convertingInvoice || !convertPendingQuoteId}
                className="px-4 h-control text-sm rounded-lg bg-accent-500 hover:bg-accent-600 text-white font-semibold disabled:opacity-50 transition-colors"
              >
                {convertingInvoice ? t('quotations.convert.converting') : convertPaymentMode === 'upi_qr' ? t('quotations.convert.showQr') : t('quotations.convert.convertArrow')}
              </button>
            </div>
          </>
        )}
      </Dialog>
    </div>
  )
}

function QuotationDetailModal({ q: maybe, onClose }: { q: Quotation | null; onClose: () => void }) {
  const t = useTranslations('admin.commerce')
  const f = useStoreFormatters()
  const india = useStoreIsIndia()
  const region = useStoreConfig().region
  const currency = region?.currency
  const cur = (v: number | string) => moneyText(Number(v), currency, fmt2(v))
  if (!maybe) return <Dialog open={false} onClose={onClose} title="" />
  const q = maybe
  const place = (line1: string | null, line2: string | null, city: string | null, state: string | null, pincode?: string | null) =>
    india || !region ? [line1, line2, city, state, pincode].filter(Boolean).join(', ') : addressInOneLine({ line1, line2, city, state, postal_code: pincode }, region.country)
  const shipTo = place(q.consignee_addr1, q.consignee_addr2, q.consignee_city, q.consignee_state, q.consignee_pincode)
  const billTo = place(q.buyer_addr1, q.buyer_addr2, q.buyer_city, q.buyer_state, india ? null : q.buyer_pincode)
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      zIndex="z-[300]"
      footer={
        <>
          <a href={`/api/admin/quotations/${q.id}/pdf`} target="_blank" rel="noopener noreferrer" className="control-md whitespace-nowrap border border-border-default font-medium text-foreground hover:bg-surface-secondary">
            <Download className="h-4 w-4" />
            {t('quotations.downloadPdf')}
          </a>
          <a href={ap(`/admin/quotations/${q.id}/view`)} className="control-md whitespace-nowrap bg-accent-500 font-medium text-white hover:bg-accent-600">
            <Eye className="h-4 w-4" />
            {t('quotations.list.viewDetail')}
          </a>
        </>
      }
      title={
        <a href={ap(`/admin/quotations/${q.id}/view`)} className="font-mono hover:text-accent-500 hover:underline">
          {q.quote_number}
        </a>
      }
      description={
        <span className="inline-flex items-center gap-2">
          {f.date(q.quote_date, { day: 'numeric', month: 'short', year: 'numeric' })}
          <StatusBadge status={q.status} map={QUOTATION_STATUS} />
        </span>
      }
    >
        <div className="space-y-5 max-md:space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <p className="text-xs text-foreground-muted uppercase tracking-wide mb-1.5">{t('quotations.cols.consignee')}</p>
              <p className="text-sm font-semibold text-foreground">{q.consignee_name}</p>
              {q.consignee_phone && <p className="text-xs text-foreground-secondary mt-0.5"><Ltr>{q.consignee_phone}</Ltr></p>}
              {q.consignee_email && <p className="text-xs text-foreground-secondary mt-0.5 break-words"><Ltr>{q.consignee_email}</Ltr></p>}
              {shipTo && <p className="text-xs text-foreground-secondary mt-0.5"><bdi>{shipTo}</bdi></p>}
              {q.consignee_gstin && (
                <p className="text-xs text-foreground-secondary font-mono mt-0.5"><Ltr>{q.consignee_gstin}</Ltr></p>
              )}
            </div>
            {!q.buyer_same && q.buyer_name && (
              <div>
                <p className="text-xs text-foreground-muted uppercase tracking-wide mb-1.5">{t('quotations.form.buyer')}</p>
                <p className="text-sm font-semibold text-foreground">{q.buyer_name}</p>
                {billTo && <p className="text-xs text-foreground-secondary mt-0.5"><bdi>{billTo}</bdi></p>}
                {q.buyer_gstin && <p className="text-xs text-foreground-secondary font-mono mt-0.5"><Ltr>{q.buyer_gstin}</Ltr></p>}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-surface-secondary tabular-nums">
            <div>
              <p className="text-xs text-foreground-muted">{t('quotations.subtotal')}</p>
              <p className="text-sm font-semibold text-foreground">{cur(q.subtotal || 0)}</p>
            </div>
            {india && (
              <div>
                {/* i18n-ignore */}
                <p className="text-xs text-foreground-muted">{Number(q.igst_amount) > 0 ? 'IGST' : 'CGST + SGST'}</p>
                <p className="text-sm font-semibold text-foreground">
                  {Number(q.igst_amount) > 0
                    ? cur(q.igst_amount!)
                    : Number(q.cgst_amount) > 0 || Number(q.sgst_amount) > 0
                      ? `${cur(q.cgst_amount)} + ${cur(q.sgst_amount)}`
                      : '—'}
                </p>
              </div>
            )}
            <div className="col-span-2 sm:col-span-1">
              <p className="text-xs text-foreground-muted">{t('quotations.cols.total')}</p>
              <p className="text-sm font-bold text-foreground">{cur(q.total_amount)}</p>
            </div>
          </div>

          {q.converted_order_id && (
            <div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-blue-500/5 border border-blue-500/40">
              <span className="text-xs font-medium text-blue-700 dark:text-blue-400">{t('quotations.converted')}</span>
              <a
                href={ap(`/admin/invoices/${q.converted_order_id}/view`)}
                className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline"
              >
                {t('quotations.viewInvoiceArrow')}
              </a>
            </div>
          )}
        </div>
    </Dialog>
  )
}
