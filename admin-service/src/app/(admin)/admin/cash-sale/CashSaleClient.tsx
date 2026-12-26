'use client'

import QrPaymentDialog, { createQrIntent, type QrIntent, type QrResult } from '@/components/admin/payments/QrPaymentDialog'
import { useState, useEffect, useCallback, useRef } from 'react'
import { productLabel, variantLabel } from '@/lib/catalog/product-label'
import { round2 } from '@/lib/catalog/gst'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { useToast } from '@/contexts/ToastContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { moneyText } from '@/lib/orders/store-money'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { ArrowLeft, FileText, ExternalLink, Plus, X } from 'lucide-react'
import { Badge, Dialog, EmptyState, Field, Fields, InfiniteFooter, ListBusy, ListFilters, SortTh, badgeCls, fetchJson, useActionToast, useFilterQuery, useInfiniteList, useListSort, type SortCol, type StatusMap } from '@/components/admin/kit'
import { TabAction, TabActionsPortal } from '@/components/admin/channels/ui'
import { TaxRows, type CheckoutTax } from '@/components/shared/CheckoutTax'
import { orderTax } from '@/lib/shared/order-tax'
import LineItemsSection, { newLineItem, fetchSeedLineItem, isBlankLine, validateDraftLines, type LineItem } from '@/components/admin/LineItemsSection'
import { useDraftLock } from '@/hooks/useDraftLock'
import { useAutosaveDraft } from '@/hooks/useAutosaveDraft'
import { DraftLockBanner, LockedFieldset } from '@/components/admin/kit/draft-lock'
import { assertDraftResponse, lockHeaders } from '@/lib/client/draft-lock-client'
import AutosaveStatusPill from '@/components/admin/AutosaveStatusPill'
import HoverCard from '@/components/ui/HoverCard'
import RowActions from '@/components/admin/RowActions'
import { MobileSort } from '@/components/admin/kit/list-sort'
import { ap } from '@/lib/shared/admin-path'
import BatchPickerModal, { type BatchPickerItem } from '@/components/admin/BatchPickerModal'
import SerialEntryModal, {
  type SerialItem,
  type SerialAssignment,
  SerialPicker,
} from '@/components/admin/SerialEntryModal'
import CashSaleMobileList from './_components/CashSaleMobileList'
import { CASH_SALE_ALIASES, CASH_SALE_FIELDS, CASH_SALE_SEARCH } from '@/lib/filters/fields/cash-sale'
import { LoadingTable } from '@/components/admin/kit/skeleton'
import { useExportRows } from '@/components/admin/export/export-rows'
import Ltr from '@/components/ui/Ltr'

interface CashSale {
  id: string
  order_number: string
  invoice_number: string | null
  invoice_date: string
  customer_name: string
  total_amount: string
  taxable_amount: string
  cgst_amount: string
  sgst_amount: string
  igst_amount: string
  payment_status: string
  status: string
  notes: string | null
  pdf_url: string | null
}

interface Receipt {
  invoiceNumber: string | null
  saleId: string
  invoiceUrl: string | null
  items: LineItem[]
  /** Each line after its discount as the server saved it; null from a server that does not say. */
  lineTotals: number[] | null
  paymentMode: string
  notes: string
  subtotal: number
  tax: number
  total: number
  storeTax: CheckoutTax | null
}

export type View = 'list' | 'new' | 'receipt'

// Cash-sale payment_status values; full kit badge classes so callers add nothing.
const CASH_PAYMENT_STATUS: StatusMap = {
  paid: { label: 'Paid', tone: 'green' },
  unpaid: { label: 'Unpaid', tone: 'amber' },
  refunded: { label: 'Refunded', tone: 'muted' },
  cancelled: { label: 'Cancelled', tone: 'red' },
}
const PAYMENT_COLORS: Record<string, string> = Object.fromEntries(Object.entries(CASH_PAYMENT_STATUS).map(([k, v]) => [k, badgeCls(v.tone)]))
const payCls = (s: string) => PAYMENT_COLORS[s] || badgeCls('muted')

const inputCls =
  'field-md w-full border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent'
const labelCls = 'block text-xs font-medium text-foreground-secondary mb-1'

