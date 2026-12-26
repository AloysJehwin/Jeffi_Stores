'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { TIME_ZONE, createFormatters, zonedToday } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { productLabel as grainLabel } from '@/lib/catalog/product-label'
import Link from 'next/link'
import AdminSelect from '@/components/admin/AdminSelect'
import { PO_ALIASES, PO_FIELDS, PO_SEARCH } from '@jeffi/list-filters/fields'
import { MobileSort, SortTh, useListSort, type SortCol } from '@/components/admin/kit/list-sort'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import DatePicker from '@/components/ui/DatePicker'
import { ap } from '@/lib/shared/admin-path'
import ShareMenu from '@/components/admin/share/ShareMenu'
import { generateSerialNumber, generateLotNumber, generateSerialRun } from '@/lib/catalog/selling-unit'
import CopySku from '@/components/ui/CopySku'
import { useBarcodeScanner } from '@/hooks/useBarcodeScanner'
import { useIsMobile } from '@/hooks/useIsMobile'
import { CameraScanDialog } from '@/components/admin/scan/CameraScanner'
import { RequireWrite, useCanWrite } from '@/contexts/AdminScopesContext'
import RowActions, { type RowAction } from '@/components/admin/RowActions'
import { round3 } from '@/lib/shared/number-display'
import PurchaseOrdersMobileList from './PurchaseOrdersMobileList'
import { poDaysLate, poReceivedShare } from '@/lib/purchasing/po-status'
import { documentUrlForLocation } from '@/lib/tenancy/forms-host'
import { Ban, CheckCircle2, ChevronLeft, Clock, Copy, FilePen, FileText, PackageCheck, RotateCcw, ScanBarcode, X } from 'lucide-react'
import { Kpi } from '@/components/admin/kit/core'
import { signLabel } from '@/components/admin/kit/format'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { InfiniteFooter, fetchJson, useInfiniteList } from '@/components/admin/kit/infinite'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { LoadingTable } from '@/components/admin/kit/skeleton'
import { ListBusy } from '@/components/admin/kit/list-busy'
import { ListFilters, useFilterQuery } from '@/components/admin/kit/list-filters'
import { DetailHeader } from '@/components/admin/kit/actions'
import { phoneIcon } from '@/components/admin/kit/phone-icon'
import { Card, Field, Fields } from '@/components/admin/kit/layout'
import { StatusBadge, type StatusMap } from '@/components/admin/kit/status'
import { badgeCls } from '@/components/admin/kit/tones'
import { inputCls, labelCls, btnPrimary, btnSecondary, PAGE_SIZE, STATUS_BADGE } from '@/components/admin/purchasing/shared'
import { FormButton, FormFooter } from '@/components/admin/kit/form'
import { DraftLockBadge, DraftLockBanner, LockedFieldset } from '@/components/admin/kit/draft-lock'
import { useExportRows } from '@/components/admin/export/export-rows'
import { useDraftLock } from '@/hooks/useDraftLock'
import { lockHeaders } from '@/lib/client/draft-lock-client'
import { resnapshotPoReceiveSession } from './receive-actions'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import Ltr from '@/components/ui/Ltr'

type T = ReturnType<typeof useTranslations>

const poStatusMap = (t: T): StatusMap => ({
  draft: { label: t('purchaseOrders.status.draft'), tone: 'muted' },
  sent: { label: t('purchaseOrders.status.sent'), tone: 'blue' },
  partial: { label: t('purchaseOrders.status.partial'), tone: 'amber' },
  received: { label: t('purchaseOrders.status.received'), tone: 'green' },
  cancelled: { label: t('purchaseOrders.status.cancelled'), tone: 'red' },
})

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const SORT_TH = 'px-4 py-3 text-xs font-medium text-foreground-muted uppercase tracking-wider'

const poSortCols = (t: T): SortCol[] => [
  { key: 'po_number', label: t('purchaseOrders.list.cols.poNumber') },
  { key: 'supplier', label: t('purchaseOrders.orderForm.supplier') },
  { key: 'date', label: t('purchaseOrders.list.cols.date'), type: 'date' },
  { key: 'expected', label: t('purchaseOrders.mobile.expected'), type: 'date' },
  { key: 'items', label: t('purchaseOrders.mobile.items'), type: 'number' },
  { key: 'total', label: t('purchaseOrders.mobile.total'), type: 'number' },
  { key: 'status', label: t('purchaseOrders.mobile.status') },
]

type PO = {
  id: string
  po_number: string
  supplier_id: string
  supplier_name: string
  supplier_email: string | null
  status: string
  order_date: string
  expected_date: string | null
  item_count: number
  total_amount: string
  /** Who holds the draft PO or the PO's receipt (list endpoint). */
  lock?: { ownerId: string; ownerName: string | null; lastActiveAt: string; mine: boolean } | null
}

type POItem = {
  id: string
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
  product_name: string
  variant_name: string | null
  sku: string | null
  product_sku?: string | null
  quantity: string
  unit_cost: string
  tax_rate: string
  total_cost: string
  quantity_received: string
  purchase_unit: string | null
  purchase_unit_factor: string | null
  sell_unit_label: string | null
  sell_unit_dimension: string | null
  sell_unit_qty_step: string | null
  perishable: boolean
  serialized: boolean
}

/** For count-dimension products stock is always in pc; for others use sell_unit_label */
function poBaseUnitLabel(it: Pick<POItem, 'sell_unit_label' | 'sell_unit_dimension'>, t: T): string {
  if (!it.sell_unit_dimension || it.sell_unit_dimension === 'count') return t('purchaseOrders.unit.pc')
  return it.sell_unit_label || t('purchaseOrders.unit.units')
}

/**
 * Serial numbers required for a serialized receive: one serial per qty_step of
 * BASE quantity. base = receive_qty × purchase_unit_factor; expected = base / qty_step.
 * Matches the sale side (serialCountForQuantity) and the receive route's guard.
 */
function serialsRequired(it: {
  receive_qty?: string
  purchase_unit_factor?: string | number
  sell_unit_qty_step?: string | null
}): number {
  const base = parseFloat(String(it.receive_qty || '0')) * parseFloat(String(it.purchase_unit_factor || '1'))
  const step = parseFloat(String(it.sell_unit_qty_step ?? '1')) || 1
  return Math.round(base / (step > 0 ? step : 1))
}

