'use client'

import { useState, useEffect, useRef, useMemo } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import Link from 'next/link'
import AdminTypeahead from '@/components/admin/AdminTypeahead'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import CopySku from '@/components/ui/CopySku'
import { useBarcodeScanner } from '@/hooks/useBarcodeScanner'
import { ap } from '@/lib/shared/admin-path'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { Dialog } from '@/components/admin/kit/dialog'
import { PageHeader } from '@/components/admin/kit/layout'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import { Badge } from '@/components/admin/kit/core'
import { FormButton, FormField, FormFooter, FormGrid, FormSection, TextInput, fieldInputCls } from '@/components/admin/kit/form'
import { useActionToast } from '@/components/admin/kit/toast'
import AutosaveStatusPill from '@/components/admin/AutosaveStatusPill'
import MobileEditBlock from '@/components/admin/MobileEditBlock'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { round3 } from '@/lib/shared/number-display'
import { useEditSession } from '@/hooks/useEditSession'
import { useDraftLock } from '@/hooks/useDraftLock'
import { DraftLockBanner, LockedFieldset } from '@/components/admin/kit/draft-lock'
import { assertDraftResponse, lockHeaders } from '@/lib/client/draft-lock-client'
import { useAutosaveDraft } from '@/hooks/useAutosaveDraft'
import { resnapshotPurchaseOrderSession } from './actions'
import { catalogueLine, exGstCost, expectedDate, lineTotal, poLeafKey, repriceLine } from '@/lib/purchasing/prefill'
import SupplierProductsPanel, { type CataloguePick } from './_components/SupplierProductsPanel'
import { PURCHASE_UNITS } from '@/lib/purchasing/purchase-units'
import Ltr from '@/components/ui/Ltr'

const inputCls = fieldInputCls
const labelCls = 'block text-xs font-medium text-foreground-secondary mb-1'
const btnPrimary =
  'control-sm border border-transparent bg-accent-500 hover:bg-accent-600 text-white font-medium transition-colors disabled:opacity-50'
const btnSecondary =
  'control-sm border border-border-default bg-surface hover:bg-surface-secondary text-foreground font-medium transition-colors'

type Supplier = { id: string; name: string; inter_state?: boolean }
type POSearchMode = 'name' | 'sku' | 'category' | 'scanner'

type POLineItem = {
  id: string
  product_id: string
  variant_id: string
  sub_variant_id: string
  product_name: string
  sku: string
  quantity: string
  tax_rate: string
  hsn_code: string
  mrp: number
  sell_unit_label: string
  sell_unit_dimension: string
  purchase_unit: string
  purchase_unit_factor: string
  line_total_incl_gst: string
  gst_inclusive: boolean
  supplier_sku?: string
  /** The supplier's price ex GST per base unit: the total follows the quantity until it is typed. */
  unit_cost_hint?: number
  total_touched?: boolean
  lead_time_days?: number | null
}

type PickerProduct = {
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
  name: string
  variant_name: string | null
  sku: string
  base_price: number | null
  gst_percentage: number | null
  hsn_code: string | null
  mrp: number | null
  sell_unit_label: string | null
  sell_unit_dimension: string | null
}

function newPOLineItem(): POLineItem {
  return {
    id: Math.random().toString(36).slice(2),
    product_id: '',
    variant_id: '',
    sub_variant_id: '',
    product_name: '',
    sku: '',
    quantity: '1',
    tax_rate: '0',
    hsn_code: '',
    mrp: 0,
    sell_unit_label: '',
    sell_unit_dimension: '',
    purchase_unit: '',
    purchase_unit_factor: '1',
    line_total_incl_gst: '',
    gst_inclusive: true,
  }
}

function decodePOLineItemId(encoded: string) {
  // po_line_items suggest encoding (src/app/api/admin/suggest/route.ts):
  // [0]product_id [1]variant_id [2]base_price [3]gst [4]hsn [5]mrp [6]inventory [7]sub_variant_id [8]discount
  const parts = encoded.split('|')
  return {
    product_id: parts[0],
    variant_id: parts[1] || '',
    sub_variant_id: parts[7] || '',
    tax_rate: parts[3] ? String(Math.round(parseFloat(parts[3]))) : '0',
    hsn_code: parts[4] || '',
    sell_unit_label: '',
    sell_unit_dimension: '',
  }
}

/** Stock is always in pc for count-dimension products; use sell_unit_label for others */
function poLineBaseLabel(
  it: Pick<POLineItem, 'sell_unit_label' | 'sell_unit_dimension'>,
  t: ReturnType<typeof useTranslations>
): string {
  if (!it.sell_unit_dimension || it.sell_unit_dimension === 'count') return t('purchaseOrders.unit.pc')
  return it.sell_unit_label || t('purchaseOrders.unit.units')
}