function fmt(n: number) {
  return formatNumber(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

// A typed 0 stays 0 and an empty rate reads 18. Under any regime but Indian GST every rate reads 0, as on the server.
function lineRate(v: string | number | null | undefined, takesGst = true): number {
  if (!takesGst) return 0
  return v === '' || v == null ? 18 : parseFloat(String(v)) || 0
}

function calcTotals(items: LineItem[], takesGst = true) {
  let subtotal = 0
  let totalTax = 0
  items.forEach(it => {
    const unitPrice = parseFloat(String(it.unit_price || 0))
    const rawQty = parseFloat(String(it.quantity || 0))
    const gstRate = lineRate(it.gst_rate, takesGst)
    const discPct = parseFloat(String(it.discount_pct || 0))
    const factor = it.sell_unit_dimension === 'count' && it.sell_unit_factor > 1 ? it.sell_unit_factor : 1
    const effectiveQty = rawQty * factor
    const mrpEx = unitPrice / (1 + gstRate / 100)
    const lineEx = effectiveQty * mrpEx * (1 - discPct / 100)
    const lineTax = (lineEx * gstRate) / 100
    subtotal += lineEx + lineTax
    totalTax += lineTax
  })
  return { subtotal: round2(subtotal), tax: round2(totalTax) }
}

// A line after `discount` per cent, its own unless given, tax included, as calcTotals adds it up.
function lineAmount(it: LineItem, discount = parseFloat(String(it.discount_pct || 0))): number {
  const factor = it.sell_unit_dimension === 'count' && it.sell_unit_factor > 1 ? it.sell_unit_factor : 1
  return round2(parseFloat(String(it.quantity || 0)) * factor * parseFloat(String(it.unit_price || 0)) * (1 - discount / 100))
}

// One rate on every line names it; a sale with several says GST alone.
function gstLabel(items: LineItem[]): string {
  const rates = [...new Set(items.map(it => lineRate(it.gst_rate)))]
  return rates.length === 1 ? `GST (${rates[0]}%)` : 'GST'
}

// onViewChange lets the tabs wrapper drop the page title and tabs while a sale / receipt is open.
export default function CashSaleClient({ onViewChange }: { onViewChange?: (v: View) => void } = {}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  const fmtDate = (s: string) => (s ? f.date(s) : '')
  // HSN and the GST lines are India's; amounts in the store's currency, India keeping its rupee text.
  const india = useStoreIsIndia()
  const region = useStoreConfig().region
  const takesGst = (region?.taxRegime ?? 'in_gst') === 'in_gst'
  const cur = (n: number) => moneyText(n, region?.currency, fmt(n))
  const sortCols: SortCol[] = [
    { key: 'invoice_number', label: t('cashSale.columns.receiptNo') },
    { key: 'invoice_date', label: t('cashSale.columns.date'), type: 'date' },
    { key: 'customer_name', label: t('cashSale.columns.customer') },
    { key: 'total_amount', label: t('cashSale.columns.amount'), type: 'number' },
    { key: 'payment_status', label: t('cashSale.columns.payment') },
  ]
  // Abroad: cash, or card on the shop's own terminal (we don't process it); UPI and its QR are India's.
  const paymentModes = india
    ? [
        { value: 'cash', label: t('cashSale.modes.cash') },
        { value: 'upi', label: 'UPI' },
        { value: 'upi_qr', label: t('cashSale.modes.upiQr') },
      ]
    : [
        { value: 'cash', label: t('cashSale.modes.cash') },
        { value: 'card', label: t('cashSale.modes.card') },
      ]
  // i18n-keys: admin.commerce.cashSale.paymentStatus.*
  const statusWord = (s: string) => (CASH_PAYMENT_STATUS[s] ? t(`cashSale.paymentStatus.${s}`) : s)
  const modeWord = (m: string) =>
    m === 'cash' ? t('cashSale.receiptModes.cash') : m === 'upi' ? t('cashSale.receiptModes.upi') : m === 'upi_qr' ? t('cashSale.receiptModes.upiQr') : m === 'card' ? t('cashSale.receiptModes.card') : m.replace(/_/g, ' ')
  const { showToast } = useToast()
  const confirm = useConfirm()
  const canWrite = useCanWrite('invoices')
  const searchParams = useSearchParams()
  const router = useRouter()
  const [view, setView] = useState<View>('list')
  useEffect(() => {
    onViewChange?.(view)
  }, [view, onViewChange])

  const [selectedSale, setSelectedSale] = useState<CashSale | null>(null)
  const [cancellingId, setCancellingId] = useState<string | null>(null)
  // The list filters and sort live in the URL (from / to are the bill date).
  const filters = useFilterQuery(CASH_SALE_FIELDS, { aliases: CASH_SALE_ALIASES })
  const { sort, dir } = useListSort()

  const [paymentMode, setPaymentMode] = useState('cash')
  const [notes, setNotes] = useState('')
  const [items, setItems] = useState<LineItem[]>([newLineItem(india)])

  useEffect(() => {
    const pid = searchParams.get('product')
    if (!pid) return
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
  const [submitting, setSubmitting] = useState(false)
  const [qrIntent, setQrIntent] = useState<QrIntent | null>(null)
  const actionToast = useActionToast()
  // Validation and submit failures are toasts; '' clears nothing.
  const setFormError = (m: string) => m && actionToast.error(m)
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  // The tax of a store abroad on the lines being typed; none in India.
  const [storeTax, setStoreTax] = useState<CheckoutTax | null>(null)

  // Batch/serial assignment for perishable and serialized products
  const [batchPickerItem, setBatchPickerItem] = useState<BatchPickerItem | null>(null)
  const [batchAssignments, setBatchAssignments] = useState<Record<string, { batch_id: string; qty: number }[]>>({})
  const [assignedBatchLabels, setAssignedBatchLabels] = useState<Record<string, string>>({})
  const [serialAssignments, setSerialAssignments] = useState<SerialAssignment[]>([])
  const [serialPickerItems, setSerialPickerItems] = useState<SerialItem[] | null>(null)
  const [inlineSerialItems, setInlineSerialItems] = useState<Record<string, SerialItem>>({})

  // Prune serial assignments whose line was removed or whose product was cleared
  // (LineItemsSection doesn't notify on remove/clear). Keeps assignments in lockstep
  // with the current serialized lines so no orphan serial is submitted.
  useEffect(() => {
    const validIds = new Set(items.filter(it => it.product_id && it.serialized).map(it => it.id))
    setSerialAssignments(prev => {
      const next = prev.filter(sa => validIds.has(sa.order_item_id))
      return next.length === prev.length ? prev : next
    })
  }, [items])

  // A held bill: parked (no invoice number, no stock change) until Complete Sale.
  const [heldId, setHeldId] = useState<string | null>(null)
  const heldIdRef = useRef<string | null>(null)
  heldIdRef.current = heldId
  const [billLabel, setBillLabel] = useState('')
  const [holding, setHolding] = useState(false)
  // Hydrating writes nothing; completing stops autosave so it can't touch the removed bill.
  const skipSaveRef = useRef(false)
  const completingRef = useRef(false)

  function billBody() {
    return {
      label: billLabel.trim() || null,
      payment_mode: paymentMode as 'cash' | 'upi' | 'upi_qr' | 'card',
      notes: notes || null,
      items: items.filter(it => !isBlankLine(it)),
      assignments: { batches: batchAssignments, batch_labels: assignedBatchLabels, serials: serialAssignments },
      total_estimate: calcTotals(items, takesGst).subtotal + (storeTax?.added ?? 0),
    }
  }

  const lock = useDraftLock({ resourceType: 'cash_sale', resourceId: heldId })
  const autosave = useAutosaveDraft<ReturnType<typeof billBody>>({
    save: async (body, signal) => {
      const id = heldIdRef.current
      if (!id) return
      const res = await fetch(`/api/admin/invoices/cash-sale/drafts/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...lockHeaders('cash_sale', id) },
        credentials: 'include',
        signal,
        body: JSON.stringify(body),
      })
      await assertDraftResponse(res, t('cashSale.errors.saveHeld'))
    },
    enabled: () => !!heldIdRef.current && !completingRef.current && !lock.readOnly,
    onLocked: (_err, unsaved) => lock.markLocked(unsaved),
  })
  const triggerRef = useRef(autosave.trigger)
  triggerRef.current = autosave.trigger
  useEffect(() => {
    if (!heldId || view !== 'new') return
    if (skipSaveRef.current) {
      skipSaveRef.current = false
      return
    }
    triggerRef.current(billBody())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, paymentMode, notes, billLabel, batchAssignments, assignedBatchLabels, serialAssignments])

  // Resuming claims the bill so other cashiers see it being rung up.
  useEffect(() => {
    if (heldId && lock.loaded && lock.claimable && !lock.isMine) void lock.claim()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heldId, lock.loaded, lock.claimable])

  // ?draft=<id> resumes a held bill with today's stock levels.
  useEffect(() => {
    const id = searchParams.get('draft')
    if (!id || id === heldIdRef.current) return
    let cancelled = false
    ;(async () => {
      const res = await fetch(`/api/admin/invoices/cash-sale/drafts/${id}`, { credentials: 'include' })
      const j = await res.json().catch(() => ({}))
      if (cancelled) return
      if (!res.ok || !j.draft) {
        showToast(j.error || t('cashSale.errors.openHeld'), 'error')
        router.replace(ap('/admin/cash-sale?tab=drafts'))
        return
      }
      const d = j.draft
      const lines: LineItem[] = Array.isArray(d.items) && d.items.length ? d.items : [newLineItem(india)]
      skipSaveRef.current = true
      completingRef.current = false
      setItems(lines)
      setPaymentMode(paymentModes.some(m => m.value === d.payment_mode) ? d.payment_mode : 'cash')
      setNotes(d.notes || '')
      setBillLabel(d.label || '')
      setBatchAssignments(d.assignments?.batches || {})
      setAssignedBatchLabels(d.assignments?.batch_labels || {})
      setSerialAssignments(d.assignments?.serials || [])
      setHeldId(id)
      setView('new')
      const fresh = await Promise.all(
        lines.map(it =>
          it.product_id && !it.sub_variant_id ? fetchSeedLineItem(it.product_id, it.variant_id, india).then(seed => [it.id, seed] as const) : null
        )
      )
      if (cancelled) return
      const stock = new Map(fresh.filter(f => f?.[1]).map(f => [f![0], f![1]!.inventory_quantity]))
      if (stock.size) {
        skipSaveRef.current = true
        setItems(prev => prev.map(it => (stock.has(it.id) ? { ...it, inventory_quantity: stock.get(it.id) ?? it.inventory_quantity } : it)))
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  // Back to the parked pile: unlocked, so any cashier can pick it up.
  async function parkBill(id: string) {
    await fetch(`/api/admin/draft-locks/cash_sale/${id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ action: 'release' }),
    }).catch(() => {})
  }

  function leaveEditor(tab?: 'drafts') {
    resetForm()
    setHeldId(null)
    setBillLabel('')
    setView('list')
    router.replace(ap(`/admin/cash-sale${tab ? `?tab=${tab}` : ''}`), { scroll: false })
  }

  async function holdBill() {
    const body = billBody()
    if (!body.items.length) return setFormError(t('cashSale.errors.emptyHold'))
    const issue = validateDraftLines(items, t)
    if (issue) return setFormError(issue)
    setHolding(true)
    try {
      const id = heldIdRef.current
      const park = !!id && lock.isMine
      if (id) await autosave.flush(body)
      else {
        const res = await fetch('/api/admin/invoices/cash-sale/drafts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(body),
        })
        const j = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(j.error || t('cashSale.errors.hold'))
      }
      showToast(t('cashSale.toast.held'), 'success')
      leaveEditor('drafts')
      if (park) await parkBill(id!)
    } catch (err: any) {
      setFormError(err.message || t('cashSale.errors.hold'))
    } finally {
      setHolding(false)
    }
  }

  async function discardBill() {
    const id = heldIdRef.current
    if (!id) return
    const ok = await confirm({
      title: t('cashSale.discard.title'),
      message: t('cashSale.discard.message'),
      confirmLabel: t('cashSale.discard.confirm'),
      cancelLabel: t('cashSale.discard.keep'),
      variant: 'danger',
    })
    if (!ok) return
    completingRef.current = true
    const res = await fetch(`/api/admin/invoices/cash-sale/drafts/${id}`, { method: 'DELETE', credentials: 'include' })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) {
      completingRef.current = false
      return setFormError(j.error || t('cashSale.discard.failed'))
    }
    showToast(t('cashSale.discard.done'), 'success')
    leaveEditor('drafts')
  }

  async function backFromEditor() {
    const id = heldIdRef.current
    if (!id) {
      resetForm()
      setView('list')
      return
    }
    const park = !lock.readOnly && lock.isMine
    if (!lock.readOnly) {
      try {
        await autosave.flush(billBody())
      } catch {
        /* the held copy keeps its last save */
      }
    }
    leaveEditor('drafts')
    if (park) await parkBill(id)
  }

  // Ordered server-side across all sales via ?sort&dir; 25 per page.
  const list = useInfiniteList<CashSale>({
    key: `${filters}|${sort}|${dir}`,
    pageSize: 25,
    getKey: s => s.id,
    fetchPage: async (p, signal) => {
      const params = new URLSearchParams(filters)
      if (sort) {
        params.set('sort', sort)
        params.set('dir', dir)
      }
      params.set('page', String(p))
      const data = await fetchJson(`/api/admin/cash-sale?${params}`, signal)
      return { rows: data.sales || [], total: data.total || 0 }
    },
  })
  const sales = list.rows
  useExportRows('cash_sale', sales.map(r => String(r.id)))
  const sortedSales = sales
  const loading = list.loading
  const fetchSales = list.reload

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedSale(null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  function resetForm() {
    setPaymentMode('cash')
    setNotes('')
    setItems([newLineItem(india)])
    setFormError('')
    setBatchAssignments({})
    setAssignedBatchLabels({})
    setSerialAssignments([])
    setSerialPickerItems(null)
    setBatchPickerItem(null)
  }

  async function cancelSale(id: string) {
    const ok = await confirm({
      title: t('cashSale.cancel.title'),
      message: t('cashSale.cancel.message'),
      confirmLabel: t('cashSale.cancel.confirm'),
      cancelLabel: t('cashSale.discard.keep'),
      variant: 'danger',
    })
    if (!ok) return
    setCancellingId(id)
    try {
      const res = await fetch(`/api/admin/cash-sale/${id}/detail`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel' }),
      })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || t('cashSale.cancel.failed'), 'error')
        return
      }
      showToast(t('cashSale.cancel.done'), 'success')
      fetchSales()
    } catch {
      showToast(t('cashSale.cancel.failedSale'), 'error')
    } finally {
      setCancellingId(null)
    }
  }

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

  async function handleStockBadgeClick(item: LineItem) {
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
      // Pre-fill any serials already assigned to this line (e.g. auto-recorded from
      // a scan) so the modal only asks for the delta.
      const pre = serialAssignments.filter(sa => sa.order_item_id === item.id).map(sa => sa.serial_number)
      setSerialPickerItems(
        data.serialized_items.map((si: SerialItem) => (si.order_item_id === item.id ? { ...si, preassigned: pre } : si))
      )
    } else if (data.items?.length > 0) {
      setBatchPickerItem(data.items[0])
    }
  }

  // A serialized unit was added via a serial scan → auto-record it as this line's
  // assignment (so it doesn't re-prompt). Dedupe GLOBALLY by serial_number — a
  // physical unit can't belong to two lines.
  function handleSerialScanned(lineId: string, serial: { serial_number: string }) {
    setSerialAssignments(prev =>
      prev.some(sa => sa.serial_number === serial.serial_number)
        ? prev
        : [...prev, { order_item_id: lineId, serial_number: serial.serial_number }]
    )
  }

  // Quantity dropped below the assigned-serial count → trim the extra (tail)
  // assignments for that line so it doesn't over-assign.
  function handleQuantityReduced(lineId: string, keep: number) {
    setSerialAssignments(prev => {
      const forLine = prev.filter(sa => sa.order_item_id === lineId)
      if (forLine.length <= keep) return prev
      const trimmed = new Set(forLine.slice(keep).map(sa => sa.serial_number))
      return prev.filter(sa => !(sa.order_item_id === lineId && trimmed.has(sa.serial_number)))
    })
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (items.some(it => !it.product_name.trim() || !it.unit_price)) {
      setFormError(t('cashSale.errors.nameAndPrice'))
      return
    }
    // Serialized lines need assignments. The exact count is base/qty_step, which
    // this form does not carry — the picker sets it and the server enforces it.
    const missingSerial = items.find(
      it => it.product_id && it.serialized && serialAssignments.filter(sa => sa.order_item_id === it.id).length === 0
    )
    if (missingSerial) {
      setFormError(t('cashSale.errors.serialRequired', { name: productLabel(missingSerial) }))
      return
    }
    // Validate perishable items have batch assignments
    const missingBatch = items.find(
      it => it.product_id && it.perishable && !it.serialized && !batchAssignments[it.id]?.length
    )
    if (missingBatch) {
      setFormError(t('cashSale.errors.batchRequired', { name: productLabel(missingBatch) }))
      return
    }
    const overstock = items.find(
      it => it.inventory_quantity !== null && Number(it.quantity) * (it.sell_unit_factor || 1) > it.inventory_quantity
    )
    if (overstock) {
      setFormError(
        t('cashSale.errors.insufficientStock', { name: overstock.product_name, available: String(overstock.inventory_quantity), required: String(overstock.quantity) })
      )
      return
    }
    setFormError('')
    setSubmitting(true)
    const draftId = heldIdRef.current
    try {
      const body = {
        paymentMode,
        notes,
        items: items.map(it => ({
          product_id: it.product_id,
          product_name: it.product_name,
          product_sku: it.product_sku,
          variant_id: it.variant_id,
          sub_variant_id: it.sub_variant_id,
          variant_name: it.variant_name,
          hsn_code: it.hsn_code,
          gst_rate: it.gst_rate,
          quantity: it.quantity,
          buy_unit: it.buy_unit || null,
          unit: it.unit,
          unit_price: Number(it.mrp) > 0 ? Number(it.mrp) : Number(it.unit_price),
          discount_pct: Number(it.discount_pct) || 0,
          temp_id: it.id,
        })),
        batch_assignments: Object.entries(batchAssignments).flatMap(([order_item_id, batches]) =>
          batches.map(b => ({ order_item_id, batch_id: b.batch_id, qty: b.qty }))
        ),
        serial_assignments: serialAssignments,
        ...(draftId ? { draft_id: draftId } : {}),
      }
      if (paymentMode === 'upi_qr') {
        setQrIntent(await createQrIntent('cash_sale', body))
        return
      }
      completingRef.current = true
      const res = await fetch('/api/admin/invoices/cash-sale', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      if (!res.ok) {
        completingRef.current = false
        if (res.status === 423) lock.markLocked()
        setFormError(data.error || t('cashSale.errors.create'))
        return
      }
      const { subtotal, tax } = calcTotals(items, takesGst)
      // The lines and the tax as the server saved them for the paper; the preview's from a server that does not say.
      const lineTotals = Array.isArray(data.lineTotals) && data.lineTotals.length === items.length ? data.lineTotals.map(Number) : null
      setReceipt({
        invoiceNumber: data.invoiceNumber,
        saleId: data.saleId,
        invoiceUrl: data.invoiceUrl,
        items: [...items],
        lineTotals,
        paymentMode,
        notes,
        subtotal,
        tax: data.taxAmount != null ? Number(data.taxAmount) : tax,
        total: india ? subtotal : Number(data.totalAmount ?? subtotal),
        storeTax: 'taxLines' in data ? orderTax(data.taxLines, data.pricesIncludeTax) : storeTax,
      })
      showToast(data.invoiceNumber ? t('cashSale.toast.receiptCreated', { number: String(data.invoiceNumber) }) : t('cashSale.toast.recorded'), 'success')
      resetForm()
      if (draftId) {
        setHeldId(null)
        setBillLabel('')
        router.replace(ap('/admin/cash-sale'), { scroll: false })
      }
      setView('receipt')
      fetchSales()
    } catch (err: any) {
      completingRef.current = false
      setFormError(err.message || tc('status.failed'))
    } finally {
      setSubmitting(false)
    }
  }

  function qrDone(r: QrResult) {
    setQrIntent(null)
    completingRef.current = true
    showToast(t('cashSale.toast.recorded'), 'success')
    resetForm()
    if (heldIdRef.current) {
      setHeldId(null)
      setBillLabel('')
    }
    fetchSales()
    router.push(r.resultUrl || ap(r.resultRef ? `/admin/cash-sale/${r.resultRef}/view` : '/admin/cash-sale'))
  }

  async function newQr() {
    setQrIntent(null)
    await handleSubmit({ preventDefault() {} } as React.FormEvent)
  }

  if (view === 'receipt' && receipt) {
    return (
      <div className="space-y-6 max-md:space-y-4">
        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              setReceipt(null)
              setView('list')
            }}
            aria-label={t('cashSale.editor.backToList')}
            title={t('cashSale.editor.backToList')}
            className="relative hit-44 shrink-0 p-2 text-foreground-secondary hover:text-foreground transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-xl font-bold text-foreground">{t('cashSale.receipt.title')}</h1>
            <p className="text-xs text-foreground-secondary mt-0.5">{t('cashSale.receipt.completed')}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 max-md:gap-4">
          <div className="lg:col-span-2 bg-surface-elevated border border-border-default rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-4 border-b border-border-default flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-foreground-muted uppercase tracking-wide">{t('cashSale.columns.receiptNo')}</p>
                <p className="text-xl font-bold text-foreground font-mono mt-0.5 [overflow-wrap:anywhere]">
                  {receipt.invoiceNumber || tc('status.pending')}
                </p>
              </div>
              <div className="text-end">
                <p className="text-xs text-foreground-muted uppercase tracking-wide">{t('cashSale.columns.customer')}</p>
                <p className="text-sm font-semibold text-foreground mt-0.5">{t('cashSale.walkInCustomer')}</p>
                <div className="flex flex-wrap gap-1.5 justify-end mt-1.5">
                  <Badge tone="green">{t('cashSale.receipt.paid')}</Badge>
                  <span className={`${badgeCls('muted')} capitalize`}>
                    {modeWord(receipt.paymentMode)}
                  </span>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="table-stack w-full text-sm">
                <thead>
                  <tr className="border-b border-border-default bg-surface-secondary/50 text-xs text-foreground-muted">
                    <th className="px-5 py-2.5 text-start font-medium">{t('cashSale.detail.item')}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{t('cashSale.detail.qty')}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{t('cashSale.receipt.rate')}</th>
                    <th className="px-5 py-2.5 text-end font-medium">{t('cashSale.columns.amount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {receipt.items.map((item, i) => {
                    const qty = parseFloat(String(item.quantity || 0))
                    const price = parseFloat(String(item.unit_price || 0))
                    const amount = receipt.lineTotals?.[i] ?? lineAmount(item)
                    // As the paper names it: what the discount took off the line.
                    const off = Number(item.discount_pct) > 0 ? round2(lineAmount(item, 0) - amount) : 0
                    return (
                      <tr key={i} className="border-b border-border-default last:border-0">
                        <td className="px-5 py-3">
                          <p className="font-medium text-foreground break-words">{item.product_name}</p>
                          {variantLabel(item) && (
                            <p className="text-xs text-foreground-muted mt-0.5">{variantLabel(item)}</p>
                          )}
                          {india && item.hsn_code && <p className="text-xs text-foreground-muted">HSN: {item.hsn_code}</p>}
                          {off > 0 && <p className="text-xs tabular-nums text-foreground-muted mt-0.5">{t('orders.amounts.discount')} -{cur(off)}</p>}
                        </td>
                        <td data-label={t('cashSale.detail.qty')} className="px-4 py-3 text-end tabular-nums text-foreground-secondary">{qty}</td>
                        <td data-label={t('cashSale.receipt.rate')} className="px-4 py-3 text-end tabular-nums text-foreground-secondary">{cur(price)}</td>
                        <td data-label={t('cashSale.columns.amount')} className="px-5 py-3 text-end font-semibold tabular-nums text-foreground">{cur(amount)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {receipt.notes && (
              <div className="px-5 py-3 border-t border-border-default">
                <p className="text-xs text-foreground-muted break-words">{t('cashSale.receipt.notes', { notes: receipt.notes })}</p>
              </div>
            )}
          </div>

          <div className="space-y-4">
            <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5 space-y-3">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('cashSale.receipt.summary')}</h3>
              <div className="space-y-2 text-sm tabular-nums">
                <div className="flex justify-between text-foreground-secondary">
                  <span>{t('cashSale.receipt.subtotalInclTax')}</span>
                  <span>{cur(receipt.subtotal)}</span>
                </div>
                {india && (
                  <div className="flex justify-between text-foreground-secondary">
                    <span>{gstLabel(receipt.items)}</span>
                    <span>{cur(receipt.tax)}</span>
                  </div>
                )}
                <TaxRows tax={receipt.storeTax} place="above" />
                <div className="flex justify-between font-bold text-foreground text-base border-t border-border-default pt-2 mt-2">
                  <span>{t('cashSale.fields.total')}</span>
                  <span>{cur(receipt.total)}</span>
                </div>
                <TaxRows tax={receipt.storeTax} place="below" />
              </div>
            </div>

            <div className="flex flex-col gap-2">
              {receipt.invoiceUrl && (
                <a
                  href={receipt.invoiceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-10 max-md:min-h-control items-center justify-center gap-2 rounded-lg bg-accent-500 px-4 text-sm font-semibold text-white transition-colors hover:bg-accent-600"
                >
                  <FileText className="h-4 w-4" />
                  {t('cashSale.receipt.print')}
                </a>
              )}
              <button
                onClick={() => {
                  setReceipt(null)
                  setView('new')
                }}
                className="hidden min-h-10 items-center justify-center rounded-lg bg-accent-500 px-4 text-sm font-semibold text-white transition-colors hover:bg-accent-600 md:inline-flex"
              >
                {t('cashSale.receipt.newSale')}
              </button>
              <button
                onClick={() => {
                  setReceipt(null)
                  setView('list')
                }}
                className="min-h-10 max-md:min-h-control rounded-lg border border-border-default px-4 text-sm font-medium text-foreground transition-colors hover:bg-surface-secondary"
              >
                {t('cashSale.receipt.viewAll')}
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (view === 'new') {
    const { subtotal: liveSubtotal, tax: liveTax } = calcTotals(items, takesGst)
    return (
      <div className="space-y-4">
        {batchPickerItem && (
          <BatchPickerModal
            items={[batchPickerItem]}
            onConfirm={assignments => {
              const map: Record<string, { batch_id: string; qty: number }[]> = { ...batchAssignments }
              const labelMap: Record<string, string> = { ...assignedBatchLabels }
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
              // If serialized, prompt for serial numbers next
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
                // Serials confirmed in this modal, so we can drop them from OTHER
                // lines too — a physical unit belongs to exactly one line.
                const confirmedSerials = new Set(assignments.map(a => a.serial_number))
                const kept = prev.filter(a => !itemIds.has(a.order_item_id) && !confirmedSerials.has(a.serial_number))
                return [...kept, ...assignments]
              })
              setSerialPickerItems(null)
            }}
            onCancel={() => setSerialPickerItems(null)}
          />
        )}
        <div className="flex items-center gap-3">
          <button
            onClick={backFromEditor}
            aria-label={heldId ? t('cashSale.editor.backToHeld') : t('cashSale.editor.backToList')}
            title={heldId ? t('cashSale.editor.backToHeld') : t('cashSale.editor.backToList')}
            className="relative hit-44 shrink-0 p-2 text-foreground-secondary hover:text-foreground transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-bold text-foreground">{!heldId ? t('cashSale.newCashSale') : billLabel.trim() ? t('cashSale.editor.heldNamed', { name: billLabel.trim() }) : t('cashSale.held.fallbackName')}</h1>
            <p className="text-foreground-secondary text-xs mt-0.5">{t('cashSale.editor.walkInNote')}</p>
          </div>
          {heldId && <AutosaveStatusPill status={autosave.status} />}
        </div>
        {heldId && <DraftLockBanner lock={lock} scope="invoices:write" />}


        <QrPaymentDialog intent={qrIntent} onClose={() => setQrIntent(null)} onDone={qrDone} onNewQr={newQr} />
        <form onSubmit={handleSubmit}>
          <LockedFieldset readOnly={lock.readOnly}>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2 space-y-4">
              <div data-tour="cashSale.items" className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
                <LineItemsSection
                  writeScope="invoices:write"
                  items={items}
                  onChange={setItems}
                  onStoreTax={setStoreTax}
                  onStockBadgeClick={handleStockBadgeClick}
                  assignedBatchLabels={assignedBatchLabels}
                  onSerialScanned={handleSerialScanned}
                  onQuantityReduced={handleQuantityReduced}
                  lineAssignmentSummary={item => {
                    const si = inlineSerialItems[item.id]
                    if (!si) return null
                    const needed = si.required_serials ?? si.required_qty
                    const have = serialAssignments.filter(sa => sa.order_item_id === item.id).length
                    return { label: t('cashSale.editor.serialsSelected', { have, needed }), complete: have === needed }
                  }}
                  renderLineAssignment={item => {
                    const si = inlineSerialItems[item.id]
                    if (!si) return null
                    const mine = serialAssignments
                      .filter(sa => sa.order_item_id === item.id)
                      .map(sa => sa.serial_number)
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
              </div>

              <div data-tour="cashSale.payment" className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
                <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-foreground">{t('cashSale.editor.paymentMode')}</h2>
                <div className="flex flex-wrap gap-2">
                  {paymentModes.map(m => (
                    <label
                      key={m.value}
                      className={`flex min-h-10 max-md:min-h-control flex-1 min-w-[7rem] cursor-pointer items-center gap-2 rounded-lg border px-4 transition-colors ${
                        paymentMode === m.value ? 'border-accent-500 bg-accent-500/10 text-foreground' : 'border-border-default bg-surface-secondary text-foreground-secondary hover:border-accent-500/50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="paymentMode"
                        value={m.value}
                        checked={paymentMode === m.value}
                        onChange={() => setPaymentMode(m.value)}
                        className="shrink-0 accent-accent-500"
                      />
                      <span className="text-sm font-medium">{m.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
                <label className={labelCls}>{t('cashSale.editor.notesOptional')}</label>
                <textarea
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  rows={3}
                  className={inputCls + ' resize-none'}
                  placeholder={t('cashSale.editor.notesPlaceholder')}
                />
              </div>
            </div>

            <div className="space-y-4">
              <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5 sticky top-4 admin-sticky-pane">
                <h3 className="mb-4 text-sm font-semibold uppercase tracking-wide text-foreground">{t('cashSale.editor.orderSummary')}</h3>
                <div className="space-y-2 text-sm mb-4 tabular-nums">
                  <div className="flex justify-between text-foreground-secondary">
                    <span>{t('cashSale.editor.itemsCount', { count: items.filter(it => it.product_name).length })}</span>
                    <span>{cur(liveSubtotal)}</span>
                  </div>
                  {india && (
                    <div className="flex justify-between text-foreground-secondary">
                      <span>{t('cashSale.editor.gstEstimate')}</span>
                      <span>{cur(liveTax)}</span>
                    </div>
                  )}
                  <TaxRows tax={storeTax} place="above" />
                  <div className="flex justify-between font-bold text-foreground text-lg border-t border-border-default pt-3 mt-2">
                    <span>{t('cashSale.fields.total')}</span>
                    <span>{storeTax?.pending ? '…' : cur(liveSubtotal + (storeTax?.added ?? 0))}</span>
                  </div>
                  <TaxRows tax={storeTax} place="below" />
                </div>
                <div className="pt-2 border-t border-border-default">
                  <div className="flex items-center gap-2 mb-3">
                    <div className="w-2 h-2 rounded-full bg-green-500" />
                    <span className="text-xs text-foreground-muted">{t('cashSale.walkInCustomer')}</span>
                  </div>
                  {canWrite && (
                    <>
                      <input
                        value={billLabel}
                        onChange={e => setBillLabel(e.target.value)}
                        maxLength={80}
                        aria-label={t('cashSale.editor.billName')}
                        placeholder={t('cashSale.editor.billNamePlaceholder')}
                        className={inputCls + ' mb-3'}
                      />
                      <button
                        type="submit"
                        data-tour="cashSale.complete"
                        disabled={submitting || holding}
                        className="w-full rounded-xl bg-accent-500 py-3 max-md:min-h-control text-sm font-bold text-white transition-colors hover:bg-accent-600 disabled:opacity-50"
                      >
                        {submitting ? t('cashSale.editor.processing') : paymentMode === 'upi_qr' ? t('cashSale.editor.showQr') : t('cashSale.editor.completeSale')}
                      </button>
                      <button
                        type="button"
                        onClick={holdBill}
                        disabled={submitting || holding}
                        title={t('cashSale.editor.holdHint')}
                        className="mt-2 w-full rounded-xl border border-border-default py-2.5 max-md:py-1.5 max-md:min-h-control text-sm font-semibold text-foreground transition-colors hover:bg-surface-secondary disabled:opacity-50"
                      >
                        {holding ? t('cashSale.editor.holding') : t('cashSale.editor.holdBill')}
                      </button>
                      {heldId && (
                        <button
                          type="button"
                          onClick={discardBill}
                          disabled={submitting || holding}
                          className="mt-2 w-full py-1.5 max-md:min-h-control max-md:py-3 text-xs font-medium text-red-600 hover:underline disabled:opacity-50 dark:text-red-400"
                        >
                          {t('cashSale.editor.discardBill')}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
          </LockedFieldset>
        </form>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {canWrite && (
        <TabActionsPortal>
          <TabAction
            onClick={() => {
              resetForm()
              setView('new')
            }}
            icon={<Plus className="w-4 h-4" />}
            label={t('cashSale.newCashSale')}
            tour="cashSale.new"
          />
        </TabActionsPortal>
      )}

      <ListFilters
        entity="cash_sale" cards="cash_sale.list.kpis"
        fields={CASH_SALE_FIELDS}
        aliases={CASH_SALE_ALIASES}
        search={CASH_SALE_SEARCH}
        noun={t('cashSale.list.noun')}
        tab="list"
        exportable
      />

      <ListBusy busy={loading} dim={!loading}>
      <div data-tour="cashSale.table" data-card="" className="bg-surface-elevated border border-border-default rounded-xl overflow-hidden">
        {loading ? (
          <LoadingTable bare columns={[...sortCols.map(c => c.label), t('cashSale.columns.actions')]} />
        ) : sales.length === 0 ? (
          <EmptyState bare title={filters ? t('cashSale.list.noMatch') : t('cashSale.list.empty')} />
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border-default bg-surface-secondary/50">
                    {sortCols.map(c => (
                      <SortTh key={c.key} col={c} align={c.type === 'number' ? 'right' : 'left'} className={`px-4 py-3 text-xs font-semibold text-foreground-secondary ${c.key === 'customer_name' ? 'hidden xl:table-cell' : ''}`} />
                    ))}
                    <th className="px-4 py-3 text-end text-xs font-semibold text-foreground-secondary">{t('cashSale.columns.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedSales.map(sale => (
                    <tr
                      key={sale.id}
                      className="cursor-pointer border-b border-border-default/60 transition-colors last:border-0 hover:bg-surface-secondary/60"
                      onClick={() => setSelectedSale(sale)}
                    >
                      <td className="px-4 py-3" onClick={e => e.stopPropagation()}>
                        <HoverCard
                          trigger={
                            sale.invoice_number ? (
                              <a
                                href={ap(`/admin/cash-sale/${sale.id}/view`)}
                                className="font-mono font-semibold text-sm text-accent-500 hover:text-accent-600 underline decoration-dotted underline-offset-2"
                              >
                                {sale.invoice_number}
                              </a>
                            ) : (
                              <span className="font-mono text-xs text-foreground-muted underline decoration-dotted underline-offset-2 cursor-default">
                                —
                              </span>
                            )
                          }
                          align="left"
                          side="bottom"
                          width="260px"
                        >
                          <div className="p-3 space-y-2">
                            <p className="font-mono font-semibold text-foreground text-sm">
                              {sale.invoice_number || sale.order_number}
                            </p>
                            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                              <span className="text-foreground-muted">{t('cashSale.columns.customer')}</span>
                              <span className="text-foreground font-medium">{t('cashSale.walkInCustomer')}</span>
                              <span className="text-foreground-muted">{t('cashSale.columns.date')}</span>
                              <span className="text-foreground">{fmtDate(sale.invoice_date)}</span>
                              <span className="text-foreground-muted">{t('cashSale.fields.total')}</span>
                              <span className="text-foreground font-semibold">
                                {cur(parseFloat(sale.total_amount))}
                              </span>
                              <span className="text-foreground-muted">{t('cashSale.columns.payment')}</span>
                              <span
                                className={`font-medium ${sale.payment_status === 'paid' ? 'text-green-600 dark:text-green-400' : 'text-amber-600 dark:text-amber-400'}`}
                              >
                                {statusWord(sale.payment_status)}
                              </span>
                            </div>
                          </div>
                        </HoverCard>
                        <div className="text-xs text-foreground-muted mt-0.5 font-mono"><Ltr>{sale.order_number}</Ltr></div>
                      </td>
                      <td className="px-4 py-3 text-foreground-secondary whitespace-nowrap text-sm">
                        {fmtDate(sale.invoice_date)}
                      </td>
                      <td className="hidden xl:table-cell px-4 py-3 text-sm text-foreground">{t('cashSale.walkInCustomer')}</td>
                      <td className="px-4 py-3 whitespace-nowrap text-end tabular-nums">
                        <div className="font-semibold text-foreground text-sm">
                          {cur(parseFloat(sale.total_amount))}
                        </div>
                        {india && parseFloat(sale.taxable_amount) > 0 && (
                          <div className="text-xs text-foreground-muted mt-0.5">
                            {t('cashSale.list.taxableAmount', { amount: cur(parseFloat(sale.taxable_amount)) })}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className={payCls(sale.payment_status)}>{statusWord(sale.payment_status)}</span>
                        {sale.status === 'cancelled' && <span className={`ms-1 ${badgeCls('red')}`}>{tc('status.cancelled')}</span>}
                      </td>
                      <td className="px-4 py-3" onClick={e => e.stopPropagation()}>
                        <RowActions
                          size="sm"
                          actions={[
                            {
                              key: 'receipt',
                              kind: 'download',
                              label: t('cashSale.list.downloadPdf'),
                              href: `/api/admin/cash-sale/${sale.id}/receipt`,
                              target: '_blank',
                            },
                            {
                              key: 'view',
                              kind: 'view',
                              label: t('cashSale.list.viewDetail'),
                              href: ap(`/admin/cash-sale/${sale.id}/view`),
                            },
                            {
                              key: 'cancel',
                              kind: 'revoke',
                              label: t('cashSale.cancel.confirm'),
                              variant: 'danger',
                              danger: false,
                              hidden: sale.status === 'cancelled' || !canWrite,
                              busy: cancellingId === sale.id,
                              disabled: cancellingId === sale.id,
                              onSelect: () => cancelSale(sale.id),
                            },
                          ]}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden p-3 space-y-3">
              <MobileSort cols={sortCols} />
              <CashSaleMobileList
                sales={sortedSales}
                canWrite={canWrite}
                cancellingId={cancellingId}
                paymentColors={PAYMENT_COLORS}
                onCancel={cancelSale}
              />
            </div>
          </>
        )}
      </div>
      </ListBusy>

      <InfiniteFooter shown={sales.length} control={list} noun={t('cashSale.list.footerNoun')} />

      {selectedSale && (
        <SaleDetailModal
          sale={selectedSale}
          onClose={() => setSelectedSale(null)}
          onCancelled={() => {
            setSelectedSale(null)
            fetchSales()
          }}
        />
      )}
    </div>
  )
}

function SaleDetailModal({
  sale,
  onClose,
  onCancelled,
}: {
  sale: CashSale
  onClose: () => void
  onCancelled: () => void
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  const india = useStoreIsIndia()
  const currency = useStoreConfig().region?.currency
  const { showToast } = useToast()
  const confirm = useConfirm()
  const canWrite = useCanWrite('invoices')
  const [cancelling, setCancelling] = useState(false)

  async function handleCancel() {
    const ok = await confirm({
      title: t('cashSale.cancel.title'),
      message: t('cashSale.cancel.message'),
      confirmLabel: t('cashSale.cancel.confirm'),
      cancelLabel: t('cashSale.discard.keep'),
      variant: 'danger',
    })
    if (!ok) return
    setCancelling(true)
    try {
      const res = await fetch(`/api/admin/cash-sale/${sale.id}/detail`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel' }),
      })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || t('cashSale.cancel.failed'), 'error')
        return
      }
      showToast(t('cashSale.cancel.done'), 'success')
      onCancelled()
    } catch {
      showToast(t('cashSale.cancel.failedSale'), 'error')
    } finally {
      setCancelling(false)
    }
  }

  const isCancelled = sale.status === 'cancelled'
  // i18n-keys: admin.commerce.cashSale.paymentStatus.*
  const modalStatus = CASH_PAYMENT_STATUS[sale.payment_status] ? t(`cashSale.paymentStatus.${sale.payment_status}`) : sale.payment_status
  const money = (v: string) => moneyText(parseFloat(v), currency, fmt(parseFloat(v)))
  const linkCls = 'control-md border border-border-default text-foreground hover:bg-surface-secondary'
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      zIndex="z-[300]"
      title={<span className="font-mono">{sale.invoice_number || sale.order_number}</span>}
      description={f.date(sale.invoice_date, { day: 'numeric', month: 'short', year: 'numeric' })}
      footer={
        <>
          <a href={`/api/admin/cash-sale/${sale.id}/receipt`} target="_blank" rel="noopener noreferrer" className={linkCls}>
            <FileText className="h-4 w-4" />
            {t('cashSale.modal.receiptPdf')}
          </a>
          <a href={ap(`/admin/orders/${sale.id}/view`)} className={linkCls}>
            <ExternalLink className="h-4 w-4" />
            {t('cashSale.modal.viewOrder')}
          </a>
          {!isCancelled && canWrite && (
            <button
              type="button"
              onClick={handleCancel}
              disabled={cancelling}
              className="control-md me-auto border border-red-500/40 text-red-600 hover:bg-red-500/10 disabled:opacity-50 dark:text-red-400 sm:order-first"
            >
              <X className="h-4 w-4" />
              {cancelling ? t('cashSale.cancel.cancelling') : t('cashSale.cancel.confirm')}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-5 max-md:space-y-4">
        <div className="flex flex-wrap gap-2">
          <span className={payCls(sale.payment_status)}>{modalStatus}</span>
          <Badge>{t('cashSale.badge')}</Badge>
          {sale.status === 'cancelled' && <Badge tone="red">{tc('status.cancelled')}</Badge>}
        </div>
        <Fields>
          <Field label={t('cashSale.columns.customer')} value={t('cashSale.walkInCustomer')} />
          <Field label={t('cashSale.fields.order')} value={sale.order_number} mono />
        </Fields>
        <div className="grid grid-cols-2 gap-3 rounded-lg bg-surface-secondary p-3 tabular-nums sm:grid-cols-4 [&>*:last-child:nth-child(odd)]:col-span-2 sm:[&>*:last-child:nth-child(odd)]:col-span-1">
          {india && <Field label={t('cashSale.detail.taxable')} value={money(sale.taxable_amount)} />}
          {india && parseFloat(sale.cgst_amount) > 0 && <Field label="CGST + SGST" value={`${money(sale.cgst_amount)} + ${money(sale.sgst_amount)}`} />}
          <Field label={t('cashSale.fields.total')} value={<span className="font-bold">{money(sale.total_amount)}</span>} />
        </div>
        {sale.notes && (
          <Fields cols={1}>
            <Field label={t('cashSale.fields.notes')} value={sale.notes} />
          </Fields>
        )}
      </div>
    </Dialog>
  )
}