function POProgress({ items }: { items: POItem[] }) {
  const t = useTranslations('admin.commerce')
  if (!items.length) return null
  const share = poReceivedShare(items)
  const pct = Math.round(share * 100)
  const lines = items.filter(it => (Number(it.quantity_received) || 0) >= (Number(it.quantity) || 0)).length
  return (
    <div className="bg-surface-elevated rounded-xl border border-border-default px-4 py-3">
      <div className="flex items-center justify-between text-xs mb-1.5">
        <span className="font-medium text-foreground-secondary">{t('purchaseOrders.status.received')}</span>
        <span className="text-foreground-muted">
          {t('purchaseOrders.detail.progress', { pct, lines, total: items.length })}
        </span>
      </div>
      <div className="h-2 rounded-full bg-surface-secondary overflow-hidden">
        <div
          className={`h-full rounded-full ${pct >= 100 ? 'bg-green-500' : pct > 0 ? 'bg-amber-500' : 'bg-surface-secondary'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}

function ExpectedDateEditor({
  poId,
  value,
  onSaved,
}: {
  poId: string
  value: string
  onSaved: (v: string) => void
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const { showToast } = useToast()
  const [date, setDate] = useState(value)
  const [saving, setSaving] = useState(false)
  useEffect(() => setDate(value), [value])
  async function save() {
    setSaving(true)
    try {
      const res = await fetch(`/api/admin/inventory/po/${poId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expected_date: date || null }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || t('purchaseOrders.detail.updateFailed'))
      showToast(t('purchaseOrders.detail.dateUpdated'), 'success')
      onSaved(date)
    } catch (e: any) {
      showToast(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div>
        <label className={labelCls}>{t('purchaseOrders.detail.expectedDelivery')}</label>
        <DatePicker className="w-40" value={date} onChange={v => setDate(v || '')} />
      </div>
      <button className={btnSecondary} disabled={saving || date === value} onClick={save}>
        {saving ? tc('status.saving') : t('purchaseOrders.detail.reschedule')}
      </button>
    </div>
  )
}

export default function PurchaseOrdersTab({ initialPO }: { initialPO?: string }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  // order_date and expected_date are DATE columns: India's zone keeps their day in any store.
  const fmt = createFormatters(useLocale())
  const sf = useStoreFormatters()
  const currency = useStoreConfig().region?.currency
  const storeDay = zonedToday(useStoreConfig().region?.timeZone || TIME_ZONE)
  const money0 = (n: number) => sf.money(n, { fractionDigits: 0 })
  const india = useStoreIsIndia()
  // India keeps its whole rupees; abroad an amount on the order keeps its cents.
  const exact = (n: number) => (india ? money0(n) : sf.money(n))
  // The price of one piece keeps its paise: 67.80 is not 68.
  const unitCost = (n: number) => (india && Number.isInteger(n) ? money0(n) : sf.money(n))
  const formatDate = (s: string) => (s ? fmt.date(s) || '—' : '—')
  const statusMap = poStatusMap(t)
  const sortCols = poSortCols(t)
  const { showToast } = useToast()
  const confirm = useConfirm()
  const canWrite = useCanWrite('inventory')
  // Filters live in the URL (from / to is the order date, shared with the Overview period).
  const filters = useFilterQuery(PO_FIELDS, { aliases: PO_ALIASES })
  const [summary, setSummary] = useState<{ open: number; open_value: number } | null>(null)
  const [viewPO, setViewPO] = useState<{ po: any; items: POItem[]; grns: any[] } | null>(null)
  // Abroad, a PO shows its tax only when it has some.
  const poTax = india || (!!viewPO && (parseFloat(viewPO.po.tax_amount || '0') > 0 || viewPO.items.some(it => parseFloat(it.tax_rate || '0') > 0)))
  const [receiveMode, setReceiveMode] = useState<{ po: any } | null>(null)
  // One receipt per PO belongs to the admin receiving it; others watch read-only.
  const receiveLock = useDraftLock({ resourceType: 'po_receive', resourceId: receiveMode?.po?.id ?? null })
  // Receive edit-session id — opened on modal open, closed on submit (save) or
  // cancel (rollback). Kept in a ref because closers run outside the setter.
  const receiveSessionIdRef = React.useRef<string | null>(null)
  const [poCategories, setPoCategories] = useState<{ id: string; name: string }[]>([])
  const [saving, setSaving] = useState(false)
  const [receiveItems, setReceiveItems] = useState<any[]>([])
  // Phones hide three receive columns; the full-width rows must span only what shows.
  const receiveTax = india || receiveItems.some(it => parseFloat(it.tax_rate || '0') > 0)
  const receiveCols = useIsMobile() ? 4 : receiveTax ? 7 : 6
  const [receiveNotes, setReceiveNotes] = useState('')
  const [receiveSaving, setReceiveSaving] = useState(false)
  const [receiveWarehouseId, setReceiveWarehouseId] = useState('')
  const [editWarehouses, setEditWarehouses] = useState<{ id: string; name: string; code: string }[]>([])
  const [shelfLocations, setShelfLocations] = useState<{ id: string; display_code: string }[]>([])
  const { sort, dir } = useListSort()
  const [sendingEmailId, setSendingEmailId] = useState<string | null>(null)
  const [scanSerials, setScanSerials] = useState(true)
  const [serialCamera, setSerialCamera] = useState(false)
  const [draftRestored, setDraftRestored] = useState(false)
  // Refs to every serial input, keyed "itemIdx:slotIdx", so Enter/scan can advance focus.
  const serialInputRefs = React.useRef<Record<string, HTMLInputElement | null>>({})

  // Move focus to the next empty serial input after the given one (wraps across items).
  const focusNextSerial = useCallback((afterKey: string) => {
    const keys = Object.keys(serialInputRefs.current)
      .filter(k => serialInputRefs.current[k])
      .sort((a, b) => {
        const [ai, as] = a.split(':').map(Number)
        const [bi, bs] = b.split(':').map(Number)
        return ai - bi || as - bs
      })
    const start = keys.indexOf(afterKey)
    for (let step = 1; step <= keys.length; step++) {
      const el = serialInputRefs.current[keys[(start + step) % keys.length]]
      if (el && !el.value) {
        el.focus()
        return
      }
    }
  }, [])

  // Serials that were just received — enables the "Print labels" action post-receive.
  const [lastReceivedSerials, setLastReceivedSerials] = useState<string[]>([])

  // Fill the next empty serial slot (across serialized items, in order) from a scan.
  // Dedupe: ignore a serial already entered anywhere in this receive.
  const fillNextSerial = useCallback(
    (code: string) => {
      const sn = code.trim()
      if (!sn) return
      setReceiveItems(items => {
        // already present?
        for (const r of items) {
          if (Array.isArray(r.serial_numbers) && (r.serial_numbers as string[]).includes(sn)) {
            showToast(t('purchaseOrders.receive.serialAlready', { serial: sn }), 'error')
            return items
          }
        }
        const next = items.map(r => ({ ...r }))
        for (let ri = 0; ri < next.length; ri++) {
          const r = next[ri]
          if (!r.serialized || parseFloat(r.receive_qty || '0') <= 0) continue
          const needed = serialsRequired(r)
          const arr = Array.isArray(r.serial_numbers) ? [...(r.serial_numbers as string[])] : []
          while (arr.length < needed) arr.push('')
          const empty = arr.findIndex(s => !s)
          if (empty !== -1) {
            arr[empty] = sn
            r.serial_numbers = arr
            showToast(t('purchaseOrders.receive.serialFilled', { serial: sn, product: r.product_name }), 'success')
            // Keep the cursor on the next empty slot for continuous scanning.
            setTimeout(() => focusNextSerial(`${ri}:${empty}`), 0)
            return next
          }
        }
        showToast(t('purchaseOrders.receive.slotsFull'), 'info')
        return items
      })
    },
    [showToast, t]
  )

  useBarcodeScanner({ onScan: fillNextSerial, enabled: !!receiveMode && scanSerials && !receiveLock.readOnly, captureInInputs: true })

  // Autosave the in-progress receive form to localStorage (keyed by PO id) so a
  // long receive isn't lost on navigate-away/refresh. Restored in openReceive.
  // Also mirrors to po_receive_drafts on the server so Cancel rolls back cleanly.
  useEffect(() => {
    if (!receiveMode?.po?.id || receiveItems.length === 0 || receiveLock.readOnly) return
    const poId = receiveMode.po.id
    const key = `po_receive_draft:${poId}`
    const timer = setTimeout(() => {
      // Only persist the fields the user edits (not the whole product record).
      const slim = receiveItems.map(it => ({
        id: it.id,
        receive_qty: it.receive_qty,
        receive_cost: it.receive_cost,
        lot_number: it.lot_number,
        expiry_date: it.expiry_date,
        manufacture_date: it.manufacture_date,
        location_id: it.location_id,
        serial_numbers: it.serial_numbers,
      }))
      try {
        localStorage.setItem(
          key,
          JSON.stringify({ items: slim, notes: receiveNotes, warehouse_id: receiveWarehouseId, savedAt: Date.now() })
        )
      } catch {}
      // Mirror to server draft (fire-and-forget — localStorage still works offline).
      void fetch(`/api/admin/inventory/po/${poId}/receive/draft`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...lockHeaders('po_receive', poId) },
        credentials: 'include',
        body: JSON.stringify({
          line_items: slim,
          serials: slim.flatMap(r => (Array.isArray(r.serial_numbers) ? r.serial_numbers : [])),
        }),
      })
        .then(r => {
          if (r.status === 423) receiveLock.markLocked(slim)
        })
        .catch(() => {})
    }, 600)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receiveMode, receiveItems, receiveNotes, receiveWarehouseId, receiveLock.readOnly])

  async function printReceivedSerialLabels() {
    if (!lastReceivedSerials.length) return
    try {
      const res = await fetch('/api/admin/labels/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ serial_numbers: lastReceivedSerials, copies: 1, sheet: false }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        throw new Error(d.error || tc('status.failed'))
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `serial-labels-${new Date().toISOString().slice(0, 10)}.pdf`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e: any) {
      showToast(e.message || t('purchaseOrders.receive.labelFailed'), 'error')
    }
  }

  async function sendPOEmail(po: PO) {
    if (
      !(await confirm({
        title: t('purchaseOrders.email.confirmTitle'),
        message: t('purchaseOrders.email.confirmMessage', { number: po.po_number, email: String(po.supplier_email) }),
        confirmLabel: t('purchaseOrders.email.confirmLabel'),
      }))
    )
      return
    setSendingEmailId(po.id)
    try {
      const res = await fetch(`/api/admin/inventory/po/${po.id}/resend-email`, {
        method: 'POST',
        credentials: 'include',
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('purchaseOrders.email.failed'))
      showToast(t('purchaseOrders.email.sent'), 'success')
    } catch (err: any) {
      showToast(err.message, 'error')
    } finally {
      setSendingEmailId(null)
    }
  }

  // Ordered server-side across all POs via ?sort&dir.
  const list = useInfiniteList<PO>({
    key: `${filters}|${sort}|${dir}`,
    pageSize: PAGE_SIZE,
    getKey: p => p.id,
    fetchPage: async (pg, signal) => {
      const params = new URLSearchParams(filters)
      params.set('page', String(pg))
      params.set('limit', String(PAGE_SIZE))
      if (sort) {
        params.set('sort', sort)
        params.set('dir', dir)
      }
      const json = await fetchJson(`/api/admin/inventory/po?${params}`, signal)
      if (pg === 1) setSummary(json?.summary ?? null)
      return { rows: json?.purchase_orders || [], total: json?.total || 0 }
    },
  })
  const pos = list.rows
  useExportRows('purchase-orders', pos.map(p => String(p.id)))
  const loading = list.loading
  const load = list.reload


  // ?po= takes a PO id or a PO number (number links predate the id ones).
  const deepLinked = React.useRef(false)
  useEffect(() => {
    if (!initialPO || deepLinked.current) return
    deepLinked.current = true
    if (UUID_RE.test(initialPO)) {
      openPO(initialPO)
      return
    }
    fetch(`/api/admin/inventory/po?${new URLSearchParams({ search: initialPO, limit: '5' })}`)
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        const match = (j?.purchase_orders || []).find((p: PO) => p.po_number === initialPO)
        if (match) openPO(match.id)
      })
      .catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPO])

  useEffect(() => {
    if (poCategories.length === 0) {
      fetch('/api/categories')
        .then(r => r.json())
        .then(d => setPoCategories((d.categories || d || []).map((c: any) => ({ id: c.id, name: c.name }))))
    }
  }, [])

  async function openPO(id: string) {
    const res = await fetch(`/api/admin/inventory/po/${id}?view=1`)
    const json = await res.json()
    setViewPO({ po: json.purchase_order, items: json.items || [], grns: json.grns || [] })
  }

  // The open purchase order, again (the list reloads by itself).
  useLiveRefresh(() => {
    const id = viewPO?.po.id
    if (!id) return
    fetch(`/api/admin/inventory/po/${id}?view=1`)
      .then(r => (r.ok ? r.json() : null))
      .then(json => {
        if (json?.purchase_order) setViewPO(cur => (cur?.po.id === id ? { po: json.purchase_order, items: json.items || [], grns: json.grns || [] } : cur))
      })
      .catch(() => {})
  })

  // What a receipt picks from, for a resumed one too. A store's only warehouse is picked by itself.
  async function loadPlaces() {
    const read = (url: string) => fetch(url, { credentials: 'include' }).then(r => (r.ok ? r.json() : null)).catch(() => null)
    const [shelves, places] = await Promise.all([read('/api/admin/shelving/locations'), read('/api/admin/shelving/warehouses')])
    if (shelves) setShelfLocations(shelves.locations || [])
    if (!places) return
    const whs: { id: string; name: string; code: string }[] = places.warehouses || []
    setEditWarehouses(whs)
    if (whs.length === 1) setReceiveWarehouseId(cur => cur || whs[0].id)
  }

  async function openReceive(id: string) {
    setDraftRestored(false)
    const res = await fetch(`/api/admin/inventory/po/${id}`)
    const json = await res.json()
    const items = (json.items || []).map((it: POItem) => {
      const factor = parseFloat(it.purchase_unit_factor || '1')
      const remaining = Math.max(0, parseFloat(it.quantity) - parseFloat(it.quantity_received || '0'))
      const autoLot = generateLotNumber(it.sku || it.product_sku)
      return {
        ...it,
        receive_qty: String(round3(factor > 1 ? remaining / factor : remaining)),
        receive_cost: it.unit_cost,
        purchase_unit_factor: factor,
        lot_number: autoLot,
        expiry_date: '',
        manufacture_date: '',
        location_id: '',
        serial_numbers: [] as string[],
      }
    })
    setReceiveMode({ po: json.purchase_order })
    setReceiveWarehouseId('')
    void loadPlaces()

    // Open an editor-session so Cancel can roll back the draft on the server.
    try {
      const sr = await fetch('/api/admin/editor-sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ resource_type: 'po_receive', resource_id: id }),
      })
      if (sr.ok) {
        const sj = await sr.json()
        receiveSessionIdRef.current = sj.session_id || null
      }
    } catch {}

    // The server's draft (survives machine switches), unless this browser holds a newer one the server didn't get.
    let savedHere = 0
    try {
      savedHere = Number(JSON.parse(localStorage.getItem(`po_receive_draft:${id}`) ?? 'null')?.savedAt) || 0
    } catch {}
    try {
      const dr = await fetch(`/api/admin/inventory/po/${id}/receive/draft`, { credentials: 'include' })
      if (dr.ok) {
        const dj = await dr.json()
        const newer = savedHere > (Date.parse(dj?.draft?.updated_at) || 0)
        if (!newer && dj?.draft?.line_items && Array.isArray(dj.draft.line_items)) {
          const byId: Record<string, any> = {}
          for (const d of dj.draft.line_items as any[]) byId[d.id] = d
          const merged = items.map((it: any) => (byId[it.id] ? { ...it, ...byId[it.id] } : it))
          setReceiveItems(merged)
          setReceiveNotes('')
          setDraftRestored(true)
          return
        }
      }
    } catch {}
    try {
      const raw = localStorage.getItem(`po_receive_draft:${id}`)
      if (raw) {
        const draft = JSON.parse(raw)
        if (draft && Array.isArray(draft.items)) {
          // Merge saved per-item values by po_item_id onto the fresh item list.
          const byId: Record<string, any> = {}
          for (const d of draft.items) byId[d.id] = d
          const merged = items.map((it: any) => (byId[it.id] ? { ...it, ...byId[it.id] } : it))
          setReceiveItems(merged)
          setReceiveNotes(draft.notes || '')
          if (draft.warehouse_id) setReceiveWarehouseId(draft.warehouse_id)
          setDraftRestored(true)
          return
        }
      }
    } catch {}
    setReceiveItems(items)
    setReceiveNotes('')
  }

  // Cancel the receive: close the session (rolls back draft on the server) and
  // discard the client state. localStorage mirror is cleared too.
  async function cancelReceive() {
    const poId = receiveMode?.po?.id
    const sid = receiveSessionIdRef.current
    if (sid) {
      await fetch(`/api/admin/editor-sessions/${sid}/close`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'cancel' }),
      }).catch(() => {})
      receiveSessionIdRef.current = null
    }
    if (poId) {
      try { localStorage.removeItem(`po_receive_draft:${poId}`) } catch {}
    }
    setReceiveMode(null)
  }

  // Explicitly save the in-progress receive as a draft and exit. The form already
  // autosaves as you type; this writes immediately (bypassing the debounce) so the
  // user can confidently leave and resume later from the PO list.
  async function saveDraftAndExit() {
    const poId = receiveMode?.po?.id
    if (!poId) return
    const slim = receiveItems.map(it => ({
      id: it.id,
      receive_qty: it.receive_qty,
      receive_cost: it.receive_cost,
      lot_number: it.lot_number,
      expiry_date: it.expiry_date,
      manufacture_date: it.manufacture_date,
      location_id: it.location_id,
      serial_numbers: it.serial_numbers,
    }))
    try {
      localStorage.setItem(
        `po_receive_draft:${poId}`,
        JSON.stringify({
          items: slim,
          notes: receiveNotes,
          warehouse_id: receiveWarehouseId,
          savedAt: Date.now(),
        })
      )
    } catch {}
    // Flush the server draft synchronously so resnapshot captures the latest state
    // (autosave is debounced 600ms — a quick Save as Draft could outrun it).
    let flushed = true
    try {
      const r = await fetch(`/api/admin/inventory/po/${poId}/receive/draft`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...lockHeaders('po_receive', poId) },
        credentials: 'include',
        body: JSON.stringify({
          line_items: slim,
          serials: slim.flatMap(r => (Array.isArray(r.serial_numbers) ? r.serial_numbers : [])),
        }),
      })
      if (r.status === 423) {
        receiveLock.markLocked(slim)
        showToast(t('purchaseOrders.receive.lockedNotSaved'), 'error')
        return
      }
      if (!r.ok) flushed = false
    } catch {
      flushed = false
    }
    if (!flushed) {
      showToast(t('purchaseOrders.receive.saveFailed'), 'error')
      return
    }
    // Resnapshot so a later Cancel on a resumed session reverts to this A2 state,
    // not the pre-session snapshot (A1). Never fails the enclosing save on error.
    try { await resnapshotPoReceiveSession(poId) } catch {}
    // Close the session as 'save' — server does NOT roll back the draft on save.
    const sid = receiveSessionIdRef.current
    if (sid) {
      void fetch(`/api/admin/editor-sessions/${sid}/close`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'save' }),
      }).catch(() => {})
      receiveSessionIdRef.current = null
    }
    showToast(t('purchaseOrders.receive.saved'), 'success')
    setReceiveMode(null)
  }

  async function submitReceive() {
    if (!receiveMode) return
    const arrived = receiveItems.filter(it => parseFloat(it.receive_qty) > 0)
    if (!arrived.length) {
      showToast(t('purchaseOrders.receive.nothingReceived'), 'error')
      return
    }
    const noCost = arrived.filter(it => !(parseFloat(it.receive_cost) >= 0))
    if (noCost.length > 0) {
      showToast(t('purchaseOrders.receive.costRequired', { names: noCost.map((it: any) => grainLabel(it)).join(', ') }), 'error')
      return
    }
    // Validate perishable items have expiry_date
    const missing = arrived.filter(it => it.perishable && !it.expiry_date)
    if (missing.length > 0) {
      showToast(t('purchaseOrders.receive.expiryRequired', { names: missing.map((it: any) => grainLabel(it)).join(', ') }), 'error')
      return
    }
    // Validate serialized items have the right number of serial numbers
    const missingSerials = receiveItems.filter(it => {
      if (!it.serialized || parseFloat(it.receive_qty) <= 0) return false
      const serials = Array.isArray(it.serial_numbers) ? (it.serial_numbers as string[]) : []
      return serials.filter(Boolean).length !== serialsRequired(it)
    })
    if (missingSerials.length > 0) {
      showToast(
        t('purchaseOrders.receive.serialCount', { names: missingSerials.map((it: any) => grainLabel(it)).join(', ') }),
        'error'
      )
      return
    }
    const typed = arrived.filter(it => it.serialized).flatMap(it => ((it.serial_numbers as string[] | undefined) ?? []).map(s => s.trim()).filter(Boolean))
    const twice = typed.find((s, i) => typed.indexOf(s) !== i)
    if (twice) {
      showToast(t('purchaseOrders.receive.serialAlready', { serial: twice }), 'error')
      return
    }
    setReceiveSaving(true)
    const items = arrived
      .map(it => ({
        po_item_id: it.id,
        product_id: it.product_id,
        variant_id: it.variant_id || null,
        sub_variant_id: it.sub_variant_id || null,
        quantity_received: parseFloat(it.receive_qty),
        unit_cost: parseFloat(it.receive_cost),
        purchase_unit_factor: parseFloat(it.purchase_unit_factor || '1'),
        ...(it.perishable
          ? {
              lot_number: it.lot_number || null,
              expiry_date: it.expiry_date || null,
              manufacture_date: it.manufacture_date || null,
              location_id: it.location_id || null,
            }
          : {}),
        ...(it.serialized
          ? {
              serial_numbers: (Array.isArray(it.serial_numbers) ? (it.serial_numbers as string[]) : []).filter(Boolean),
            }
          : {}),
      }))
    const res = await fetch(`/api/admin/inventory/po/${receiveMode.po.id}/receive`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...lockHeaders('po_receive', receiveMode.po.id) },
      body: JSON.stringify({
        items,
        notes: receiveNotes,
        ...(receiveWarehouseId ? { warehouse_id: receiveWarehouseId } : {}),
      }),
    })
    const json = await res.json()
    setReceiveSaving(false)
    if (res.status === 423) receiveLock.markLocked()
    if (json.success) {
      // Clear the autosaved draft for this PO now that it's received.
      try {
        localStorage.removeItem(`po_receive_draft:${receiveMode.po.id}`)
      } catch {}
      // Delete the server-side draft + close the session as 'save' (no rollback).
      void fetch(`/api/admin/inventory/po/${receiveMode.po.id}/receive/draft`, {
        method: 'DELETE',
        credentials: 'include',
      }).catch(() => {})
      const sid = receiveSessionIdRef.current
      if (sid) {
        void fetch(`/api/admin/editor-sessions/${sid}/close`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ action: 'save' }),
        }).catch(() => {})
        receiveSessionIdRef.current = null
      }
      setDraftRestored(false)
      // Stash received serials so labels can be printed from the PO list, then close.
      const receivedSerials = items.flatMap((it: any) => (Array.isArray(it.serial_numbers) ? it.serial_numbers : []))
      setLastReceivedSerials(receivedSerials)
      setReceiveMode(null)
      load()
      if (Array.isArray(json.warnings) && json.warnings.length) {
        showToast(json.warnings[0], 'error')
      }
      if (json.emailed === false) showToast(t('purchaseOrders.receive.notEmailed', { reason: String(json.emailError || '') }), 'warning')
    } else showToast(json.error || t('purchaseOrders.receive.failed'), 'error')
  }

  async function sendPO(id: string) {
    // Marking it sent emails the supplier, and it cannot go back to draft.
    const po = viewPO?.po.id === id ? viewPO.po : pos.find(p => p.id === id)
    const message = po?.supplier_email
      ? t('purchaseOrders.send.emailed', { number: po.po_number, email: po.supplier_email })
      : po?.po_number != null
        ? t('purchaseOrders.send.marked', { number: po.po_number })
        : t('purchaseOrders.send.markedThis')
    if (!(await confirm({ title: t('purchaseOrders.send.title'), message, confirmLabel: t('purchaseOrders.send.confirm') }))) return
    const res = await fetch(`/api/admin/inventory/po/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'sent' }),
    })
    const sent = await res.json().catch(() => ({}))
    if (!res.ok) showToast(sent.error || tc('status.failed'), 'error')
    // Sent either way; say so when the supplier's mail did not go.
    else if (sent.emailed === false) showToast(t('purchaseOrders.send.notEmailed', { reason: String(sent.emailError || '') }), 'warning')
    load()
    if (viewPO?.po.id === id) {
      const res = await fetch(`/api/admin/inventory/po/${id}?view=1`)
      const json = await res.json()
      setViewPO({ po: json.purchase_order, items: json.items || [], grns: json.grns || [] })
    }
  }

  async function cancelPO(id: string) {
    const ok = await confirm({
      title: t('purchaseOrders.cancel.title'),
      message: t('purchaseOrders.cancel.message'),
      variant: 'danger',
      confirmLabel: t('purchaseOrders.mobile.cancelPo'),
      cancelLabel: t('purchaseOrders.cancel.keep'),
    })
    if (!ok) return
    await fetch(`/api/admin/inventory/po/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'cancelled' }),
    })
    load()
    if (viewPO?.po.id === id) setViewPO(null)
  }

  // cancelPO asks first itself, so Cancel is not a `danger` action.
  const rowActions = (po: PO): RowAction[] => [
    { key: 'view', kind: 'view', onSelect: () => openPO(po.id) },
    { key: 'send', kind: 'send', variant: 'accent', onSelect: () => sendPO(po.id), hidden: !canWrite || po.status !== 'draft' },
    { key: 'receive', label: t('purchaseOrders.list.receive'), icon: PackageCheck, variant: 'accent', onSelect: () => openReceive(po.id), hidden: !canWrite || !['sent', 'partial'].includes(po.status) },
    {
      key: 'email',
      kind: 'email',
      label: t('purchaseOrders.list.sendEmailTo', { email: String(po.supplier_email) }),
      onSelect: () => sendPOEmail(po),
      busy: sendingEmailId === po.id,
      disabled: sendingEmailId === po.id,
      hidden: !canWrite || !po.supplier_email,
    },
    { key: 'cancel', label: tc('actions.cancel'), icon: Ban, variant: 'danger', onSelect: () => cancelPO(po.id), hidden: !canWrite || po.status !== 'draft' },
  ]

  // Over every PO the filters match (from the list's first page), not just the loaded rows.
  const openCount = summary?.open ?? 0
  const pendingValue = summary?.open_value ?? 0

  if (receiveMode) {
    return (
      <div className="space-y-5 max-md:space-y-4">
        <DetailHeader
          title={t('purchaseOrders.receive.title', { number: receiveMode.po.po_number })}
          subtitle={t('purchaseOrders.receive.supplier', { name: receiveMode.po.supplier_name })}
          actions={
          <>
          {!receiveLock.readOnly && receiveItems.some(r => r.serialized) && (
            <button
              type="button"
              onClick={() => setSerialCamera(true)}
              aria-label={t('purchaseOrders.receive.scanCamera')}
              title={t('purchaseOrders.receive.scanCamera')}
              className="relative hit-44 inline-flex h-control w-control items-center justify-center rounded-lg border border-accent-500 text-accent-500 md:hidden"
            >
              <ScanBarcode className="h-4 w-4" aria-hidden />
            </button>
          )}
          <button
            type="button"
            onClick={() => setScanSerials(v => !v)}
            title={scanSerials ? t('purchaseOrders.receive.scanOnHint') : t('purchaseOrders.receive.scanOffHint')}
            className={`control-md hidden md:inline-flex border transition-colors ${scanSerials ? 'border-accent-500 bg-accent-500/5 text-accent-500' : 'border-border-default text-foreground-muted hover:bg-surface-secondary'}`}
          >
            <ScanBarcode className="w-3.5 h-3.5" />
            {scanSerials ? t('purchaseOrders.receive.scanOn') : t('purchaseOrders.receive.scanOff')}
          </button>
          </>
          }
        />
        <CameraScanDialog
          open={serialCamera}
          onClose={() => setSerialCamera(false)}
          onCode={async code => {
            fillNextSerial(code)
            return null
          }}
          title={t('purchaseOrders.receive.cameraTitle')}
        />
        <DraftLockBanner lock={receiveLock} scope="inventory:write" />
        {draftRestored && (
          <div className="flex items-center gap-3 px-4 py-2.5 rounded-lg border border-amber-500/40 bg-amber-500/5">
            <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <p className="text-sm text-foreground flex-1">
              {t('purchaseOrders.receive.restored')}
            </p>
          </div>
        )}
        <LockedFieldset readOnly={receiveLock.readOnly} className="bg-surface-elevated rounded-xl border border-border-default overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table-stack w-full text-sm">
              <thead className="bg-surface-secondary border-b border-border-default">
                <tr>
                  <th className="px-2 md:px-4 py-3 text-start text-xs font-semibold text-foreground-secondary uppercase tracking-wide">
                    {t('purchaseOrders.detail.product')}
                  </th>
                  <th className="px-2 md:px-4 py-3 text-end text-xs font-semibold text-foreground-secondary uppercase tracking-wide">
                    {t('purchaseOrders.receive.ordered')}
                  </th>
                  <th className="hidden md:table-cell px-2 md:px-4 py-3 text-end text-xs font-semibold text-foreground-secondary uppercase tracking-wide">
                    {t('purchaseOrders.receive.prevReceived')}
                  </th>
                  <th className="px-2 md:px-4 py-3 text-end text-xs font-semibold text-foreground-secondary uppercase tracking-wide">
                    {t('purchaseOrders.receive.receiveNow')}
                  </th>
                  <th className="px-2 md:px-4 py-3 text-end text-xs font-semibold text-foreground-secondary uppercase tracking-wide">
                    {signLabel(t('purchaseOrders.receive.unitCost'), currency)}
                  </th>
                  {receiveTax && (
                    <th className="hidden md:table-cell px-2 md:px-4 py-3 text-end text-xs font-semibold text-foreground-secondary uppercase tracking-wide">
                      {t('purchaseOrders.detail.taxPct')}
                    </th>
                  )}
                  <th className="hidden md:table-cell px-2 md:px-4 py-3 text-end text-xs font-semibold text-foreground-secondary uppercase tracking-wide">
                    {signLabel(t('purchaseOrders.receive.lineTotal'), currency)}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-default">
                {receiveItems.map((it, idx) => {
                  const factor = parseFloat(it.purchase_unit_factor || '1')
                  const baseLabel = poBaseUnitLabel(it, t)
                  const puLabel = it.purchase_unit || baseLabel
                  const orderedInPu =
                    factor > 1 ? Math.round((parseFloat(it.quantity) / factor) * 1000) / 1000 : parseFloat(it.quantity)
                  const prevInPu =
                    factor > 1
                      ? Math.round((parseFloat(it.quantity_received || '0') / factor) * 1000) / 1000
                      : parseFloat(it.quantity_received || '0')
                  return (
                    <React.Fragment key={it.id}>
                      <tr className="hover:bg-surface-secondary/50 transition-colors">
                        <td className="px-2 md:px-4 py-3 text-foreground">
                          <p className="font-medium">
                            {it.product_name}
                            {it.variant_name && (
                              <span className="text-foreground-secondary font-normal"> / {it.variant_name}</span>
                            )}
                          </p>
                          {it.sku && (
                            <p className="text-xs text-foreground-muted font-mono mt-0.5 inline-flex max-w-full items-center gap-1">
                              <span className="min-w-0 break-all"><Ltr>{it.sku}</Ltr></span>
                              <CopySku sku={it.sku} />
                            </p>
                          )}
                          {it.purchase_unit && factor > 1 && (
                            <p className="text-xs text-foreground-muted mt-0.5">
                              1 {it.purchase_unit} = {factor} {baseLabel}
                            </p>
                          )}
                          {it.perishable && (
                            <span className={`mt-1 ${badgeCls('amber')}`}>
                              {t('purchaseOrders.receive.perishable')}
                            </span>
                          )}
                          {it.serialized && (
                            <span className={`mt-1 ${badgeCls('blue')}`}>
                              {t('purchaseOrders.receive.serialized')}
                            </span>
                          )}
                        </td>
                        <td data-label={t('purchaseOrders.receive.ordered')} className="px-2 md:px-4 py-3 text-end tabular-nums text-foreground-secondary">
                          {orderedInPu}
                          {puLabel && <span className="text-xs text-foreground-muted ms-1">{puLabel}</span>}
                          {prevInPu > 0 && <span className="block text-xs text-foreground-muted md:hidden">{t('purchaseOrders.receive.qtyReceived', { qty: String(prevInPu) })}</span>}
                        </td>
                        {/* !hidden beats table-stack: phones show it in the Ordered cell */}
                        <td className="hidden max-md:!hidden md:table-cell px-2 md:px-4 py-3 text-end tabular-nums text-foreground-secondary">
                          {prevInPu}
                          {puLabel && <span className="text-xs text-foreground-muted ms-1">{puLabel}</span>}
                        </td>
                        <td data-label={t('purchaseOrders.receive.receiveNow')} className="px-2 md:px-4 py-3 text-end align-middle">
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            <input
                              type="number"
                              min="0"
                              step="0.001"
                              className="w-16 md:w-24 field-compact border border-border-default bg-surface text-foreground text-end focus:outline-none focus:ring-2 focus:ring-secondary-500 focus:border-transparent"
                              value={it.receive_qty}
                              onChange={e =>
                                setReceiveItems(items =>
                                  items.map((r, i) => (i === idx ? { ...r, receive_qty: e.target.value } : r))
                                )
                              }
                            />
                            {puLabel && <span className="text-xs text-foreground-muted">{puLabel}</span>}
                            {factor > 1 && parseFloat(it.receive_qty) > 0 && (
                              <span className="text-xs text-foreground-muted">
                                = {Math.round(parseFloat(it.receive_qty) * factor * 1000) / 1000} {baseLabel}
                              </span>
                            )}
                          </div>
                        </td>
                        <td data-label={signLabel(t('purchaseOrders.receive.unitCost'), currency)} className="px-2 md:px-4 py-3 text-end align-middle">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            className="w-20 md:w-28 field-compact border border-border-default bg-surface text-foreground text-end focus:outline-none focus:ring-2 focus:ring-secondary-500 focus:border-transparent"
                            value={it.receive_cost}
                            onChange={e =>
                              setReceiveItems(items =>
                                items.map((r, i) => (i === idx ? { ...r, receive_cost: e.target.value } : r))
                              )
                            }
                          />
                        </td>
                        {receiveTax && (
                          <td data-label={t('purchaseOrders.detail.taxPct')} className="hidden md:table-cell px-2 md:px-4 py-3 text-end tabular-nums text-foreground-secondary align-middle">
                            {parseFloat(it.tax_rate || '0') > 0 ? `${it.tax_rate}%` : '—'}
                          </td>
                        )}
                        <td data-label={signLabel(t('purchaseOrders.receive.lineTotal'), currency)} className="hidden md:table-cell px-2 md:px-4 py-3 text-end tabular-nums text-foreground align-middle">
                          {(() => {
                            const qty = parseFloat(it.receive_qty) || 0
                            const cost = parseFloat(it.receive_cost) || 0
                            const tax = parseFloat(it.tax_rate || '0')
                            if (!qty || !cost) return '—'
                            const baseQty = qty * factor
                            const lineTotal = baseQty * cost * (1 + tax / 100)
                            return exact(lineTotal)
                          })()}
                        </td>
                      </tr>
                      {it.perishable && (
                        <tr className="bg-amber-500/5 border-t border-amber-500/20">
                          <td colSpan={receiveCols} className="px-2 md:px-4 py-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-start">
                              <div>
                                <label className={labelCls}>
                                  {t('purchaseOrders.receive.expiryDate')} <span className="text-red-500">*</span>
                                </label>
                                <DatePicker
                                  value={it.expiry_date}
                                  onChange={v =>
                                    setReceiveItems(items =>
                                      items.map((r, i) => (i === idx ? { ...r, expiry_date: v } : r))
                                    )
                                  }
                                />
                              </div>
                              <div>
                                <label className={labelCls}>{t('purchaseOrders.receive.manufactureDate')}</label>
                                <DatePicker
                                  value={it.manufacture_date}
                                  onChange={v =>
                                    setReceiveItems(items =>
                                      items.map((r, i) => (i === idx ? { ...r, manufacture_date: v } : r))
                                    )
                                  }
                                />
                              </div>
                              <div>
                                <label className={labelCls}>{t('purchaseOrders.receive.lotNumber')}</label>
                                <div className="flex gap-1">
                                  <input
                                    type="text"
                                    placeholder={t('purchaseOrders.receive.optional')}
                                    className={inputCls + ' min-w-0 flex-1'}
                                    value={it.lot_number}
                                    onChange={e =>
                                      setReceiveItems(items =>
                                        items.map((r, i) => (i === idx ? { ...r, lot_number: e.target.value } : r))
                                      )
                                    }
                                  />
                                  <button
                                    type="button"
                                    title={t('purchaseOrders.receive.regenerateLot')}
                                    aria-label={t('purchaseOrders.receive.regenerateLot')}
                                    onClick={() => {
                                      const autoLot = generateLotNumber(it.sku || it.product_sku)
                                      setReceiveItems(items =>
                                        items.map((r, i) => (i === idx ? { ...r, lot_number: autoLot } : r))
                                      )
                                    }}
                                    className="relative hit-44 inline-flex shrink-0 items-center px-2 h-control-sm rounded border border-border-default bg-surface hover:bg-surface-elevated text-foreground-muted hover:text-foreground transition-colors text-xs"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                              <div className="self-start">
                                <label className={labelCls}>{t('purchaseOrders.receive.shelfLocation')}</label>
                                <AdminSelect
                                  id={`location-${idx}`}
                                  value={it.location_id}
                                  onChange={v =>
                                    setReceiveItems(items =>
                                      items.map((r, i) => (i === idx ? { ...r, location_id: v } : r))
                                    )
                                  }
                                  sm
                                  options={[
                                    { value: '', label: t('purchaseOrders.receive.none') },
                                    ...shelfLocations.map(sl => ({ value: sl.id, label: sl.display_code })),
                                  ]}
                                />
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                      {it.serialized &&
                        parseFloat(it.receive_qty) > 0 &&
                        (() => {
                          const needed = serialsRequired(it)
                          const serials: string[] = Array.isArray(it.serial_numbers)
                            ? (it.serial_numbers as string[])
                            : []
                          const entered = serials.filter(Boolean).length
                          const serialSku = it.sku || it.product_sku
                          const autoSerial = () => generateSerialNumber(serialSku)
                          const updateSerial = (slotIdx: number, val: string) =>
                            setReceiveItems(items =>
                              items.map((r, i) => {
                                if (i !== idx) return r
                                const arr = [...(r.serial_numbers as string[])]
                                arr[slotIdx] = val
                                return { ...r, serial_numbers: arr }
                              })
                            )
                          return (
                            <tr className="bg-blue-500/5 border-t border-blue-500/20">
                              <td colSpan={receiveCols} className="px-2 md:px-4 py-3">
                                <div>
                                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                                    <label className={labelCls + ' mb-0'}>
                                      {t('purchaseOrders.receive.serialNumbers')}
                                      <span className="ms-1 text-foreground-muted font-normal">
                                        {t('purchaseOrders.receive.required', { count: needed })}
                                      </span>
                                    </label>
                                    <div className="flex flex-wrap items-center gap-2">
                                      {entered === needed ? (
                                        <span className="text-xs text-green-600 dark:text-green-400">
                                          {t('purchaseOrders.receive.enteredDone', { entered, needed })}
                                        </span>
                                      ) : (
                                        <span className="text-xs text-amber-600 dark:text-amber-400">
                                          {t('purchaseOrders.receive.entered', { entered, needed })}
                                        </span>
                                      )}
                                      <button
                                        type="button"
                                        className="text-xs px-2 h-control-sm whitespace-nowrap rounded border border-border-default bg-surface-elevated hover:bg-surface-hover text-foreground-secondary"
                                        onClick={() =>
                                          setReceiveItems(items =>
                                            items.map((r, i) => {
                                              if (i !== idx) return r
                                              return { ...r, serial_numbers: generateSerialRun(serialSku, needed) }
                                            })
                                          )
                                        }
                                      >
                                        {t('purchaseOrders.receive.generateAll')}
                                      </button>
                                    </div>
                                  </div>
                                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                                    {Array.from({ length: needed }, (_, n) => (
                                      <div key={n} className="flex gap-1">
                                        <input
                                          ref={el => {
                                            serialInputRefs.current[`${idx}:${n}`] = el
                                          }}
                                          type="text"
                                          placeholder={autoSerial()}
                                          className={inputCls + ' font-mono text-xs flex-1 min-w-0'}
                                          value={serials[n] ?? ''}
                                          onChange={e => updateSerial(n, e.target.value)}
                                          onKeyDown={e => {
                                            if (e.key === 'Enter') {
                                              e.preventDefault()
                                              focusNextSerial(`${idx}:${n}`)
                                            }
                                          }}
                                        />
                                        <button
                                          type="button"
                                          title={t('purchaseOrders.receive.autoGenerate')}
                                          className="shrink-0 text-xs px-1.5 rounded border border-border-default bg-surface-elevated hover:bg-surface-hover text-foreground-secondary"
                                          onClick={() => updateSerial(n, autoSerial())}
                                        >
                                          {t('purchaseOrders.receive.auto')}
                                        </button>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )
                        })()}
                    </React.Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        </LockedFieldset>
        {editWarehouses.length > 0 && (
          <LockedFieldset readOnly={receiveLock.readOnly}>
            <label className={labelCls}>
              {t.rich('purchaseOrders.receive.warehouse', {
                hint: chunks => <span className="text-foreground-muted font-normal">{chunks}</span>,
              })}
            </label>
            <AdminSelect
              value={receiveWarehouseId}
              onChange={setReceiveWarehouseId}
              options={[{ value: '', label: t('purchaseOrders.receive.none') }, ...editWarehouses.map(w => ({ value: w.id, label: w.name }))]}
            />
            {receiveWarehouseId && (
              <p className="mt-1 text-xs text-foreground-muted">
                {t('purchaseOrders.receive.warehouseNote')}
              </p>
            )}
          </LockedFieldset>
        )}
        <LockedFieldset readOnly={receiveLock.readOnly}>
          <label className={labelCls}>{t('purchaseOrders.orderForm.notes')}</label>
          <textarea
            className={inputCls}
            rows={2}
            value={receiveNotes}
            onChange={e => setReceiveNotes(e.target.value)}
          />
        </LockedFieldset>
        <FormFooter
          lock={receiveLock}
          cancel={cancelReceive}
          discard={
            draftRestored
              ? async () => {
                  // The server draft too, or reopening restores it again.
                  const r = await fetch(`/api/admin/inventory/po/${receiveMode.po.id}/receive/draft`, { method: 'DELETE', credentials: 'include' })
                  if (!r.ok) return showToast((await r.json().catch(() => ({}))).error || t('purchaseOrders.receive.discardFailed'), 'error')
                  try {
                    localStorage.removeItem(`po_receive_draft:${receiveMode.po.id}`)
                  } catch {}
                  setDraftRestored(false)
                  openReceive(receiveMode.po.id)
                }
              : undefined
          }
        >
          <FormButton type="button" variant="secondary" icon={FilePen} onClick={saveDraftAndExit} disabled={receiveSaving}>
            {t('purchaseOrders.receive.saveAsDraft')}
          </FormButton>
          <FormButton type="button" icon={PackageCheck} onClick={submitReceive} pending={receiveSaving} pendingLabel={tc('status.saving')}>
            {t('purchaseOrders.receive.confirmReceipt')}
          </FormButton>
        </FormFooter>
      </div>
    )
  }

  if (viewPO) {
    return (
      <div className="space-y-5 max-md:space-y-4">
        <DetailHeader
          title={<span className="font-mono"><Ltr>{viewPO.po.po_number}</Ltr></span>}
          subtitle={t('purchaseOrders.receive.supplier', { name: viewPO.po.supplier_name })}
          status={
            <>
              <StatusBadge status={viewPO.po.status} map={statusMap} />
              {poDaysLate(viewPO.po, storeDay) > 0 && <span className={badgeCls('red')}>{t('purchaseOrders.detail.daysOverdue', { days: poDaysLate(viewPO.po, storeDay) })}</span>}
            </>
          }
          secondary={[{ key: 'back', label: tc('actions.back'), icon: ChevronLeft, onClick: () => setViewPO(null) }]}
          actions={
          <>
            <ShareMenu record={{ kind: 'purchase_order', id: viewPO.po.id }} title={viewPO.po.po_number} />
            {viewPO.po.view_token && (
              <a
                href={documentUrlForLocation('purchaseorder', window.location, viewPO.po.view_token)}
                target="_blank"
                rel="noopener noreferrer"
                className={`${btnSecondary} ${phoneIcon}`}
              >
                <FileText aria-hidden className="h-4 w-4 md:hidden" />
                {t('purchaseOrders.detail.openDocument')}
              </a>
            )}
            <RequireWrite scope="inventory">
              <Link href={ap(`/admin/purchase-orders/new?duplicate=${viewPO.po.id}`)} className={`${btnSecondary} ${phoneIcon}`}>
                <Copy aria-hidden className="h-4 w-4 md:hidden" />
                {t('purchaseOrders.detail.duplicate')}
              </Link>
            </RequireWrite>
          </>
          }
        />
        <WidgetArea area="purchase_orders.list.kpis">
          <Kpi label={t('purchaseOrders.detail.subtotal')} value={exact(parseFloat(viewPO.po.subtotal))} />
          {poTax && <Kpi label={t('purchaseOrders.detail.tax')} value={exact(parseFloat(viewPO.po.tax_amount))} />}
          <Kpi label={t('purchaseOrders.mobile.total')} value={exact(parseFloat(viewPO.po.total_amount))} highlight />
        </WidgetArea>
        <POProgress items={viewPO.items} />
        {['draft', 'sent', 'partial'].includes(viewPO.po.status) && (
          <RequireWrite scope="inventory">
            <ExpectedDateEditor
              poId={viewPO.po.id}
              value={viewPO.po.expected_date ? String(viewPO.po.expected_date).slice(0, 10) : ''}
              onSaved={v => {
                setViewPO(cur => (cur ? { ...cur, po: { ...cur.po, expected_date: v || null } } : cur))
                load()
              }}
            />
          </RequireWrite>
        )}
        <Card title={t('purchaseOrders.detail.details')}>
          <Fields cols={3}>
            <Field label={t('purchaseOrders.orderForm.supplier')} value={viewPO.po.supplier_name} />
            <Field label={t('purchaseOrders.orderForm.orderDate')} value={formatDate(viewPO.po.order_date)} />
            <Field label={t('purchaseOrders.mobile.expected')} value={viewPO.po.expected_date ? formatDate(viewPO.po.expected_date) : null} />
            {viewPO.po.notes && <Field label={t('purchaseOrders.orderForm.notes')} value={<span className="whitespace-pre-wrap">{viewPO.po.notes}</span>} span={3} />}
          </Fields>
        </Card>
        <div className="bg-surface-elevated rounded-xl border border-border-default overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table-stack w-full text-sm">
              <thead className="bg-surface-secondary border-b border-border-default">
                <tr>
                  <th className="px-2 sm:px-4 py-3 text-start text-xs font-semibold text-foreground-secondary uppercase tracking-wide">
                    {t('purchaseOrders.detail.product')}
                  </th>
                  <th className="px-2 sm:px-4 py-3 text-start text-xs font-semibold text-foreground-secondary uppercase tracking-wide hidden sm:table-cell">
                    {/* i18n-ignore */}
                    SKU
                  </th>
                  <th className="px-2 sm:px-4 py-3 text-end text-xs font-semibold text-foreground-secondary uppercase tracking-wide">
                    {t('purchaseOrders.detail.qty')}
                  </th>
                  <th className="px-2 sm:px-4 py-3 text-end text-xs font-semibold text-foreground-secondary uppercase tracking-wide">
                    {t('purchaseOrders.detail.unitCost')}
                  </th>
                  {poTax && (
                    <th className="px-2 sm:px-4 py-3 text-end text-xs font-semibold text-foreground-secondary uppercase tracking-wide hidden sm:table-cell">
                      {t('purchaseOrders.detail.taxPct')}
                    </th>
                  )}
                  <th className="px-2 sm:px-4 py-3 text-end text-xs font-semibold text-foreground-secondary uppercase tracking-wide">
                    {t('purchaseOrders.mobile.total')}
                  </th>
                  <th className="px-2 sm:px-4 py-3 text-end text-xs font-semibold text-foreground-secondary uppercase tracking-wide">
                    {t('purchaseOrders.status.received')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-default">
                {viewPO.items.map(it => {
                  const factor = parseFloat(it.purchase_unit_factor || '1')
                  const baseLabel = poBaseUnitLabel(it, t)
                  const puLabel = it.purchase_unit || baseLabel
                  const qtyInPu =
                    factor > 1 ? Math.round((parseFloat(it.quantity) / factor) * 1000) / 1000 : parseFloat(it.quantity)
                  const recvInPu =
                    factor > 1
                      ? Math.round((parseFloat(it.quantity_received || '0') / factor) * 1000) / 1000
                      : parseFloat(it.quantity_received || '0')
                  const recvFull = recvInPu >= qtyInPu
                  const recvPartial = recvInPu > 0 && !recvFull
                  return (
                    <tr key={it.id} className="hover:bg-surface-secondary/50 transition-colors">
                      <td className="px-2 sm:px-4 py-3 text-foreground">
                        <p className="font-medium">
                          {it.product_name}
                          {it.variant_name && (
                            <span className="text-foreground-secondary font-normal"> / {it.variant_name}</span>
                          )}
                        </p>
                        {it.purchase_unit && (
                          <p className="text-xs text-foreground-muted mt-0.5">
                            {factor > 1 ? `1 ${it.purchase_unit} = ${factor} ${baseLabel}` : it.purchase_unit}
                          </p>
                        )}
                      </td>
                      <td data-label="SKU" className="px-2 sm:px-4 py-3 font-mono text-xs text-foreground-secondary hidden sm:table-cell">
                        <span className="inline-flex items-center gap-1">
                          {it.sku || '—'}
                          {it.sku && <CopySku sku={it.sku} />}
                        </span>
                      </td>
                      <td data-label={t('purchaseOrders.detail.qty')} className="px-2 sm:px-4 py-3 text-end tabular-nums text-foreground-secondary">
                        {qtyInPu}
                        {puLabel && <span className="text-xs text-foreground-muted ms-1">{puLabel}</span>}
                      </td>
                      <td data-label={t('purchaseOrders.detail.unitCost')} className="px-2 sm:px-4 py-3 text-end tabular-nums text-foreground">{unitCost(parseFloat(it.unit_cost))}</td>
                      {poTax && (
                        <td data-label={t('purchaseOrders.detail.taxPct')} className="px-2 sm:px-4 py-3 text-end tabular-nums text-foreground-secondary hidden sm:table-cell">
                          {it.tax_rate}%
                        </td>
                      )}
                      <td data-label={t('purchaseOrders.mobile.total')} className="px-2 sm:px-4 py-3 text-end tabular-nums font-semibold text-foreground">
                        {exact(parseFloat(it.total_cost))}
                      </td>
                      <td data-label={t('purchaseOrders.status.received')} className="px-2 sm:px-4 py-3 text-end tabular-nums">
                        <span
                          className={`text-xs font-medium ${recvFull ? 'text-green-600 dark:text-green-400' : recvPartial ? 'text-amber-600 dark:text-amber-400' : 'text-foreground-secondary'}`}
                        >
                          {recvInPu} / {qtyInPu}
                          {puLabel && <span className="font-normal opacity-70 ms-1">{puLabel}</span>}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Receipt history */}
        {viewPO.grns.length > 0 && (
          <div>
            <h4 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-2">{t('purchaseOrders.detail.receiptHistory')}</h4>
            <div className="space-y-3">
              {viewPO.grns.map((grn: any) => {
                const grnItems: any[] = grn.grn_items || []
                return (
                  <div
                    key={grn.id}
                    className="bg-surface-elevated rounded-xl border border-border-default overflow-hidden"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2.5 bg-surface-secondary border-b border-border-default">
                      <div className="flex shrink-0 items-center gap-3">
                        <span className="font-mono text-xs font-semibold text-foreground"><Ltr>{grn.grn_number}</Ltr></span>
                        <span className="text-xs text-foreground-secondary">{formatDate(grn.received_date)}</span>
                      </div>
                      {grn.notes && (
                        <span className="min-w-0 max-w-xs truncate text-xs italic text-foreground-muted" title={grn.notes}>{grn.notes}</span>
                      )}
                    </div>
                    <div className="divide-y divide-border-default">
                      {grnItems.map((gi: any, idx: number) => {
                        const matchItem = viewPO.items.find((it: POItem) => it.id === gi.po_item_id)
                        const factor = parseFloat(gi.purchase_unit_factor || '1')
                        const recvBase = parseFloat(gi.quantity_received || '0')
                        const recvPu = factor > 1 ? Math.round((recvBase / factor) * 1000) / 1000 : recvBase
                        const puLabel =
                          matchItem?.purchase_unit ||
                          poBaseUnitLabel(matchItem || { sell_unit_label: '', sell_unit_dimension: '' }, t)
                        const productLabel = matchItem ? grainLabel(matchItem) : t('purchaseOrders.detail.itemNumber', { number: idx + 1 })
                        const taxRate = parseFloat(gi.tax_rate ?? matchItem?.tax_rate ?? '0')
                        const costPerPu = gi.unit_cost ? parseFloat(gi.unit_cost) * factor * (1 + taxRate / 100) : null
                        return (
                          <div key={idx} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2 text-sm">
                            <span className="min-w-0 break-words text-foreground-secondary">{productLabel}</span>
                            <div className="ms-auto flex items-center gap-4 text-end tabular-nums">
                              <span className="text-foreground font-medium">
                                {recvPu}
                                <span className="text-xs text-foreground-muted ms-1">{puLabel}</span>
                              </span>
                              {costPerPu != null && (
                                <span className="text-foreground-secondary text-xs">
                                  @ {unitCost(costPerPu)}/{puLabel}
                                </span>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {viewPO.po.status === 'draft' && (
          <RequireWrite scope="inventory">
            <div className="flex flex-wrap gap-3 pt-2">
              <button className={btnPrimary} onClick={() => sendPO(viewPO.po.id)}>
                {t('purchaseOrders.detail.markSent')}
              </button>
              <button
                className="control-sm whitespace-nowrap font-medium bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20 transition-colors"
                onClick={() => cancelPO(viewPO.po.id)}
              >
                {t('purchaseOrders.mobile.cancelPo')}
              </button>
            </div>
          </RequireWrite>
        )}
        {['sent', 'partial'].includes(viewPO.po.status) && (
          <RequireWrite scope="inventory">
            <div className="flex gap-3 pt-2">
              <button
                className={btnPrimary}
                onClick={() => {
                  setViewPO(null)
                  openReceive(viewPO.po.id)
                }}
              >
                {t('purchaseOrders.detail.recordReceipt')}
              </button>
            </div>
          </RequireWrite>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-5 max-md:space-y-4">
      {lastReceivedSerials.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 px-4 py-3 rounded-xl border border-accent-500/40 bg-accent-500/5">
          <CheckCircle2 className="w-4 h-4 text-accent-500 shrink-0" />
          <p className="min-w-0 text-sm text-foreground flex-1">
            {t('purchaseOrders.list.serialsReceived', { count: lastReceivedSerials.length })}
          </p>
          <button
            type="button"
            onClick={printReceivedSerialLabels}
            className="px-3 h-control-sm whitespace-nowrap rounded-lg bg-accent-500 hover:bg-accent-600 text-white text-xs font-semibold transition-colors"
          >
            {t('purchaseOrders.list.printLabels')}
          </button>
          <button
            type="button"
            onClick={() => setLastReceivedSerials([])}
            className="relative hit-44 text-foreground-muted hover:text-foreground"
            title={t('purchaseOrders.list.dismiss')}
            aria-label={t('purchaseOrders.list.dismiss')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      <WidgetArea area="purchase_orders.list.kpis_2">
        <Kpi label={t('purchaseOrders.overview.kpi.openPos')} value={String(openCount)} sub={t('purchaseOrders.list.openSub')} />
        <Kpi label={t('purchaseOrders.list.pendingValue')} value={money0(pendingValue)} highlight />
      </WidgetArea>

      <div data-tour="purchaseOrders.filters">
      <ListFilters
        entity="purchase-orders"
        fields={PO_FIELDS}
        aliases={PO_ALIASES}
        search={PO_SEARCH}
        noun={t('purchaseOrders.noun')}
        tab="orders"
        exportable
      />
      </div>

      <ListBusy busy={loading} dim={!loading}>
      {loading ? (
        <LoadingTable columns={[...sortCols.map(c => c.label), t('purchaseOrders.mobile.actions')]} numeric={sortCols.filter(c => c.type === 'number').map(c => c.label)} />
      ) : (
        <div data-card="" className="bg-surface-elevated rounded-xl border border-border-default overflow-hidden" data-tour="purchaseOrders.table">
          <div className="md:hidden p-4 space-y-3">
            <MobileSort cols={sortCols} />
            {pos.length === 0 ? (
              <p className="py-8 text-center text-foreground-secondary text-sm">
                {filters ? t('purchaseOrders.list.emptyFiltered') : t('purchaseOrders.list.empty')}
              </p>
            ) : (
              <PurchaseOrdersMobileList
                pos={pos}
                statusBadge={STATUS_BADGE}
                sendingEmailId={sendingEmailId}
                onView={openPO}
                onSend={sendPO}
                onReceive={openReceive}
                onSendEmail={sendPOEmail}
                onCancel={cancelPO}
              />
            )}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-secondary border-b border-border-default">
                <tr>
                  <SortTh col={sortCols[0]} className={SORT_TH} />
                  <SortTh col={sortCols[1]} className={SORT_TH} />
                  <SortTh col={sortCols[2]} className={`${SORT_TH} hidden sm:table-cell`} />
                  <SortTh col={sortCols[3]} className={`${SORT_TH} hidden md:table-cell`} />
                  <SortTh col={sortCols[4]} align="right" className={`${SORT_TH} hidden lg:table-cell`} />
                  <SortTh col={sortCols[5]} align="right" className={SORT_TH} />
                  <SortTh col={sortCols[6]} className={SORT_TH} />
                  <th className={`${SORT_TH} text-end`}>
                    {t('purchaseOrders.mobile.actions')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-default">
                {pos.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-foreground-secondary text-sm">
                      {filters ? t('purchaseOrders.list.emptyFiltered') : t('purchaseOrders.list.empty')}
                    </td>
                  </tr>
                )}
                {pos.map(po => (
                  <tr key={po.id} className="hover:bg-surface-secondary/50 transition-colors">
                    <td className="px-4 py-3 font-mono text-xs font-medium">
                      <button
                        type="button"
                        onClick={() => openPO(po.id)}
                        className="text-accent-500 hover:underline cursor-pointer font-mono"
                      >
                        {po.po_number}
                      </button>
                    </td>
                    <td className="px-4 py-3 font-medium text-foreground">
                      <Link
                        href={ap(`/admin/suppliers/${po.supplier_id}/view`)}
                        className="hover:text-accent-500 hover:underline"
                      >
                        {po.supplier_name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-foreground-secondary whitespace-nowrap hidden sm:table-cell">
                      {formatDate(po.order_date)}
                    </td>
                    <td className="px-4 py-3 text-foreground-secondary whitespace-nowrap hidden md:table-cell">
                      {po.expected_date ? formatDate(po.expected_date) : '—'}
                      {poDaysLate(po, storeDay) > 0 && (
                        <span className={`ms-1.5 ${badgeCls('red')}`}>
                          {t('purchaseOrders.mobile.daysLate', { days: poDaysLate(po, storeDay) })}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-end tabular-nums text-foreground-secondary hidden lg:table-cell">
                      {po.item_count}
                    </td>
                    <td className="px-4 py-3 text-end tabular-nums font-semibold text-foreground">
                      {exact(parseFloat(po.total_amount))}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <StatusBadge status={po.status} map={statusMap} />
                      {po.lock && <span className="ms-1.5"><DraftLockBadge lock={po.lock} mine={po.lock.mine} /></span>}
                    </td>
                    <td className="px-4 py-3 text-end">
                      <RowActions actions={rowActions(po)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 pb-4">
            <InfiniteFooter shown={pos.length} control={list} noun={t('purchaseOrders.insights.noun')} />
          </div>
        </div>
      )}
      </ListBusy>
    </div>
  )
}