export default function NewPOPage() {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const fmt = useStoreFormatters()
  const india = useStoreIsIndia()
  const money0 = (n: number) => fmt.money(n, { fractionDigits: 0 })
  const fmtINR2 = (n: number) => fmt.number(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  // India keeps its rupee figures; abroad the store's currency.
  const money2 = (n: number) => (india ? `₹${fmtINR2(n)}` : fmt.money(n))
  // i18n-keys: admin.commerce.purchaseOrders.form.purchaseUnits.*
  const purchaseUnitOptions = PURCHASE_UNITS.map(u => ({ value: u.value, label: t(`purchaseOrders.form.purchaseUnits.${u.key}`) }))
  const router = useRouter()
  const searchParams = useSearchParams()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([])
  const [form, setForm] = useState({ supplier_id: '', order_date: '', expected_date: '', notes: '', status: 'draft' })
  const [lineItems, setLineItems] = useState<POLineItem[]>([newPOLineItem()])
  // No tax abroad: a line that comes in with a product's rate is repriced at 0%.
  useEffect(() => {
    if (!india && lineItems.some(it => it.tax_rate !== '0')) setLineItems(items => items.map(it => (it.tax_rate === '0' ? it : repriceLine({ ...it, tax_rate: '0' }))))
  }, [india, lineItems])

  // Deep-link preseed (scan → New PO): ?product=<id> seeds the first PO line.
  // Best-effort via the shared scan resolver; silent no-op if it can't resolve.
  const poSeededRef = useRef(false)
  useEffect(() => {
    if (poSeededRef.current) return
    const pid = searchParams.get('product')
    if (!pid) return
    poSeededRef.current = true
    const vid = searchParams.get('variant')
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch('/api/admin/scan/resolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ code: vid || pid }),
        })
        const data = await res.json().catch(() => ({}))
        const it = data?.item
        if (cancelled || !it || !it.product_id) return
        const seeded: POLineItem = {
          ...newPOLineItem(),
          product_id: it.product_id,
          variant_id: it.variant_id || '',
          sub_variant_id: it.sub_variant_id || '',
          product_name: it.variant_name ? `${it.name} — ${it.variant_name}` : it.name,
          sku: it.sku || '',
          tax_rate: it.gst_percentage != null ? String(Math.round(Number(it.gst_percentage))) : '0',
          hsn_code: it.hsn_code || '',
          mrp: Number(it.mrp) || 0,
          sell_unit_label: it.sell_unit_label || '',
          sell_unit_dimension: it.sell_unit_dimension || '',
        }
        setLineItems(prev => (prev.length === 1 && !prev[0].product_id ? [seeded] : [seeded, ...prev]))
      } catch {
        /* best-effort */
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [searchModes, setSearchModes] = useState<Record<string, POSearchMode>>({})
  const [nameInputs, setNameInputs] = useState<Record<string, string>>({})
  const [skuInputs, setSkuInputs] = useState<Record<string, string>>({})
  const [categoryIds, setCategoryIds] = useState<Record<string, string>>({})
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerItemId, setPickerItemId] = useState<string | null>(null)
  const [pickerCatId, setPickerCatId] = useState('')
  const [pickerSearch, setPickerSearch] = useState('')
  const [pickerResults, setPickerResults] = useState<PickerProduct[]>([])
  const [pickerLoading, setPickerLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const toast = useActionToast()
  const setError = (text: string) => text && toast.error(text)
  // Barcode scanning — default ON. A scan (SKU/barcode/GTIN/serial/lot, CR-terminated)
  // resolves to a product and adds/increments a PO line. captureInInputs so it fires
  // even while a form field is focused; the hook swallows the burst chars.
  const [scanEnabled, setScanEnabled] = useState(true)
  const setScanMsg = (m: { text: string; kind: 'ok' | 'err' }) => (m.kind === 'ok' ? toast.success(m.text) : toast.error(m.text))
  // Per-line Scanner mode input text, keyed by line id (predictive-search fields
  // drop chars mid-burst; a plain per-line scan field doesn't). data-scan-box so
  // the global keyboard-wedge hook ignores it (no double-add).
  const [scanInputs, setScanInputs] = useState<Record<string, string>>({})
  const lineItemsRef = useRef(lineItems)
  lineItemsRef.current = lineItems

  // Lines already on the PO, by leaf, for the supplier's product panel.
  const onPo = useMemo(
    () => new Set(lineItems.filter(it => it.product_id).map(it => poLeafKey(it.product_id, it.variant_id, it.sub_variant_id))),
    [lineItems]
  )
  function addFromCatalogue(picks: CataloguePick[]) {
    const kept = lineItemsRef.current.filter(it => it.product_id)
    const have = new Set(kept.map(it => poLeafKey(it.product_id, it.variant_id, it.sub_variant_id)))
    const fresh = picks
      .map(p => ({ ...newPOLineItem(), ...catalogueLine(p.row, p.qty), lead_time_days: p.row.lead_time_days }))
      .filter(l => !have.has(poLeafKey(l.product_id, l.variant_id, l.sub_variant_id)))
    if (!fresh.length) return
    setLineItems([...kept, ...fresh])
    toast.success(t('purchaseOrders.supplierProducts.addedToast', { count: fresh.length }))
  }

  // The expected date follows the longest supplier lead time on the order until it is picked by hand.
  const autoExpectedRef = useRef('')
  const maxLead = Math.max(0, ...lineItems.map(it => (it.product_id && Number(it.lead_time_days)) || 0))
  useEffect(() => {
    if (!maxLead || (form.expected_date && form.expected_date !== autoExpectedRef.current)) return
    const next = expectedDate(form.order_date, maxLead)
    autoExpectedRef.current = next
    if (next !== form.expected_date) setForm(f => ({ ...f, expected_date: next }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maxLead, form.order_date])

  // --- Draft wiring ---
  const [draftId, setDraftId] = useState<string | null>(null)
  const [draftLoaded, setDraftLoaded] = useState(false)
  const draftIdRef = useRef<string | null>(null)
  draftIdRef.current = draftId
  const hydratedRef = useRef(false)
  // Autosave bookkeeping — mirrors other draft editors so Cancel/Discard can wait on in-flight.
  const autosaveBlockedRef = useRef(false)
  const inFlightRef = useRef(false)
  const [savingDraft, setSavingDraft] = useState(false)
  const [discarding, setDiscarding] = useState(false)

  // Resume via ?draftId=<id> or open-or-create one on mount.
  useEffect(() => {
    let cancelled = false
    const resumeId = searchParams.get('draftId')
    async function hydrate(id: string): Promise<boolean> {
      try {
        const res = await fetch(`/api/admin/inventory/po/draft/${id}`, { credentials: 'include' })
        if (!res.ok) return false
        const { draft } = await res.json()
        if (cancelled || !draft) return false
        hydratedRef.current = true
        setForm({
          supplier_id: draft.supplier_id || '',
          order_date: draft.order_date ? String(draft.order_date).slice(0, 10) : '',
          expected_date: draft.expected_date ? String(draft.expected_date).slice(0, 10) : '',
          notes: draft.notes || '',
          status: draft.status || 'draft',
        })
        if (Array.isArray(draft.line_items) && draft.line_items.length > 0) {
          setLineItems(draft.line_items as POLineItem[])
        }
        return true
      } catch {
        return false
      }
    }
    ;(async () => {
      if (resumeId) {
        // Autosave stays off until the saved draft is in the form, so it can't be overwritten empty.
        const ok = await hydrate(resumeId)
        if (cancelled) return
        if (!ok) {
          showToast(t('purchaseOrders.form.loadDraftFailed'), 'error')
          router.replace(ap('/admin/purchase-orders?tab=drafts'))
          return
        }
        setDraftId(resumeId)
      } else {
        try {
          const res = await fetch('/api/admin/inventory/po/draft', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({}),
          })
          const j = await res.json()
          if (cancelled) return
          if (j?.id) {
            setDraftId(j.id)
            if (j.resumed) await hydrate(j.id)
          }
        } catch {
          /* non-fatal — editor still works without a draft */
        }
      }
      if (!cancelled) setDraftLoaded(true)
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ?duplicate=<poId> or ?supplier=&lines= (reorder suggestions) seed the form once the draft
  // is loaded. A draft already holding lines is only replaced after confirming.
  const prefillRef = useRef(false)
  useEffect(() => {
    if (!draftLoaded || prefillRef.current) return
    const dup = searchParams.get('duplicate')
    const lines = searchParams.get('lines')
    if (!dup && !lines) return
    prefillRef.current = true
    const qs = new URLSearchParams()
    if (dup) qs.set('duplicate', dup)
    else {
      qs.set('lines', lines!)
      const sup = searchParams.get('supplier')
      if (sup) qs.set('supplier', sup)
    }
    ;(async () => {
      try {
        const res = await fetch(`/api/admin/purchase-orders/prefill?${qs}`, { credentials: 'include' })
        const j = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(j.error || t('purchaseOrders.form.prefillFailed'))
        const seeded: POLineItem[] = (j.lines || []).map((l: Omit<POLineItem, 'id'>) => ({ ...newPOLineItem(), ...l }))
        if (!seeded.length) return
        if (lineItemsRef.current.some(it => it.product_id)) {
          const ok = await confirm({
            title: t('purchaseOrders.form.replaceTitle'),
            message: t('purchaseOrders.form.replaceMessage'),
            confirmLabel: t('purchaseOrders.form.replace'),
            cancelLabel: t('purchaseOrders.form.keepDraft'),
          })
          if (!ok) return
        }
        setForm(f => ({ ...f, supplier_id: j.supplier_id || f.supplier_id, notes: j.notes ?? f.notes }))
        setLineItems(seeded)
      } catch (e: any) {
        showToast(e.message, 'error')
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftLoaded])

  // The draft belongs to the admin editing it; others (or a handed-over creator) see it read-only.
  const lock = useDraftLock({ resourceType: 'po_new', resourceId: draftId })
  const edit = useEditSession({
    resourceType: 'po_new',
    resourceId: draftId,
    lock,
    onCancelled: () => {
      // Draft was rolled back by server (deleted on cancel). Go back to the list.
      router.push(ap('/admin/purchase-orders?tab=orders'))
    },
  })

  const autosave = useAutosaveDraft<{ form: typeof form; lineItems: POLineItem[] }>({
    save: async (value, signal) => {
      const id = draftIdRef.current
      if (!id) return
      inFlightRef.current = true
      try {
        const res = await fetch(`/api/admin/inventory/po/draft/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', ...lockHeaders('po_new', id) },
          credentials: 'include',
          signal,
          body: JSON.stringify({
            supplier_id: value.form.supplier_id || null,
            order_date: value.form.order_date || null,
            expected_date: value.form.expected_date || null,
            status: value.form.status || null,
            notes: value.form.notes || null,
            line_items: value.lineItems,
          }),
        })
        await assertDraftResponse(res, `HTTP ${res.status}`)
      } finally {
        inFlightRef.current = false
      }
    },
    enabled: () => !!draftIdRef.current && draftLoaded && !autosaveBlockedRef.current && !lock.readOnly,
    onLocked: (_err, unsaved) => lock.markLocked(unsaved),
  })

  // Trigger autosave whenever form or lineItems change (after the initial hydrate).
  const triggerRef = useRef(autosave.trigger)
  triggerRef.current = autosave.trigger
  useEffect(() => {
    if (!draftLoaded || !draftId) return
    triggerRef.current({ form, lineItems })
  }, [form, lineItems, draftLoaded, draftId])

  useEffect(() => {
    fetch('/api/admin/inventory/suppliers?limit=1000')
      .then(r => r.json())
      .then(j => setSuppliers(j?.suppliers || []))
    fetch('/api/categories')
      .then(r => r.json())
      .then(d => setCategories((d.categories || d || []).map((c: any) => ({ id: c.id, name: c.name }))))
  }, [])

  async function loadPickerProducts(catId: string, q: string) {
    if (!catId) return
    setPickerLoading(true)
    try {
      const params = new URLSearchParams({ limit: '10000', category_id: catId })
      if (q.trim()) params.set('q', q.trim())
      const res = await fetch(`/api/admin/labels/products?${params}`, { credentials: 'include' })
      const json = await res.json()
      setPickerResults(json?.products || [])
    } catch {
      setPickerResults([])
    } finally {
      setPickerLoading(false)
    }
  }

  function openPicker(itemId: string, catId: string) {
    setPickerItemId(itemId)
    setPickerCatId(catId)
    setPickerSearch('')
    setPickerResults([])
    setPickerOpen(true)
    loadPickerProducts(catId, '')
  }

  function mergeOrReplaceLineItem(targetItemId: string, populated: POLineItem): POLineItem[] {
    if (!populated.product_id) {
      return lineItems.map(it => (it.id === targetItemId ? populated : it))
    }
    const dupIdx = lineItems.findIndex(
      it =>
        it.id !== targetItemId &&
        it.product_id === populated.product_id &&
        (it.variant_id || '') === (populated.variant_id || '')
    )
    if (dupIdx === -1) {
      return lineItems.map(it => (it.id === targetItemId ? populated : it))
    }
    const addQty = parseFloat(String(populated.quantity)) || 1
    return lineItems
      .map((it, i) => {
        if (i === dupIdx) {
          const existing = parseFloat(String(it.quantity)) || 0
          return { ...it, quantity: String(round3(existing + addQty)) }
        }
        return it
      })
      .filter(it => it.id !== targetItemId)
  }

  // ── Barcode scan (SKU / barcode / GTIN / serial / lot → add PO line) ────────
  // A PO is a purchase order (incoming stock), so ANY resolved code just adds/
  // increments the product line — no serial-uniqueness rejection (serials are
  // assigned at receive, not order). Resolve returns `item` (product/variant/batch)
  // or `serial`; both carry product_id/variant_id/sub_variant_id + name/sku.
  async function handlePoScan(code: string) {
    try {
      const res = await fetch('/api/admin/scan/resolve', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.kind === 'not_found' || (!data.item && !data.serial)) {
        setScanMsg({ text: t('purchaseOrders.form.noProduct', { code }), kind: 'err' })
        return
      }
      const s = data.kind === 'serial' ? data.serial : data.item
      const name = s.name || s.product_name
      const displayName = s.variant_name ? `${name} — ${s.variant_name}` : name
      // Target the first blank line, else append a fresh one to merge into.
      const cur = lineItemsRef.current
      let targetId = cur.find(it => !it.product_id)?.id
      let base: POLineItem[] = cur
      if (!targetId) {
        const blank = newPOLineItem()
        base = [...cur, blank]
        targetId = blank.id
      }
      const target = base.find(it => it.id === targetId)!
      const populated: POLineItem = {
        ...target,
        product_id: s.product_id,
        product_name: displayName,
        sku: s.sku || s.variant_sku || s.product_sku || '',
        variant_id: s.variant_id || '',
        sub_variant_id: s.sub_variant_id || '',
        tax_rate: s.gst_percentage != null ? String(Math.round(Number(s.gst_percentage))) : target.tax_rate || '0',
        hsn_code: s.hsn_code || target.hsn_code || '',
        mrp: Number(s.mrp) || target.mrp || 0,
        sell_unit_label: s.sell_unit_label || target.sell_unit_label || '',
        sell_unit_dimension: s.sell_unit_dimension || target.sell_unit_dimension || '',
      }
      if (!populated.product_id) return
      // Always increment on duplicate (PO orders quantities; no serial uniqueness).
      const dupIdx = base.findIndex(
        it =>
          it.id !== targetId &&
          it.product_id === populated.product_id &&
          (it.variant_id || '') === (populated.variant_id || '')
      )
      if (dupIdx === -1) {
        setLineItems(base.map(it => (it.id === targetId ? populated : it)))
      } else {
        const addQty = parseFloat(String(populated.quantity)) || 1
        setLineItems(
          base
            .map((it, i) =>
              i === dupIdx ? { ...it, quantity: String(round3((parseFloat(String(it.quantity)) || 0) + addQty)) } : it
            )
            .filter(it => it.id !== targetId)
        )
      }
      setScanMsg({ text: `✓ ${displayName}`, kind: 'ok' })
    } catch {
      setScanMsg({ text: t('purchaseOrders.form.scanFailed'), kind: 'err' })
    }
  }

  useBarcodeScanner({ onScan: handlePoScan, enabled: scanEnabled && !lock.readOnly, captureInInputs: true })

  // Per-line Scanner mode: resolve the scanned code and FILL this line (it.id),
  // then auto-append a fresh blank line (also in Scanner mode) so the operator can
  // keep scanning continuously. Mirrors applyPickerProduct's fill path.
  async function fillScanLine(itemId: string, code: string) {
    const trimmed = code.trim()
    if (!trimmed) return
    const target = lineItems.find(it => it.id === itemId)
    if (!target) return
    try {
      const res = await fetch('/api/admin/scan/resolve', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: trimmed }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.kind === 'not_found' || (!data.item && !data.serial)) {
        setScanMsg({ text: t('purchaseOrders.form.noProduct', { code: trimmed }), kind: 'err' })
        // Clear this line's scan field so the operator can immediately re-scan.
        setScanInputs(p => {
          const n = { ...p }
          delete n[itemId]
          return n
        })
        return
      }
      const s = data.kind === 'serial' ? data.serial : data.item
      const name = s.name || s.product_name
      const displayName = s.variant_name ? `${name} — ${s.variant_name}` : name
      const populated: POLineItem = {
        ...target,
        product_id: s.product_id,
        product_name: displayName,
        sku: s.sku || s.variant_sku || s.product_sku || '',
        variant_id: s.variant_id || '',
        sub_variant_id: s.sub_variant_id || '',
        tax_rate: s.gst_percentage != null ? String(Math.round(Number(s.gst_percentage))) : target.tax_rate || '0',
        hsn_code: s.hsn_code || target.hsn_code || '',
        mrp: Number(s.mrp) || target.mrp || 0,
        sell_unit_label: s.sell_unit_label || target.sell_unit_label || '',
        sell_unit_dimension: s.sell_unit_dimension || target.sell_unit_dimension || '',
      }
      if (!populated.product_id) return
      // Fill/merge this line, then append a fresh blank line in Scanner mode so the
      // next scan has somewhere to land without the operator adding a line manually.
      const merged = mergeOrReplaceLineItem(itemId, populated)
      const blank = newPOLineItem()
      setLineItems([...merged, blank])
      setSearchModes(p => ({ ...p, [blank.id]: 'scanner' }))
      setScanInputs(p => {
        const n = { ...p }
        delete n[itemId]
        return n
      })
      prefillPurchaseUnit(itemId, s.product_id, s.variant_id || '', s.sub_variant_id || '')
      setScanMsg({ text: `✓ ${displayName}`, kind: 'ok' })
    } catch {
      setScanMsg({ text: t('purchaseOrders.form.scanFailed'), kind: 'err' })
    }
  }


  // Prefill a line's base unit (from the product's stored sell unit) and its purchase
  // unit + factor (from the remembered supplier+product conversion). Base unit loads
  // regardless of supplier; the purchase-unit conversion needs a supplier. Only fills
  // fields still at their default so a manual entry is never clobbered.
  async function prefillPurchaseUnit(itemId: string, productId: string, variantId: string, subVariantId: string) {
    if (!productId) return
    try {
      const params = new URLSearchParams({ product_id: productId })
      if (form.supplier_id) params.set('supplier_id', form.supplier_id)
      if (variantId) params.set('variant_id', variantId)
      if (subVariantId) params.set('sub_variant_id', subVariantId)
      const res = await fetch(`/api/admin/inventory/po/purchase-unit?${params}`, { credentials: 'include' })
      const data = await res.json().catch(() => ({}))
      const c = data?.conversion
      const b = data?.baseUnit
      const price = data?.price
      setLineItems(items =>
        items.map(r => {
          if (r.id !== itemId) return r
          let next = r
          // base unit: fill when the line hasn't got one yet
          if (b && b.unit && !r.sell_unit_label) {
            next = { ...next, sell_unit_label: b.label || b.unit, sell_unit_dimension: b.dimension || 'count' }
          }
          // purchase-unit conversion: fill when still at default
          if (
            c &&
            c.purchase_unit &&
            !next.purchase_unit &&
            (!next.purchase_unit_factor || next.purchase_unit_factor === '1')
          ) {
            next = { ...next, purchase_unit: c.purchase_unit, purchase_unit_factor: String(c.purchase_unit_factor) }
          }
          // the supplier's catalogue price, code and lead time
          if (price && price.unit_cost > 0 && !next.line_total_incl_gst) {
            const hint = exGstCost(price.unit_cost, price.gst_inclusive, next.tax_rate)
            const total = lineTotal(hint, next.quantity, next.purchase_unit_factor, next.tax_rate)
            next = { ...next, unit_cost_hint: hint, total_touched: false, gst_inclusive: true, line_total_incl_gst: total ? String(total) : '' }
          }
          if (price?.supplier_sku && !next.supplier_sku) next = { ...next, supplier_sku: price.supplier_sku }
          if (price?.lead_time_days != null && next.lead_time_days == null) next = { ...next, lead_time_days: price.lead_time_days }
          return next
        })
      )
    } catch {
      /* best-effort prefill */
    }
  }

  function applyPickerProduct(p: PickerProduct) {
    if (!pickerItemId) return
    const target = lineItems.find(it => it.id === pickerItemId)
    if (!target) return
    const displayName = p.variant_name ? `${p.name} — ${p.variant_name}` : p.name
    const populated: POLineItem = {
      ...target,
      product_id: p.product_id,
      product_name: displayName,
      sku: p.sku || '',
      variant_id: p.variant_id || '',
      sub_variant_id: p.sub_variant_id || '',
      tax_rate: p.gst_percentage != null ? String(Math.round(Number(p.gst_percentage))) : '0',
      hsn_code: p.hsn_code || '',
      mrp: Number(p.mrp) || 0,
      sell_unit_label: p.sell_unit_label || '',
      sell_unit_dimension: p.sell_unit_dimension || '',
    }
    const targetId = pickerItemId
    setLineItems(mergeOrReplaceLineItem(pickerItemId, populated))
    setPickerOpen(false)
    setPickerItemId(null)
    prefillPurchaseUnit(targetId, p.product_id, p.variant_id || '', p.sub_variant_id || '')
  }

  function clearProduct(itemId: string) {
    setLineItems(items =>
      items.map(it =>
        it.id !== itemId
          ? it
          : {
              ...it,
              product_id: '',
              product_name: '',
              sku: '',
              variant_id: '',
              tax_rate: '0',
              hsn_code: '',
              mrp: 0,
              supplier_sku: '',
              unit_cost_hint: undefined,
              total_touched: false,
              lead_time_days: null,
            }
      )
    )
    setNameInputs(p => {
      const n = { ...p }
      delete n[itemId]
      return n
    })
    setSkuInputs(p => {
      const n = { ...p }
      delete n[itemId]
      return n
    })
    setSearchModes(p => {
      const n = { ...p }
      delete n[itemId]
      return n
    })
  }

  const listHref = ap('/admin/purchase-orders?tab=orders')

  async function saveDraft() {
    const id = draftIdRef.current
    if (!id) return
    setSavingDraft(true)
    try {
      await autosave.flush({ form, lineItems })
      // Resnapshot so a later Cancel reverts to this saved draft, not the pre-session state.
      await resnapshotPurchaseOrderSession(id)
      router.push(listHref)
    } catch (e: any) {
      toast.error(e?.message || t('purchaseOrders.form.draftSaveFailed'))
      setSavingDraft(false)
    }
  }

  async function discardDraft() {
    autosaveBlockedRef.current = true
    for (let i = 0; i < 100 && inFlightRef.current; i++) await new Promise(r => setTimeout(r, 100))
    const id = draftIdRef.current
    setDiscarding(true)
    try {
      if (id) {
        const r = await fetch(`/api/admin/inventory/po/draft/${id}`, { method: 'DELETE', credentials: 'include' })
        if (!r.ok) {
          const j = await r.json().catch(() => ({}))
          toast.error(j.error || t('purchaseOrders.form.draftDiscardFailed'))
          autosaveBlockedRef.current = false
          setDiscarding(false)
          return
        }
      }
      // Close the session so a later visit opens a fresh one.
      await edit.save().catch(() => undefined)
      router.push(listHref)
    } catch (e: any) {
      toast.error(e?.message || t('purchaseOrders.form.draftDiscardFailed'))
      autosaveBlockedRef.current = false
      setDiscarding(false)
    }
  }

  async function cancelEdit() {
    autosaveBlockedRef.current = true
    for (let i = 0; i < 100 && inFlightRef.current; i++) await new Promise(r => setTimeout(r, 100))
    const ok = await edit.cancel()
    if (!ok) {
      autosaveBlockedRef.current = false
      return
    }
    // onCancelled navigates to the list.
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.supplier_id) {
      setError(t('purchaseOrders.form.supplierRequired'))
      return
    }
    setError('')
    setSaving(true)
    const items = lineItems
      .filter(it => it.product_id && parseFloat(it.quantity) > 0)
      .map(it => ({
        product_id: it.product_id,
        variant_id: it.variant_id || null,
        sub_variant_id: it.sub_variant_id || null,
        product_name: it.product_name,
        sku: it.sku,
        quantity: parseFloat(it.quantity),
        tax_rate: parseFloat(it.tax_rate) || 0,
        hsn_code: it.hsn_code,
        purchase_unit: it.purchase_unit || null,
        purchase_unit_factor: parseFloat(it.purchase_unit_factor) || 1,
        line_total_incl_gst: parseFloat(it.line_total_incl_gst) || 0,
        gst_inclusive: it.gst_inclusive,
        supplier_sku: it.supplier_sku || null,
      }))
    try {
      // Flush any pending autosave so the draft is current (not strictly needed
      // because we promote from local state, but keeps the draft row consistent
      // if the live POST fails and the user retries).
      try {
        await autosave.flush({ form, lineItems })
      } catch {
        /* ignore autosave flush errors — the live POST is the source of truth here */
      }
      // draft_id: the server publishes this draft (and closes its lock) with the new PO.
      const res = await fetch('/api/admin/inventory/po', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...lockHeaders('po_new', draftIdRef.current) },
        body: JSON.stringify({ ...form, items, draft_id: draftIdRef.current }),
      })
      const json = await res.json()
      if (!res.ok) {
        showToast(json.error || t('purchaseOrders.form.createFailed'), 'error')
        setSaving(false)
        return
      }
      // Clean up the draft. Publishing it closed its lock and the edit session with it: closing again answers 404.
      if (draftIdRef.current) {
        await fetch(`/api/admin/inventory/po/draft/${draftIdRef.current}`, {
          method: 'DELETE',
          credentials: 'include',
        }).catch(() => {})
      }
      router.push(ap('/admin/purchase-orders?tab=orders'))
    } catch {
      showToast(t('purchaseOrders.form.createOrderFailed'), 'error')
      setSaving(false)
    }
  }

  const taxableValue = lineItems.reduce((s, it) => {
    const gstRate = parseFloat(it.tax_rate) || 0
    const inclGst = parseFloat(it.line_total_incl_gst) || 0
    return s + (it.gst_inclusive ? inclGst / (1 + gstRate / 100) : inclGst)
  }, 0)
  const gstTotal = lineItems.reduce((s, it) => {
    const gstRate = parseFloat(it.tax_rate) || 0
    const inclGst = parseFloat(it.line_total_incl_gst) || 0
    const exGst = it.gst_inclusive ? inclGst / (1 + gstRate / 100) : inclGst
    return s + (exGst * gstRate) / 100
  }, 0)
  // A supplier in another state charges IGST; one in the store's state, CGST and SGST in halves.
  const interState = !!suppliers.find(s => s.id === form.supplier_id)?.inter_state
  const taxRows: Array<[string, number]> = interState ? [['IGST', gstTotal]] : [['CGST', gstTotal / 2], ['SGST', gstTotal / 2]]
  const rawTotal = taxableValue + gstTotal
  // Orders in rupees are rounded off to the rupee; other currencies keep their cents, as the saved order does.
  const poTotal = india ? Math.round(rawTotal) : rawTotal
  const roundOff = poTotal - rawTotal

  const hasDraftContent = !!(form.supplier_id || form.notes || form.order_date || form.expected_date) || lineItems.some(it => it.product_id)

  return (
    <MobileEditBlock>
      <div className="p-4 sm:p-6 pb-28 lg:pb-6 space-y-5">
        <PageHeader
          back={{ href: listHref, label: t('purchaseOrders.tabs.orders') }}
          title={t('purchaseOrders.orderForm.title')}
          description={t('purchaseOrders.orderForm.description')}
          badges={hasDraftContent ? <Badge tone="amber">{t('purchaseOrders.form.draftPending')}</Badge> : undefined}
        />
        <DraftLockBanner lock={lock} scope="inventory:write" />

        <form onSubmit={handleSubmit} className="space-y-5">
          <LockedFieldset readOnly={lock.readOnly}>
            <FormSection title={t('purchaseOrders.orderForm.details')}>
              <FormGrid cols={3}>
                <FormField label={t('purchaseOrders.orderForm.supplier')} required>
                  <AdminSelect
                    sm
                    value={form.supplier_id}
                    onChange={v => {
                      if (v === form.supplier_id) return
                      setForm(p => ({ ...p, supplier_id: v }))
                      setLineItems(items => items.map(r => ({ ...r, supplier_sku: '', unit_cost_hint: undefined, lead_time_days: null })))
                    }}
                    placeholder={t('purchaseOrders.form.selectSupplier')}
                    options={[
                      { value: '', label: t('purchaseOrders.form.selectSupplier') },
                      ...suppliers.map(s => ({ value: s.id, label: s.name })),
                    ]}
                  />
                </FormField>
                <FormField label={t('purchaseOrders.orderForm.orderDate')}>
                  <DatePicker value={form.order_date} onChange={v => setForm(p => ({ ...p, order_date: v }))} />
                </FormField>
                <FormField label={t('purchaseOrders.orderForm.expectedDate')}>
                  <DatePicker value={form.expected_date} onChange={v => setForm(p => ({ ...p, expected_date: v }))} />
                  {form.expected_date && form.expected_date === autoExpectedRef.current && (
                    <p className="mt-1 text-xs text-foreground-muted">{t('purchaseOrders.form.expectedFromLead', { days: maxLead })}</p>
                  )}
                </FormField>
                <FormField label={t('purchaseOrders.orderForm.status')}>
                  <AdminSelect
                    sm
                    value={form.status}
                    onChange={v => setForm(p => ({ ...p, status: v }))}
                    options={[
                      { value: 'draft', label: t('purchaseOrders.status.draft') },
                      { value: 'sent', label: t('purchaseOrders.form.sentToSupplier') },
                    ]}
                  />
                </FormField>
                <FormField label={t('purchaseOrders.orderForm.notes')} span={2}>
                  <TextInput value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} placeholder={t('purchaseOrders.form.notesPlaceholder')} />
                </FormField>
              </FormGrid>
            </FormSection>
          </LockedFieldset>

          {form.supplier_id && (
            <LockedFieldset readOnly={lock.readOnly}>
              <SupplierProductsPanel
                supplierId={form.supplier_id}
                supplierName={suppliers.find(s => s.id === form.supplier_id)?.name || ''}
                onPo={onPo}
                onAdd={addFromCatalogue}
              />
            </LockedFieldset>
          )}

          <LockedFieldset readOnly={lock.readOnly} className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('purchaseOrders.orderForm.lineItems')}</h2>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setScanEnabled(v => !v)}
                  title={scanEnabled ? t('purchaseOrders.form.scanOnHint') : t('purchaseOrders.form.scanOffHint')}
                  className={`control-sm border text-xs font-semibold transition-colors ${scanEnabled ? 'border-accent-500 bg-accent-500/5 text-accent-500' : 'border-border-default text-foreground-muted hover:bg-surface-secondary'}`}
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M4 5v14M8 5v14M12 5v14M16 5v14M20 5v14"
                    />
                  </svg>
                  {scanEnabled ? t('purchaseOrders.form.scanOn') : t('purchaseOrders.form.scanOff')}
                </button>
                <button
                  type="button"
                  disabled={!form.supplier_id}
                  onClick={() => setLineItems(items => [...items, newPOLineItem()])}
                  className="flex items-center gap-1 text-xs text-foreground-secondary font-semibold hover:text-secondary-600 dark:hover:text-secondary-200 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                  </svg>
                  {t('purchaseOrders.form.addItem')}
                </button>
              </div>
            </div>

            {!form.supplier_id ? (
              <div className="rounded-lg border border-dashed border-border-default bg-surface-secondary/50 px-4 py-8 text-center">
                <p className="text-sm font-medium text-foreground">{t('purchaseOrders.form.supplierFirst')}</p>
                <p className="text-xs text-foreground-muted mt-1">
                  {t('purchaseOrders.form.supplierFirstHint')}
                </p>
              </div>
            ) : (
              <>
                <div className="space-y-3">
                  {lineItems.map((it, idx) => {
                    const mode = searchModes[it.id] ?? 'scanner'
                    const hasProduct = !!it.product_name
                    return (
                      <div key={it.id} className="border border-border-default rounded-lg p-3 space-y-3 bg-surface">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-foreground-muted uppercase tracking-wide">
                            {t('purchaseOrders.form.itemNumber', { number: idx + 1 })}
                          </span>
                          {lineItems.length > 1 && (
                            <button
                              type="button"
                              className="text-xs text-red-500 hover:text-red-600 font-medium"
                              onClick={() => setLineItems(items => items.filter(r => r.id !== it.id))}
                            >
                              {tc('actions.remove')}
                            </button>
                          )}
                        </div>

                        {hasProduct ? (
                          <div className="flex items-center justify-between gap-2 px-3 py-2 bg-surface-secondary rounded-lg border border-border-default">
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-foreground truncate" title={it.product_name}>{it.product_name}</p>
                              {it.sku && (
                                <p className="text-xs text-foreground-muted mt-0.5 font-mono inline-flex max-w-full items-center gap-1">
                                  <span className="min-w-0 break-all"><Ltr>{it.sku}</Ltr></span>
                                  <CopySku sku={it.sku} />
                                </p>
                              )}
                              {it.supplier_sku && (
                                <p className="text-xs text-foreground-muted mt-0.5">{t('purchaseOrders.form.supplierCode', { code: it.supplier_sku })}</p>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => clearProduct(it.id)}
                              className="shrink-0 text-xs text-foreground-secondary font-semibold hover:text-secondary-600 transition-colors"
                            >
                              {t('purchaseOrders.form.change')}
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div className="flex w-fit max-w-full flex-wrap gap-1 p-1 bg-surface-secondary rounded-lg">
                              {(['name', 'sku', 'category', 'scanner'] as POSearchMode[]).map(m => (
                                <button
                                  key={m}
                                  type="button"
                                  onClick={() => {
                                    setSearchModes(p => ({ ...p, [it.id]: m }))
                                    setNameInputs(p => {
                                      const n = { ...p }
                                      delete n[it.id]
                                      return n
                                    })
                                    setSkuInputs(p => {
                                      const n = { ...p }
                                      delete n[it.id]
                                      return n
                                    })
                                    setScanInputs(p => {
                                      const n = { ...p }
                                      delete n[it.id]
                                      return n
                                    })
                                  }}
                                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${mode === m ? 'bg-accent-500 text-white shadow-sm' : 'text-foreground-secondary hover:text-foreground'}`}
                                >
                                  {m === 'name'
                                    ? t('purchaseOrders.form.modeName')
                                    : m === 'sku'
                                      ? 'SKU'
                                      : m === 'category'
                                        ? t('purchaseOrders.form.modeCategory')
                                        : t('purchaseOrders.form.modeScanner')}
                                </button>
                              ))}
                            </div>

                            {mode === 'name' && (
                              <AdminTypeahead
                                type="po_line_items"
                                value={nameInputs[it.id] ?? ''}
                                onChange={v => setNameInputs(p => ({ ...p, [it.id]: v }))}
                                onSelect={s => {
                                  const d = decodePOLineItemId(s.id)
                                  const sku = s.sublabel?.split(' · ')[0] ?? ''
                                  const populated: POLineItem = {
                                    ...it,
                                    product_id: d.product_id,
                                    product_name: s.label,
                                    sku,
                                    variant_id: d.variant_id,
                                    sub_variant_id: d.sub_variant_id,
                                    tax_rate: d.tax_rate,
                                    hsn_code: d.hsn_code,
                                    sell_unit_label: d.sell_unit_label,
                                    sell_unit_dimension: d.sell_unit_dimension,
                                  }
                                  setLineItems(mergeOrReplaceLineItem(it.id, populated))
                                  prefillPurchaseUnit(it.id, d.product_id, d.variant_id, d.sub_variant_id)
                                }}
                                inputClassName={inputCls}
                                placeholder={t('purchaseOrders.form.namePlaceholder')}
                              />
                            )}
                            {mode === 'sku' && (
                              <AdminTypeahead
                                type="po_line_items"
                                value={skuInputs[it.id] ?? ''}
                                onChange={v => setSkuInputs(p => ({ ...p, [it.id]: v }))}
                                onSelect={s => {
                                  const d = decodePOLineItemId(s.id)
                                  const sku = s.sublabel?.split(' · ')[0] ?? ''
                                  const populated: POLineItem = {
                                    ...it,
                                    product_id: d.product_id,
                                    product_name: s.label,
                                    sku,
                                    variant_id: d.variant_id,
                                    sub_variant_id: d.sub_variant_id,
                                    tax_rate: d.tax_rate,
                                    hsn_code: d.hsn_code,
                                    sell_unit_label: d.sell_unit_label,
                                    sell_unit_dimension: d.sell_unit_dimension,
                                  }
                                  setLineItems(mergeOrReplaceLineItem(it.id, populated))
                                  prefillPurchaseUnit(it.id, d.product_id, d.variant_id, d.sub_variant_id)
                                }}
                                inputClassName={inputCls + ' font-mono'}
                                placeholder={t('purchaseOrders.form.skuPlaceholder')}
                              />
                            )}
                            {mode === 'category' && (
                              <div className="flex gap-2">
                                <div className="min-w-0 flex-1">
                                  <AdminSelect
                                    sm
                                    value={categoryIds[it.id] ?? ''}
                                    onChange={v => setCategoryIds(p => ({ ...p, [it.id]: v }))}
                                    placeholder={t('purchaseOrders.form.categoryPlaceholder')}
                                    options={categories.map(c => ({ value: c.id, label: c.name }))}
                                  />
                                </div>
                                <button
                                  type="button"
                                  disabled={!categoryIds[it.id]}
                                  onClick={() => openPicker(it.id, categoryIds[it.id] ?? '')}
                                  className="px-3 h-control-sm bg-secondary-500 hover:bg-secondary-600 disabled:opacity-40 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                                >
                                  {t('purchaseOrders.form.selectProduct')}
                                </button>
                              </div>
                            )}
                            {mode === 'scanner' && (
                              <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-secondary-500 bg-surface-secondary">
                                <svg
                                  className="w-4 h-4 shrink-0 text-foreground-secondary"
                                  fill="none"
                                  stroke="currentColor"
                                  viewBox="0 0 24 24"
                                  strokeWidth={2}
                                >
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    d="M4 5v14M8 5v14M12 5v14M16 5v14M20 5v14"
                                  />
                                </svg>
                                <input
                                  data-scan-box
                                  type="text"
                                  value={scanInputs[it.id] ?? ''}
                                  onChange={e => setScanInputs(p => ({ ...p, [it.id]: e.target.value }))}
                                  onKeyDown={e => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault()
                                      e.stopPropagation()
                                      fillScanLine(it.id, scanInputs[it.id] ?? '')
                                    }
                                  }}
                                  className="flex-1 bg-transparent border-none outline-none text-sm text-foreground placeholder:text-foreground-muted"
                                  placeholder={t('purchaseOrders.form.scanPlaceholder')}
                                  autoComplete="off"
                                  spellCheck={false}
                                  autoFocus
                                />
                              </div>
                            )}
                          </div>
                        )}

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {india && (
                          <div>
                            <label className={labelCls}>{t('purchaseOrders.form.hsnCode')}</label>
                            <input
                              type="text"
                              value={it.hsn_code}
                              onChange={e =>
                                setLineItems(items =>
                                  items.map(r => (r.id !== it.id ? r : { ...r, hsn_code: e.target.value }))
                                )
                              }
                              className={inputCls + ' font-mono'}
                              placeholder="9999"
                            />
                          </div>
                          )}
                          {india && (
                          <div>
                            <label className={labelCls}>{t('purchaseOrders.detail.taxPct')}</label>
                            <AdminSelect
                              sm
                              value={it.tax_rate}
                              onChange={v =>
                                setLineItems(items => items.map(r => (r.id !== it.id ? r : repriceLine({ ...r, tax_rate: v }))))
                              }
                              options={[
                                { value: '0', label: '0%' },
                                { value: '5', label: '5%' },
                                { value: '12', label: '12%' },
                                { value: '18', label: '18%' },
                                { value: '28', label: '28%' },
                              ]}
                            />
                          </div>
                          )}
                          <div>
                            <label className={labelCls}>
                              {t('purchaseOrders.form.qtyUnit', { unit: it.purchase_unit || poLineBaseLabel(it, t) })} <span className="text-red-500">*</span>
                            </label>
                            <input
                              type="number"
                              min="0.001"
                              step="0.001"
                              className={inputCls}
                              value={it.quantity}
                              onChange={e =>
                                setLineItems(items =>
                                  items.map(r => (r.id !== it.id ? r : repriceLine({ ...r, quantity: e.target.value })))
                                )
                              }
                            />
                          </div>
                        </div>

                        {(() => {
                          const gstRate = parseFloat(it.tax_rate) || 0
                          const factor = parseFloat(it.purchase_unit_factor) || 1
                          const qty = parseFloat(it.quantity) || 0
                          const baseQty = qty * factor
                          const lineInclGst = parseFloat(it.line_total_incl_gst) || 0
                          const totalExGst =
                            lineInclGst > 0 ? (it.gst_inclusive ? lineInclGst / (1 + gstRate / 100) : lineInclGst) : 0
                          const perPc = baseQty > 0 && totalExGst > 0 ? totalExGst / baseQty : 0
                          const gstAmt = (totalExGst * gstRate) / 100
                          return (
                            <div className="bg-surface-secondary rounded-lg border border-border-default p-3 space-y-3">
                              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                <div>
                                  <label className={labelCls}>{t('purchaseOrders.form.purchaseUnit')}</label>
                                  <AdminSelect
                                    sm
                                    value={it.purchase_unit}
                                    onChange={v =>
                                      setLineItems(items =>
                                        items.map(r => (r.id !== it.id ? r : { ...r, purchase_unit: v }))
                                      )
                                    }
                                    options={purchaseUnitOptions}
                                  />
                                </div>
                                <div>
                                  <label className={labelCls}>
                                    {t('purchaseOrders.form.unitPer', {
                                      unit: poLineBaseLabel(it, t),
                                      purchaseUnit: it.purchase_unit || t('purchaseOrders.form.purchaseUnitFallback'),
                                    })}{' '}
                                    <span className="text-red-500">*</span>
                                  </label>
                                  <input
                                    type="number"
                                    min="1"
                                    step="1"
                                    value={it.purchase_unit_factor}
                                    onChange={e =>
                                      setLineItems(items =>
                                        items.map(r =>
                                          r.id !== it.id ? r : repriceLine({ ...r, purchase_unit_factor: e.target.value })
                                        )
                                      )
                                    }
                                    className={inputCls}
                                    placeholder="200"
                                  />
                                  {factor > 0 && it.purchase_unit && (
                                    <p className="mt-1 text-xs text-foreground-muted">
                                      1 {it.purchase_unit} = {factor} {poLineBaseLabel(it, t)}
                                      {qty > 0 && (
                                        <span className="ms-1 text-foreground-secondary">
                                          {t('purchaseOrders.form.totalQty', { qty: fmt.number(qty * factor), unit: poLineBaseLabel(it, t) })}
                                        </span>
                                      )}
                                    </p>
                                  )}
                                </div>
                                <div>
                                  <label className={labelCls}>
                                    {india ? t('purchaseOrders.form.lineTotal') : t('purchaseOrders.abroad.lineTotal')} <span className="text-red-500">*</span>
                                    {india && (
                                    <span className="ms-1 text-foreground-muted normal-case font-normal">
                                      {it.gst_inclusive ? t('purchaseOrders.form.inclGst') : t('purchaseOrders.form.exclGst')}
                                    </span>
                                    )}
                                  </label>
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={it.line_total_incl_gst}
                                    onChange={e =>
                                      setLineItems(items =>
                                        items.map(r =>
                                          r.id !== it.id ? r : { ...r, line_total_incl_gst: e.target.value, total_touched: true }
                                        )
                                      )
                                    }
                                    className={inputCls}
                                    placeholder="0.00"
                                  />
                                </div>
                              </div>

                              {india && (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLineItems(items =>
                                      items.map(r => (r.id !== it.id ? r : { ...r, gst_inclusive: !r.gst_inclusive, total_touched: true }))
                                    )
                                  }
                                  className={`relative max-md:hit-44 inline-flex h-4 w-7 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${it.gst_inclusive ? 'bg-accent-500' : 'bg-border-default'}`}
                                  role="switch"
                                  aria-checked={it.gst_inclusive}
                                >
                                  <span
                                    className={`pointer-events-none inline-block h-3 w-3 rounded-full bg-white shadow ring-0 transition-transform duration-200 ${it.gst_inclusive ? 'translate-x-3 rtl:-translate-x-3' : 'translate-x-0'}`}
                                  />
                                </button>
                                <span className="text-xs text-foreground-secondary">{t('purchaseOrders.form.amountInclGst')}</span>
                              </div>
                              )}

                              {perPc > 0 && (
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 border-t border-border-default text-xs tabular-nums">
                                  <div className="text-center p-2 bg-surface rounded-lg border border-border-default">
                                    <div className="text-foreground-muted mb-0.5">{t('purchaseOrders.form.baseQty')}</div>
                                    <div className="font-semibold text-foreground">
                                      {fmt.number(baseQty)} {poLineBaseLabel(it, t)}
                                    </div>
                                  </div>
                                  <div className="text-center p-2 bg-surface rounded-lg border border-border-default">
                                    <div className="text-foreground-muted mb-0.5">{india ? t('purchaseOrders.form.exGstTotal') : t('purchaseOrders.mobile.total')}</div>
                                    <div className="font-semibold text-foreground">{money2(totalExGst)}</div>
                                  </div>
                                  <div className="text-center p-2 bg-surface rounded-lg border border-border-default">
                                    <div className="text-foreground-muted mb-0.5">
                                      {india ? t('purchaseOrders.form.perUnitExGst', { unit: poLineBaseLabel(it, t) }) : t('purchaseOrders.abroad.perUnit', { unit: poLineBaseLabel(it, t) })}
                                    </div>
                                    <div className="font-semibold text-foreground-secondary">
                                      {money2(perPc)}
                                    </div>
                                  </div>
                                  {india && (
                                  <div className="text-center p-2 bg-surface rounded-lg border border-border-default">
                                    <div className="text-foreground-muted mb-0.5">GST ({it.tax_rate}%)</div>
                                    <div className="font-semibold text-foreground">₹{fmtINR2(gstAmt)}</div>
                                  </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )
                        })()}
                      </div>
                    )
                  })}
                </div>

                {lineItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setLineItems([...lineItems, newPOLineItem()])}
                    className="mt-3 w-full flex items-center justify-center gap-1.5 h-control-sm rounded-lg border border-dashed border-border-default text-xs font-semibold text-foreground-secondary hover:bg-surface-secondary hover:border-secondary-400 transition-colors"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    {t('purchaseOrders.form.addItem')}
                  </button>
                )}
              </>
            )}

            {lineItems.some(it => it.line_total_incl_gst) && (
              <div className="border-t border-border-default pt-3 mt-3 flex justify-end">
                <div className="text-end tabular-nums space-y-1 w-full sm:w-auto sm:min-w-[220px]">
                  {india && (
                  <>
                  <div className="flex justify-between text-xs text-foreground-secondary">
                    <span>{t('purchaseOrders.form.taxableValue')}</span>
                    <span>₹{fmtINR2(taxableValue)}</span>
                  </div>
                  {taxRows.map(([label, amount]) => (
                    <div key={label} className="flex justify-between text-xs text-foreground-secondary">
                      {/* i18n-ignore */}
                      <span>{label}</span>
                      <span>₹{fmtINR2(amount)}</span>
                    </div>
                  ))}
                  </>
                  )}
                  {Math.abs(roundOff) >= 0.005 && (
                    <div className="flex justify-between text-xs text-foreground-secondary">
                      <span>{t('purchaseOrders.form.roundOff')}</span>
                      <span>
                        {roundOff > 0 ? '+' : ''}{money2(roundOff)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-sm font-bold text-foreground border-t border-border-default pt-1 mt-1">
                    <span>{t('purchaseOrders.mobile.total')}</span>
                    <span>{india ? money0(poTotal) : money2(poTotal)}</span>
                  </div>
                </div>
              </div>
            )}
          </LockedFieldset>

          <FormFooter
            lock={lock}
            autosave={<AutosaveStatusPill status={autosave.status} />}
            draftBadge={hasDraftContent ? <Badge tone="amber">{t('purchaseOrders.form.draftPending')}</Badge> : undefined}
            discard={hasDraftContent ? discardDraft : undefined}
            cancel={edit.sessionId ? cancelEdit : undefined}
            cancelHref={edit.sessionId ? undefined : listHref}
          >
            <RequireWrite scope="inventory">
              <FormButton
                type="button"
                variant="secondary"
                onClick={() => void saveDraft()}
                disabled={savingDraft || saving || discarding}
                pending={savingDraft}
                pendingLabel={tc('status.saving')}
              >
                {t('purchaseOrders.receive.saveAsDraft')}
              </FormButton>
              <FormButton
                data-po-submit
                disabled={saving || savingDraft || discarding || !form.supplier_id}
                pending={saving}
                pendingLabel={t('purchaseOrders.form.creating')}
              >
                {t('purchaseOrders.form.createPo')}
              </FormButton>
            </RequireWrite>
          </FormFooter>
        </form>

        <Dialog open={pickerOpen} onClose={() => setPickerOpen(false)} title={t('purchaseOrders.form.selectProduct')} description={categories.find(c => c.id === pickerCatId)?.name || t('purchaseOrders.form.allProducts')} size="lg" zIndex="z-[300]">
          <div className="-m-5 flex min-h-0 flex-col">
                <div className="px-5 py-3 border-b border-border-default shrink-0">
                  <input
                    type="text"
                    value={pickerSearch}
                    onChange={e => {
                      setPickerSearch(e.target.value)
                      loadPickerProducts(pickerCatId, e.target.value)
                    }}
                    className={inputCls}
                    placeholder={t('purchaseOrders.form.filterPlaceholder')}
                    autoFocus
                  />
                </div>
                <div className="overflow-y-auto flex-1">
                  {pickerLoading ? (
                    <div className="p-4">
                      <LoadingLines lines={6} />
                    </div>
                  ) : pickerResults.length === 0 ? (
                    <div className="p-8 text-center text-foreground-muted text-sm">
                      {t('purchaseOrders.form.noProducts')}
                    </div>
                  ) : (
                    (() => {
                      const groups: { productId: string; name: string; items: PickerProduct[] }[] = []
                      for (const p of pickerResults) {
                        const g = groups.find(g => g.productId === p.product_id)
                        if (g) g.items.push(p)
                        else groups.push({ productId: p.product_id, name: p.name, items: [p] })
                      }
                      return (
                        <table className="w-full text-sm">
                          <thead className="sticky top-0 bg-surface-secondary border-b border-border-default">
                            <tr>
                              <th className="px-4 py-2.5 text-start text-xs font-semibold text-foreground-secondary">
                                {t('purchaseOrders.form.productVariant')}
                              </th>
                              <th className="px-4 py-2.5 text-start text-xs font-semibold text-foreground-secondary">
                                {/* i18n-ignore */}
                                SKU
                              </th>
                              <th className="px-4 py-2.5 text-end text-xs font-semibold text-foreground-secondary">
                                {t('purchaseOrders.form.price')}
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {groups.map(g => (
                              <>
                                {g.items.length > 1 && (
                                  <tr key={`${g.productId}-header`}>
                                    <td
                                      colSpan={3}
                                      className="px-4 pt-3 pb-1 text-xs font-semibold text-foreground-muted uppercase tracking-wider bg-surface-secondary"
                                    >
                                      {g.name}
                                    </td>
                                  </tr>
                                )}
                                {g.items.map(p => (
                                  <tr
                                    key={`${p.product_id}-${p.variant_id || ''}`}
                                    onClick={() => applyPickerProduct(p)}
                                    className="border-t border-border-default hover:bg-surface-secondary cursor-pointer transition-colors"
                                  >
                                    <td className="px-4 py-2.5">
                                      {g.items.length > 1 ? (
                                        <span className="text-foreground ps-2">{p.variant_name || p.name}</span>
                                      ) : (
                                        <span className="font-medium text-foreground">{p.name}</span>
                                      )}
                                    </td>
                                    <td className="px-4 py-2.5 font-mono text-xs text-foreground-muted">
                                      <span className="inline-flex items-center gap-1">
                                        {p.sku}
                                        {p.sku && <CopySku sku={p.sku} />}
                                      </span>
                                    </td>
                                    <td className="px-4 py-2.5 text-end tabular-nums font-medium text-foreground">
                                      {p.base_price != null ? (india ? `₹${p.base_price}` : fmt.money(Number(p.base_price))) : '—'}
                                    </td>
                                  </tr>
                                ))}
                              </>
                            ))}
                          </tbody>
                        </table>
                      )
                    })()
                  )}
                </div>
          </div>
        </Dialog>
      </div>
    </MobileEditBlock>
  )
}
