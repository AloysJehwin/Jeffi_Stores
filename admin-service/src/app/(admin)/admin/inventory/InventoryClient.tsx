'use client'

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { pricesHoldTax } from '@/lib/export/region'
import { useSearchParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { ProductLink } from '@/components/admin/product-preview/ProductPreview'
import AdminSelect from '@/components/admin/AdminSelect'
import IconButton from '@/components/ui/IconButton'
import { ACTION_ICONS } from '@/components/admin/action-icons'
import HoverCard from '@/components/ui/HoverCard'
import { SortTh, useListSort, type SortCol } from '@/components/admin/kit/list-sort'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { ap } from '@/lib/shared/admin-path'
import CopySku from '@/components/ui/CopySku'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import { TabActionsHost, Tabs } from '@/components/admin/kit/core'
import { LoadingKpis, LoadingTable } from '@/components/admin/kit/skeleton'
import { InfiniteFooter, fetchJson, useInfiniteList } from '@/components/admin/kit/infinite'
import { ListBusy } from '@/components/admin/kit/list-busy'
import { ListFilters, useFilterQuery } from '@/components/admin/kit/list-filters'
import {
  LEDGER_ALIASES,
  LEDGER_COUNT_CAP,
  LEDGER_DEFAULT_DAYS,
  LEDGER_FIELDS,
  PRODUCT_SEARCH,
  VALUATION_ALIASES,
  VALUATION_FIELDS,
} from '@/lib/filters/fields/inventory'
import InventoryOverviewTab from './_components/InventoryOverviewTab'
import { STOCK_PAGE_SIZE, VALUATION_PAGE_SIZE, SummaryCard, TYPE_BADGE } from '@/components/admin/purchasing/shared'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useExportRows } from '@/components/admin/export/export-rows'
import { useLiveHold, useLiveRefresh } from '@/lib/client/live-refresh'
import { ChevronDown, ChevronRight, ExternalLink, Loader2, SquarePen, X } from 'lucide-react'
import Ltr from '@/components/ui/Ltr'
import { CORRECTION } from '@/lib/orders/stock-note'

type StockTransaction = {
  id: string
  created_at: string
  transaction_type: string
  quantity_change: number
  quantity_after: number
  reference_type: string
  reference_id: string
  notes: string | null
  unit_id: string | null
  unit_label: string | null
  unit_factor: number | null
  quantity_in_unit: number | null
  product_id: string
  product_name: string
  product_sku: string | null
  variant_id: string | null
  variant_name: string | null
  sub_variant_id: string | null
  sub_variant_name: string | null
  reference_label: string | null
  batch_id: string | null
  lot_number: string | null
  expiry_date: string | null
  serial_number: string | null
}

type StockView = 'ledger' | 'valuation'

const SORT_TH = 'px-4 py-3 text-xs font-medium text-foreground-muted uppercase tracking-wider'

// Valuation is ten columns wide: tighter header padding; labels may wrap so the money columns stay narrow.
const VAL_TH = '!whitespace-normal px-3 py-2.5 text-xs font-medium text-foreground-muted uppercase tracking-wider'

function StockTab({ view }: { view: StockView }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  // expiry_date and manufacture_date are DATE columns: India's zone keeps their day in any store.
  const dateCol = createFormatters(useLocale())
  const money0 = (n: number) => f.money(n, { fractionDigits: 0 })
  const india = useStoreIsIndia()
  // Abroad the stock is valued at the selling price, without the store's own tax where the prices hold one.
  const exclTax = pricesHoldTax(useStoreConfig().region)
  const abroadPrice = exclTax ? t('inventory.abroad.priceExclTax') : t('products.abroad.price')
  const abroadValue = exclTax ? t('inventory.abroad.valueAtPriceExclTax') : t('inventory.abroad.valueAtPrice')
  // India keeps its whole rupees; abroad a unit price keeps its cents.
  const unitMoney = (n: number) => (india ? money0(n) : f.money(n))
  const formatDate = (s: string) => dateCol.date(s) || '—'
  // DB values: translate the known ones, show others as stored.
  const typeWord = (v: string) =>
    v === 'purchase'
      ? t('inventory.rawType.purchase')
      : v === 'sale'
        ? t('inventory.rawType.sale')
        : v === 'return'
          ? t('inventory.rawType.return')
          : v === 'adjustment'
            ? t('inventory.rawType.adjustment')
            : v
  const LEDGER_SORT_COLS: SortCol[] = [
    { key: 'date', label: t('inventory.columns.date'), type: 'date' },
    { key: 'product', label: t('inventory.columns.product') },
    { key: 'type', label: t('inventory.columns.type') },
    { key: 'change', label: t('inventory.columns.change'), type: 'number' },
    { key: 'balance', label: t('inventory.columns.balance'), type: 'number' },
    { key: 'reference', label: t('inventory.columns.reference') },
    { key: 'batch', label: t('inventory.columns.batch') },
  ]
  const VAL_SORT_COLS: SortCol[] = [
    { key: 'product', label: t('inventory.columns.product') },
    { key: 'variant', label: t('inventory.columns.variant') },
    { key: 'sku', label: 'SKU' },
    { key: 'stock', label: t('inventory.columns.stock'), type: 'number' },
    { key: 'unit', label: t('inventory.columns.unit') },
    { key: 'price', label: india ? t('inventory.columns.priceExGst') : abroadPrice, type: 'number' },
    { key: 'gst', label: 'GST', type: 'number' },
    { key: 'value', label: india ? t('inventory.columns.valueExGst') : abroadValue, type: 'number' },
    { key: 'value_incl', label: t('inventory.columns.valueInclGst'), type: 'number' },
  ]
  // Abroad: one price and one stock value, no GST columns.
  const valCols = india ? VAL_SORT_COLS : VAL_SORT_COLS.filter(c => c.key !== 'gst' && c.key !== 'value_incl')
  const canFinancial = useHasScope('financial:read')
  const { showToast } = useToast()
  const confirm = useConfirm()
  const canWrite = useCanWrite('inventory')
  // The valuation's totals (a pass over every SKU) come apart from its rows, which show without waiting for them.
  const [valTotals, setValTotals] = useState<{
    key: string
    failed?: boolean
    total: number
    totalValue: number
    totalValueInclGst?: number
    inStockCount?: number
  } | null>(null)
  const [totalsRun, setTotalsRun] = useState(0)
  // Each tab's filters live in the URL (old ledger_* / val_* names are rewritten).
  const ledgerFilters = useFilterQuery(LEDGER_FIELDS, { aliases: LEDGER_ALIASES })
  const valFilters = useFilterQuery(VALUATION_FIELDS, { aliases: VALUATION_ALIASES })
  const [ledgerMeta, setLedgerMeta] = useState<{ window: { from: string; days: number } | null; capped: boolean } | null>(null)
  const [expandedValRows, setExpandedValRows] = useState<Record<string, any[] | null>>({})
  const [loadingBatchRow, setLoadingBatchRow] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editQty, setEditQty] = useState('')
  const [editNotes, setEditNotes] = useState('')
  const [editSaving, setEditSaving] = useState(false)
  const [editUnits, setEditUnits] = useState<
    { id: string; unit: string; display_label: string | null; factor: number; dimension: string }[]
  >([])
  const [editUnitId, setEditUnitId] = useState<string>('')
  const [editWarehouses, setEditWarehouses] = useState<{ id: string; name: string; code: string }[]>([])
  const [editWarehouseId, setEditWarehouseId] = useState('')
  const [editLocationId, setEditLocationId] = useState('')
  const [editLocations, setEditLocations] = useState<{ id: string; display_code: string; is_open_shelf: boolean }[]>([])
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set())
  const [expandedSerialProducts, setExpandedSerialProducts] = useState<Set<string>>(new Set())
  const [expandedValProducts, setExpandedValProducts] = useState<Set<string>>(new Set())
  const [expandedValVariants, setExpandedValVariants] = useState<Set<string>>(new Set())

  function toggleValProduct(id: string) {
    setExpandedValProducts(prev => {
      const n = new Set(prev)
      n.has(id) ? n.delete(id) : n.add(id)
      return n
    })
  }

  function toggleValVariant(id: string) {
    setExpandedValVariants(prev => {
      const n = new Set(prev)
      n.has(id) ? n.delete(id) : n.add(id)
      return n
    })
  }

  function toggleSerialProduct(key: string) {
    setExpandedSerialProducts(prev => {
      const n = new Set(prev)
      n.has(key) ? n.delete(key) : n.add(key)
      return n
    })
  }

  function toggleGroup(refId: string) {
    setExpandedGroups(prev => {
      const next = new Set(prev)
      if (next.has(refId)) next.delete(refId)
      else next.add(refId)
      return next
    })
  }

  async function toggleValBatch(
    rowId: string,
    productId: string,
    variantId: string | null,
    subVariantId: string | null
  ) {
    if (expandedValRows[rowId] !== undefined) {
      setExpandedValRows(prev => {
        const n = { ...prev }
        delete n[rowId]
        return n
      })
      return
    }
    setLoadingBatchRow(rowId)
    const res = await fetch(`/api/admin/inventory/stock?${batchParams(productId, variantId, subVariantId)}`)
    const json = await res.json()
    setExpandedValRows(prev => ({ ...prev, [rowId]: json?.batches || [] }))
    setLoadingBatchRow(null)
  }

  function batchParams(productId: string, variantId: string | null, subVariantId: string | null) {
    const params = new URLSearchParams({ view: 'batch_valuation', product_id: productId })
    if (variantId) params.set('variant_id', variantId)
    if (subVariantId) params.set('sub_variant_id', subVariantId)
    return params
  }

  // An open batch list read again in place (no spinner); a failed answer keeps it.
  async function refetchValBatch(rowId: string, productId: string, variantId: string | null, subVariantId: string | null) {
    try {
      const res = await fetch(`/api/admin/inventory/stock?${batchParams(productId, variantId, subVariantId)}`)
      if (!res.ok) return
      const json = await res.json()
      setExpandedValRows(prev => (prev[rowId] !== undefined ? { ...prev, [rowId]: json?.batches || [] } : prev))
    } catch {}
  }

  // Both tabs sort server-side via ?sort&dir (each API ignores keys it doesn't know).
  const { sort, dir } = useListSort()
  const sortParams = (p: URLSearchParams) => {
    if (sort) {
      p.set('sort', sort)
      p.set('dir', dir)
    }
  }

  // Ledger groups are rebuilt from every loaded row, so a group split across pages merges.
  const txList = useInfiniteList<StockTransaction>({
    key: view === 'ledger' ? `${ledgerFilters}|${sort}|${dir}` : null,
    pageSize: STOCK_PAGE_SIZE,
    getKey: row => row.id,
    fetchPage: async (pg, signal) => {
      const params = new URLSearchParams(ledgerFilters)
      params.set('view', 'ledger')
      params.set('page', String(pg))
      params.set('limit', String(STOCK_PAGE_SIZE))
      sortParams(params)
      const json = await fetchJson(`/api/admin/inventory/stock?${params}`, signal)
      if (pg === 1) setLedgerMeta({ window: json?.window ?? null, capped: !!json?.capped })
      return { rows: json?.transactions || [], total: json?.total || 0 }
    },
  })
  const transactions = txList.rows
  useExportRows(view === 'ledger' ? 'inventory.ledger' : undefined, transactions.map(row => String(row.id)))

  // One page of products per call; the totals come apart, below.
  const valList = useInfiniteList<any>({
    key: view === 'valuation' ? `${valFilters}|${sort}|${dir}` : null,
    pageSize: VALUATION_PAGE_SIZE,
    fetchPage: async (pg, signal) => {
      const params = new URLSearchParams(valFilters)
      params.set('view', 'valuation')
      params.set('page', String(pg))
      params.set('limit', String(VALUATION_PAGE_SIZE))
      sortParams(params)
      const json = await fetchJson(`/api/admin/inventory/stock?${params}`, signal)
      // Pages are products but rows are their SKUs (variants): the server says whether more products follow.
      return { rows: json?.products || [], total: null, hasMore: !!json?.hasMore }
    },
  })
  useEffect(() => {
    if (view !== 'valuation') return
    const ctl = new AbortController()
    const params = new URLSearchParams(valFilters)
    params.set('view', 'valuation_totals')
    // After a change on this page the totals are worked out anew, not taken from the short-lived copy.
    if (totalsRun) params.set('fresh', '1')
    fetchJson(`/api/admin/inventory/stock?${params}`, ctl.signal)
      .then(json => json && setValTotals({ ...json, key: valFilters }))
      // A failed pass hides the cards (a failed reload keeps the shown ones).
      .catch(() => !ctl.signal.aborted && setValTotals(cur => (cur?.key === valFilters && !cur.failed ? cur : { key: valFilters, failed: true, total: 0, totalValue: 0 })))
    return () => ctl.abort()
  }, [view, valFilters, totalsRun])
  // Totals of other filters wait as a loading row; a quiet reload keeps the shown ones until the new ones come.
  const shownTotals = valTotals?.key === valFilters ? valTotals : null
  const valuation = shownTotals?.failed ? null : shownTotals
  const reloadValuation = () => {
    valList.reload()
    setTotalsRun(n => n + 1)
  }
  // After a failed pass: the loading cards again while it is tried anew.
  const retryTotals = () => {
    setValTotals(null)
    setTotalsRun(n => n + 1)
  }
  const loading = view === 'ledger' ? txList.loading : valList.loading

  // Group by reference_id, preserving order of first appearance
  // refId is a COMPOSITE grouping key (reference_id + type [+ timestamp]); it is
  // not addressable. linkId is the bare reference_id for building URLs.
  const ledgerGroups: {
    refId: string
    linkId: string | null
    refType: string
    refLabel: string | null
    date: string
    txs: StockTransaction[]
  }[] = []
  for (const tx of transactions) {
    // Group by reference_id + transaction_type so sale and return events for the
    // same order appear as separate groups instead of netting to 0.
    // Manual adjustments carry the PRODUCT id as reference_id, so every adjustment
    // ever made to a product would otherwise collapse into one group across dates —
    // key those by timestamp instead, which is what one save actually shares.
    // Fall back to tx.id for rows with no reference_id (legacy rows).
    const groupKey =
      tx.reference_type === 'manual'
        ? `${tx.reference_id || tx.id}::${tx.transaction_type}::${tx.created_at}`
        : tx.reference_id
          ? `${tx.reference_id}::${tx.transaction_type}`
          : tx.id
    const existing = ledgerGroups.find(g => g.refId === groupKey)
    if (existing) {
      existing.txs.push(tx)
      if (tx.created_at > existing.date) existing.date = tx.created_at
    } else {
      ledgerGroups.push({
        refId: groupKey,
        linkId: tx.reference_id || null,
        refType: tx.reference_type,
        refLabel: tx.reference_label,
        date: tx.created_at,
        txs: [tx],
      })
    }
  }

  // The server orders rows by ITS group key, which lumps every manual adjustment for
  // a product into one block. Splitting those by timestamp above creates groups the
  // server never ordered, so re-sort by each group's own newest event (unless a sort was picked).
  if (!LEDGER_SORT_COLS.some(c => c.key === sort)) ledgerGroups.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))

  const allValRows = valList.rows
  const valTotal = valuation?.total || 0

  // Rows are sorted server-side (across all SKUs) via ?sort&dir, so render as-is.
  const sortedValRows = allValRows

  const valTree = useMemo(() => {
    const num = (v: any) => parseFloat(v || '0') || 0
    const leafValueEx = (r: any) => num(r.inventory_quantity) * num(r.cost_price)
    const leafValueIncl = (r: any) => num(r.inventory_quantity) * num(r.selling_price)

    type ValLeaf = any
    type ValVariant = {
      variantId: string
      leaf: ValLeaf | null
      subVariants: ValLeaf[]
      stock: number
      valueEx: number
      valueIncl: number
    }
    type ValProduct = {
      productId: string
      head: ValLeaf
      simpleLeaf: ValLeaf | null
      variants: ValVariant[]
      stock: number
      valueEx: number
      valueIncl: number
    }

    const products: ValProduct[] = []
    const byProduct = new Map<string, ValProduct>()

    for (const r of sortedValRows) {
      const pid = String(r.id)
      let prod = byProduct.get(pid)
      if (!prod) {
        prod = { productId: pid, head: r, simpleLeaf: null, variants: [], stock: 0, valueEx: 0, valueIncl: 0 }
        byProduct.set(pid, prod)
        products.push(prod)
      }
      prod.stock += num(r.inventory_quantity)
      prod.valueEx += leafValueEx(r)
      prod.valueIncl += leafValueIncl(r)

      if (!r.variant_id) {
        prod.simpleLeaf = r
        continue
      }

      const vid = String(r.variant_id)
      let variant = prod.variants.find(v => v.variantId === vid)
      if (!variant) {
        variant = { variantId: vid, leaf: null, subVariants: [], stock: 0, valueEx: 0, valueIncl: 0 }
        prod.variants.push(variant)
      }
      variant.stock += num(r.inventory_quantity)
      variant.valueEx += leafValueEx(r)
      variant.valueIncl += leafValueIncl(r)

      if (r.sub_variant_id) {
        variant.subVariants.push(r)
      } else {
        variant.leaf = r
      }
    }

    return products
  }, [sortedValRows])

  function startEdit(p: any) {
    const rowId = p.sub_variant_id || p.variant_id || p.id
    setEditingId(rowId)
    setEditNotes('')
    setEditWarehouseId('')
    setEditLocationId('')
    setEditLocations([])

    // Fetch warehouses for shelf assignment, then pre-select existing shelf
    const variantParam = p.sub_variant_id
      ? `&sub_variant_id=${p.sub_variant_id}`
      : p.variant_id
        ? `&variant_id=${p.variant_id}`
        : ''
    Promise.all([
      fetch('/api/admin/shelving/warehouses', { credentials: 'include' }).then(r => r.json()),
      fetch(`/api/admin/shelving/stock?product_id=${p.id}${variantParam}`, { credentials: 'include' }).then(r =>
        r.json()
      ),
    ])
      .then(([wj, sj]) => {
        const warehouses = wj.warehouses || []
        setEditWarehouses(warehouses)
        const existing = (sj.locations || [])[0]
        if (existing?.warehouse_id) {
          setEditWarehouseId(existing.warehouse_id)
          // editLocations will be populated by the useEffect on editWarehouseId;
          // store the location_id so it can be selected after locations load
          setEditLocationId(existing.location_id)
        }
      })
      .catch(() => {})

    // Build unit options from the valuation row data
    const sellFactor = parseFloat(p.sell_unit_factor || '1') || 1
    const units: { id: string; unit: string; display_label: string | null; factor: number; dimension: string }[] = []

    // We don't have unit IDs in the valuation row — fetch them from the units API
    const apiPath =
      p.sub_variant_id && p.variant_id
        ? `/api/admin/products/${p.id}/variants/${p.variant_id}/sub-variants/${p.sub_variant_id}/units`
        : p.variant_id
          ? `/api/admin/products/${p.id}/variants/${p.variant_id}/units`
          : `/api/admin/products/${p.id}/units`

    // Default: show base-unit qty while units load
    const currentBase = parseFloat(p.inventory_quantity || '0')
    setEditQty(String(currentBase))
    setEditUnits([])
    setEditUnitId('')

    fetch(apiPath)
      .then(r => r.json())
      .then(json => {
        const fetched = (json?.units || []).map((u: any) => ({
          id: u.id,
          unit: u.unit,
          display_label: u.display_label,
          factor: parseFloat(u.factor) || 1,
          dimension: u.dimension,
        }))
        // For sub-variants, also try sub-variant-specific units if present; fall back to variant/product
        setEditUnits(fetched)
        // For count-dimension, always pre-select the base (pc, factor=1) unit so
        // the operator enters raw piece count — no unwanted multiplication.
        // For other dimensions, match by factor to the valuation row's sell unit.
        const isCount = p.sell_unit_dimension === 'count'
        const match = isCount
          ? fetched.find((u: any) => u.factor === 1 && u.dimension === 'count') ||
            fetched.find((u: any) => u.dimension === 'count') ||
            fetched[0]
          : fetched.find((u: any) => Math.abs(u.factor - sellFactor) < 0.0001) || fetched[0]
        if (match) {
          setEditUnitId(match.id)
          // Pre-fill qty as sell-unit qty only for non-count units with factor > 1
          if (!isCount && match.factor > 1) {
            setEditQty(String(Math.round((currentBase / match.factor) * 1000) / 1000))
          }
        }
      })
      .catch(() => {})
  }

  async function saveEdit(p: any) {
    setEditSaving(true)
    const selectedUnit = editUnits.find(u => u.id === editUnitId)
    const body: Record<string, any> = {
      product_id: p.id,
      variant_id: p.variant_id || null,
      sub_variant_id: p.sub_variant_id || null,
      notes: editNotes || undefined,
      ...(editWarehouseId ? { warehouse_id: editWarehouseId } : {}),
      ...(editWarehouseId && editLocationId ? { location_id: editLocationId } : {}),
    }
    // Count-dimension units are always stored as raw pcs — never multiply via unit_id path
    const isCountUnit = !selectedUnit || selectedUnit.dimension === 'count' || selectedUnit.factor === 1
    if (!isCountUnit) {
      body.unit_id = selectedUnit!.id
      body.quantity_in_unit = parseFloat(editQty)
    } else {
      body.new_quantity = parseFloat(editQty)
    }
    const res = await fetch('/api/admin/inventory/stock', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null)
    // The saved quantity (base units) shows at once; the quiet reload brings the totals and the ledger.
    const qty = parseFloat(editQty)
    if (res?.ok && Number.isFinite(qty)) {
      const base = isCountUnit ? qty : qty * selectedUnit!.factor
      const same = (r: any) => r.id === p.id && (r.variant_id || null) === (p.variant_id || null) && (r.sub_variant_id || null) === (p.sub_variant_id || null)
      valList.setRows(rows => rows.map(r => (same(r) ? { ...r, inventory_quantity: String(base) } : r)))
    }
    setEditSaving(false)
    setEditingId(null)
    reloadValuation()
  }

  // No refresh lands while a stock row is being edited.
  useLiveHold(editingId != null)
  // Open batch lists follow stock changes too (the lists reload by themselves).
  useLiveRefresh(() => {
    for (const r of valList.rows) {
      const rowId = r.sub_variant_id || r.variant_id || r.id
      if (expandedValRows[rowId] != null) void refetchValBatch(rowId, r.id, r.variant_id || null, r.sub_variant_id || null)
    }
  }, view === 'valuation')

  function cancelEdit() {
    setEditingId(null)
    setEditQty('')
    setEditNotes('')
    setEditUnits([])
    setEditUnitId('')
    setEditWarehouseId('')
    setEditLocationId('')
    setEditLocations([])
  }

  useEffect(() => {
    if (!editWarehouseId) {
      setEditLocations([])
      setEditLocationId('')
      return
    }
    fetch(`/api/admin/shelving/locations?warehouse_id=${editWarehouseId}`, { credentials: 'include' })
      .then(r => r.json())
      .then(j => {
        setEditLocations(j.locations || [])
        // Only reset location if not already pre-seeded by startEdit
        setEditLocationId(prev => {
          const locs: { id: string }[] = j.locations || []
          return locs.some(l => l.id === prev) ? prev : ''
        })
      })
      .catch(() => {})
  }, [editWarehouseId])

  function renderValLeaf(p: any, firstCell: React.ReactNode, variantCell: React.ReactNode) {
    const rowId = p.sub_variant_id || p.variant_id || p.id
    const isEditing = editingId === rowId
    return (
      <React.Fragment key={rowId}>
        <tr
          className={`hover:bg-surface-secondary/50 transition-colors ${isEditing ? 'bg-surface-secondary/40' : ''}`}
        >
          <td className="px-3 py-2 font-medium text-foreground min-w-[9rem] md:min-w-[14rem] max-w-[22rem]">{firstCell}</td>
          <td className="px-3 py-2 text-foreground-secondary hidden sm:table-cell">{variantCell}</td>
          <td className="px-3 py-2 font-mono text-xs whitespace-nowrap text-foreground-secondary hidden md:table-cell">
            <span className="inline-flex items-center gap-1">
              <span className="max-w-[10rem] truncate" title={p.row_sku || p.sku || undefined}>{p.row_sku || p.sku || '—'}</span>
              {(p.row_sku || p.sku) && <CopySku sku={p.row_sku || p.sku} />}
            </span>
          </td>
          <td className="px-3 py-2 text-end whitespace-nowrap">
            {isEditing ? (
              <div className="flex flex-col items-end gap-1">
                {editUnits.length > 1 && (
                  <AdminSelect
                    value={editUnitId}
                    onChange={v => setEditUnitId(v)}
                    compact
                    className="w-28"
                    options={editUnits.map(u => ({
                      value: u.id,
                      label: `${u.display_label || u.unit}${u.factor !== 1 ? ` (×${u.factor})` : ''}`,
                    }))}
                  />
                )}
                <input
                  type="number"
                  min="0"
                  step="0.001"
                  autoFocus
                  value={editQty}
                  onChange={e => setEditQty(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') saveEdit(p)
                    if (e.key === 'Escape') cancelEdit()
                  }}
                  className="field-xs w-20 border border-secondary-500 bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-secondary-500 text-end"
                />
                {(() => {
                  const u = editUnits.find(u => u.id === editUnitId)
                  if (!u || u.factor === 1 || u.dimension === 'count') return null
                  const base = Math.round(parseFloat(editQty || '0') * u.factor * 1000) / 1000
                  return (
                    <span className="text-xs text-foreground-muted">
                      {u.dimension === 'count'
                        ? t('inventory.valuation.equalsPcs', { base })
                        : t('inventory.valuation.equalsBaseUnits', { base })}
                    </span>
                  )
                })()}
              </div>
            ) : (
              (() => {
                const displayQty = parseFloat(p.inventory_quantity || '0')
                return (
                  <span
                    className={`font-medium ${displayQty === 0 ? 'text-red-500' : displayQty <= 5 ? 'text-amber-600 dark:text-amber-400' : 'text-foreground'}`}
                  >
                    {displayQty}
                  </span>
                )
              })()
            )}
          </td>
          <td className="px-3 py-2 text-center text-foreground-secondary text-xs hidden sm:table-cell">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-secondary text-foreground-secondary font-medium whitespace-nowrap">
              {p.sell_unit_dimension === 'count' ? (
                <>
                  {t('inventory.valuation.pc')}
                  {(p.sell_unit_label || p.sell_unit) && (p.sell_unit_label || p.sell_unit) !== 'pc' ? (
                    <span className="text-foreground-muted font-normal">/ {p.sell_unit_label || p.sell_unit}</span>
                  ) : null}
                </>
              ) : (
                p.sell_unit_label || p.sell_unit || t('inventory.valuation.pc')
              )}
              {parseFloat(p.sell_unit_factor || '1') > 1 && p.base_unit_label && (
                <span className="text-foreground-muted font-normal">
                  ({parseFloat(p.sell_unit_factor)} {p.base_unit_label})
                </span>
              )}
            </span>
          </td>
          <td className="px-3 py-2 text-end whitespace-nowrap text-foreground">{unitMoney(parseFloat(p.cost_price || '0'))}</td>
          {india && (
            <td className="px-3 py-2 text-end whitespace-nowrap text-foreground-secondary text-sm">
              {parseFloat(p.gst_percentage || '0')}%
            </td>
          )}
          <td className="px-3 py-2 text-end whitespace-nowrap font-semibold text-foreground">
            {money0(parseFloat(p.inventory_quantity || '0') * parseFloat(p.cost_price || '0'))}
          </td>
          {india && (
            <td className="px-3 py-2 text-end whitespace-nowrap font-semibold text-foreground">
              {money0(parseFloat(p.inventory_quantity || '0') * parseFloat(p.selling_price || '0'))}
            </td>
          )}
          <td className="px-3 py-2 text-end whitespace-nowrap align-middle">
            <div className="flex items-center justify-end gap-1 flex-nowrap">
              {isEditing ? (
                <>
                  <button
                    onClick={() => saveEdit(p)}
                    disabled={editSaving || editQty === ''}
                    title={tc('actions.save')}
                    aria-label={t('inventory.valuation.saveAdjust')}
                    className="control-xs font-medium bg-secondary-500 hover:bg-secondary-600 text-white disabled:opacity-50 transition-colors"
                  >
                    {editSaving ? '…' : tc('actions.save')}
                  </button>
                  <button
                    onClick={cancelEdit}
                    title={tc('actions.cancel')}
                    aria-label={t('inventory.valuation.cancelAdjust')}
                    className="control-xs control-icon rounded-lg hover:bg-surface-secondary text-foreground-secondary transition-colors"
                  >
                    <X aria-hidden className="w-4 h-4" />
                  </button>
                </>
              ) : (
                <>
                  <ProductLink
                    productId={p.id}
                    ariaLabel={t('inventory.valuation.viewProductAria')}
                    title={t('inventory.valuation.viewProduct')}
                    className="p-1.5 max-md:p-2 rounded-lg hover:bg-surface-secondary text-accent-500 hover:text-accent-600 transition-colors"
                  >
                    <ExternalLink aria-hidden className="w-4 h-4" />
                  </ProductLink>
                  <button
                    onClick={() => !(p.perishable || p.serialized) && startEdit(p)}
                    title={
                      p.perishable || p.serialized
                        ? t('inventory.valuation.managedByBatches')
                        : t('inventory.valuation.adjust')
                    }
                    aria-label={t('inventory.valuation.adjust')}
                    disabled={!!(p.perishable || p.serialized)}
                    className={`p-1.5 max-md:p-2 rounded-lg transition-colors ${p.perishable || p.serialized ? 'opacity-30 cursor-not-allowed text-foreground-muted' : 'hover:bg-surface-secondary text-foreground-secondary hover:text-accent-500'}`}
                    hidden={!canWrite}
                  >
                    <SquarePen aria-hidden className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => toggleValBatch(rowId, p.id, p.variant_id || null, p.sub_variant_id || null)}
                    title={t('inventory.valuation.batchDetails')}
                    aria-label={expandedValRows[rowId] !== undefined ? t('inventory.valuation.collapseBatch') : t('inventory.valuation.expandBatch')}
                    className={`p-1.5 max-md:p-2 rounded-lg hover:bg-surface-secondary transition-colors ${expandedValRows[rowId] !== undefined ? 'text-secondary-500' : 'text-foreground-secondary hover:text-secondary-500'}`}
                  >
                    {loadingBatchRow === rowId ? (
                      <Loader2 aria-hidden className="w-4 h-4 animate-spin" />
                    ) : (
                      <ChevronDown aria-hidden className={`w-4 h-4 transition-transform ${expandedValRows[rowId] !== undefined ? 'rotate-180' : ''}`} />
                    )}
                  </button>
                </>
              )}
            </div>
          </td>
        </tr>
        {isEditing && (
          <tr className="bg-surface-secondary/40">
            <td colSpan={10} className="px-4 pb-3 pt-0">
              <div className="flex items-center justify-start gap-2 flex-wrap md:justify-end">
                <input
                  type="text"
                  placeholder={t('inventory.valuation.note')}
                  value={editNotes}
                  onChange={e => setEditNotes(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') saveEdit(p)
                    if (e.key === 'Escape') cancelEdit()
                  }}
                  className="field-xs w-48 border border-border-default bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-secondary-500"
                />
                {editWarehouses.length > 0 && (
                  <AdminSelect
                    value={editWarehouseId}
                    onChange={setEditWarehouseId}
                    xs
                    className="w-40"
                    options={[
                      { value: '', label: t('inventory.valuation.warehouseOption') },
                      ...editWarehouses.map(w => ({ value: w.id, label: w.name })),
                    ]}
                  />
                )}
                {editWarehouseId && (
                  <AdminSelect
                    value={editLocationId}
                    onChange={setEditLocationId}
                    xs
                    className="w-44"
                    options={[
                      { value: '', label: t('inventory.valuation.openShelf') },
                      ...editLocations.filter(l => !l.is_open_shelf).map(l => ({ value: l.id, label: l.display_code })),
                    ]}
                  />
                )}
              </div>
            </td>
          </tr>
        )}
        {expandedValRows[rowId] !== undefined && (
          <tr className="bg-surface-secondary/30">
            <td colSpan={10} className="px-4 py-3">
              {expandedValRows[rowId]!.length === 0 ? (
                <p className="text-xs text-foreground-muted italic">
                  {t('inventory.valuation.noBatches')}
                </p>
              ) : (
                <table className="w-full text-xs max-sm:[&_td]:pr-2 max-sm:[&_th]:pr-2">
                  <thead>
                    <tr className="text-foreground-secondary">
                      <th className="pb-1.5 text-start font-medium pe-4">{t('inventory.valuation.lotBatch')}</th>
                      <th className="pb-1.5 text-start font-medium pe-4">{t('inventory.valuation.expiry')}</th>
                      <th className="pb-1.5 text-start font-medium pe-4 hidden sm:table-cell">{t('inventory.valuation.mfgDate')}</th>
                      <th className="pb-1.5 text-start font-medium pe-4 hidden md:table-cell">{t('inventory.valuation.location')}</th>
                      <th className="pb-1.5 text-end font-medium pe-4">{t('inventory.valuation.qtyRemaining')}</th>
                      <th className="pb-1.5 text-end font-medium pe-4">{t('inventory.valuation.batchValue')}</th>
                      <th className="pb-1.5 w-8"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-default/50">
                    {expandedValRows[rowId]!.map((b: any) => {
                      const d = b.expiry_date ? new Date(b.expiry_date) : null
                      const diffDays = d ? Math.floor((d.getTime() - Date.now()) / 86400000) : null
                      const expiryCls =
                        diffDays === null
                          ? 'text-foreground-muted'
                          : diffDays < 0
                            ? 'bg-red-500/10 text-red-500'
                            : diffDays <= 30
                              ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                              : 'bg-green-500/10 text-green-700 dark:text-green-400'
                      const qty = parseFloat(b.quantity_remaining || '0')
                      const batchValue = qty * parseFloat(b.unit_cost || '0')
                      const serials: string[] = Array.isArray(b.serials) ? b.serials : []
                      return (
                        <tr key={b.batch_id}>
                          <td className="py-1.5 pe-4 font-mono text-foreground-secondary">{b.lot_number || '—'}</td>
                          <td className="py-1.5 pe-4">
                            {b.expiry_date ? (
                              <span className={`inline-flex px-1.5 py-0.5 rounded font-medium ${expiryCls}`}>
                                {formatDate(b.expiry_date)}
                              </span>
                            ) : (
                              <span className="text-foreground-muted">—</span>
                            )}
                          </td>
                          <td className="py-1.5 pe-4 text-foreground-secondary hidden sm:table-cell">
                            {b.manufacture_date ? formatDate(b.manufacture_date) : '—'}
                          </td>
                          <td className="py-1.5 pe-4 text-foreground-secondary hidden md:table-cell">
                            {b.location || '—'}
                          </td>
                          <td className="py-1.5 pe-4 text-end font-medium text-foreground">{qty}</td>
                          <td className="py-1.5 pe-4 text-end font-semibold text-foreground">
                            {money0(batchValue)}
                          </td>
                          <td className="py-1.5 text-end">
                            {canWrite && (
                              <IconButton
                                icon={ACTION_ICONS.delete.icon}
                                label={tc('actions.remove')}
                                variant="danger"
                                size="sm"
                                onClick={async () => {
                                  const ok = await confirm({
                                    title: t('inventory.valuation.removeBatchTitle'),
                                    message:
                                      qty > 0
                                        ? t('inventory.valuation.removeWithStock', { qty })
                                        : t('inventory.valuation.removeEmpty'),
                                    confirmLabel: tc('actions.remove'),
                                    variant: 'danger',
                                  })
                                  if (!ok) return
                                  const res = await fetch(`/api/admin/inventory/batches/${b.batch_id}`, {
                                    method: 'DELETE',
                                  })
                                  const json = await res.json()
                                  if (!res.ok) {
                                    showToast(json.error || t('inventory.valuation.removeFailed'), 'error')
                                    return
                                  }
                                  showToast(t('inventory.valuation.removed'), 'success')
                                  void refetchValBatch(rowId, p.id, p.variant_id || null, p.sub_variant_id || null)
                                  reloadValuation()
                                }}
                              />
                            )}
                          </td>
                        </tr>
                      )
                    })}
                    {!p.perishable && !p.serialized && parseFloat(p.inventory_quantity || '0') > 0 && (
                      <tr key="default-stock" className="border-t border-border-default/50">
                        <td className="py-1.5 pe-4 text-foreground-muted italic">{t('inventory.valuation.defaultStock')}</td>
                        <td className="py-1.5 pe-4 text-foreground-muted">—</td>
                        <td className="py-1.5 pe-4 text-foreground-muted hidden sm:table-cell">—</td>
                        <td className="py-1.5 pe-4 text-foreground-muted hidden md:table-cell">—</td>
                        <td className="py-1.5 pe-4 text-end font-medium text-foreground">
                          {parseFloat(p.inventory_quantity || '0')}
                        </td>
                        <td className="py-1.5 pe-4 text-end font-semibold text-foreground">
                          {money0(parseFloat(p.inventory_quantity || '0') * parseFloat(p.cost_price || '0'))}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </td>
          </tr>
        )}
      </React.Fragment>
    )
  }

  return (
    <div className="space-y-5 max-md:space-y-4">
      {view === 'ledger' ? (
        <div className="space-y-4">
          <div data-tour="inventory.filters">
          <ListFilters
            entity="inventory.ledger" cards="inventory.ledger.kpis"
            windowDays={LEDGER_DEFAULT_DAYS}
            fields={LEDGER_FIELDS}
            aliases={LEDGER_ALIASES}
            search={PRODUCT_SEARCH}
            noun={t('inventory.ledger.noun')}
            tab="ledger"
            exportable
          />
          </div>
          {(ledgerMeta?.window || ledgerMeta?.capped) && (
            <p className="text-xs text-foreground-muted">
              {ledgerMeta.window
                ? t('inventory.ledger.window', { days: ledgerMeta.window.days })
                : ''}
              {ledgerMeta.capped ? ` ${t('inventory.ledger.capped', { cap: f.number(LEDGER_COUNT_CAP) })}` : ''}
            </p>
          )}

          <ListBusy busy={loading} dim={!loading}>
          {loading ? (
            <LoadingTable columns={LEDGER_SORT_COLS.map(c => c.label)} numeric={LEDGER_SORT_COLS.filter(c => c.type === 'number').map(c => c.label)} />
          ) : (
            <div className="bg-surface-elevated rounded-xl border border-border-default overflow-hidden" data-tour="inventory.table">
              <div className="overflow-x-auto">
                <table className="table-stack w-full text-sm">
                  <thead className="bg-surface-secondary border-b border-border-default">
                    <tr>
                      <SortTh col={LEDGER_SORT_COLS[0]} className={SORT_TH} />
                      <SortTh col={LEDGER_SORT_COLS[1]} className={SORT_TH} />
                      <SortTh col={LEDGER_SORT_COLS[2]} className={SORT_TH} />
                      <SortTh col={LEDGER_SORT_COLS[3]} align="right" className={SORT_TH} />
                      <SortTh col={LEDGER_SORT_COLS[4]} align="right" className={SORT_TH} />
                      <SortTh col={LEDGER_SORT_COLS[5]} className={`${SORT_TH} hidden md:table-cell`} />
                      <SortTh col={LEDGER_SORT_COLS[6]} className={`${SORT_TH} hidden md:table-cell`} />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-default">
                    {transactions.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-foreground-secondary text-sm">
                          {ledgerFilters ? t('inventory.ledger.noMatch') : ledgerMeta?.window ? t('inventory.ledger.noneInWindow', { days: ledgerMeta.window.days }) : t('inventory.ledger.none')}
                        </td>
                      </tr>
                    )}
                    {ledgerGroups.map(group => {
                      const multi = group.txs.length > 1
                      const expanded = expandedGroups.has(group.refId)
                      const totalChange =
                        Math.round(group.txs.reduce((s, row) => s + Number(row.quantity_change), 0) * 1000) / 1000
                      const txType = group.txs[0].transaction_type

                      // Build per-product sub-groups within this reference group
                      type ProductSubGroup = {
                        key: string
                        productId: string
                        variantId: string | null
                        subVariantId: string | null
                        txs: StockTransaction[]
                      }
                      const productSubGroups: ProductSubGroup[] = []
                      for (const tx of group.txs) {
                        const pKey = `${tx.product_id}::${tx.variant_id || ''}::${tx.sub_variant_id || ''}`
                        const existing = productSubGroups.find(g => g.key === pKey)
                        if (existing) existing.txs.push(tx)
                        else
                          productSubGroups.push({
                            key: pKey,
                            productId: tx.product_id,
                            variantId: tx.variant_id,
                            subVariantId: tx.sub_variant_id ?? null,
                            txs: [tx],
                          })
                      }
                      const productCount = productSubGroups.length

                      const refLink =
                        group.refType === 'order' && group.linkId ? (
                          <Link
                            href={ap(`/admin/invoices/${group.linkId}/view`)}
                            className="font-mono text-accent-500 hover:underline underline-offset-2"
                          >
                            {group.refLabel || (group.linkId || group.refId).slice(0, 8) + '…'}
                          </Link>
                        ) : group.refType === 'cash_sale' && group.linkId ? (
                          <Link
                            href={ap(`/admin/cash-sale/${group.linkId}/view`)}
                            className="font-mono text-accent-500 hover:underline underline-offset-2"
                          >
                            {group.refLabel || (group.linkId || group.refId).slice(0, 8) + '…'}
                          </Link>
                        ) : group.refType === 'grn' && canFinancial ? (
                          <Link
                            href={ap(`/admin/financial?tab=grn`)}
                            className="font-mono text-accent-500 hover:underline underline-offset-2"
                          >
                            {group.refLabel || (group.linkId || group.refId).slice(0, 8) + '…'}
                          </Link>
                        ) : (
                          <span className="font-mono text-foreground-secondary">
                            {group.refType} / {(group.linkId || group.refId).slice(0, 8)}…
                          </span>
                        )

                      function fmtChange(n: number) {
                        const sign = n > 0 ? '+' : n < 0 ? '−' : ''
                        return `${sign}${Math.abs(n)}`
                      }

                      function BatchCell({ tx }: { tx: StockTransaction }) {
                        if (tx.serial_number)
                          return (
                            <div className="space-y-0.5">
                              <span className="font-mono text-foreground-secondary"><Ltr>{tx.serial_number}</Ltr></span>
                              {tx.lot_number && (
                                <span className="block font-mono text-xs text-foreground-muted"><Ltr>{tx.lot_number}</Ltr></span>
                              )}
                              {tx.expiry_date &&
                                (() => {
                                  const d = new Date(tx.expiry_date)
                                  const now = new Date()
                                  const diffDays = Math.floor((d.getTime() - now.getTime()) / 86400000)
                                  const cls =
                                    diffDays < 0
                                      ? 'bg-red-500/10 text-red-500'
                                      : diffDays <= 30
                                        ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                                        : 'bg-green-500/10 text-green-700 dark:text-green-400'
                                  return (
                                    <span className={`inline-flex px-1.5 py-0.5 rounded text-xs font-medium ${cls}`}>
                                      {formatDate(tx.expiry_date)}
                                    </span>
                                  )
                                })()}
                            </div>
                          )
                        if (tx.lot_number)
                          return (
                            <div className="space-y-0.5">
                              <span className="font-mono text-foreground-secondary"><Ltr>{tx.lot_number}</Ltr></span>
                              {tx.expiry_date &&
                                (() => {
                                  const d = new Date(tx.expiry_date)
                                  const now = new Date()
                                  const diffDays = Math.floor((d.getTime() - now.getTime()) / 86400000)
                                  const cls =
                                    diffDays < 0
                                      ? 'bg-red-500/10 text-red-500'
                                      : diffDays <= 30
                                        ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                                        : 'bg-green-500/10 text-green-700 dark:text-green-400'
                                  return (
                                    <span className={`inline-flex px-1.5 py-0.5 rounded text-xs font-medium ${cls}`}>
                                      {formatDate(tx.expiry_date)}
                                    </span>
                                  )
                                })()}
                            </div>
                          )
                        return <span className="text-foreground-muted">—</span>
                      }

                      // Single-product, single-tx: flat row (no grouping chrome)
                      if (!multi) {
                        const tx = group.txs[0]
                        const chg = Number(tx.quantity_change)
                        return (
                          <tr key={tx.id} className="hover:bg-surface-secondary/50 transition-colors">
                            <td className="px-4 py-3 text-foreground-secondary whitespace-nowrap text-xs">
                              {f.date(tx.created_at)}
                            </td>
                            <td className="px-4 py-3 text-foreground">
                              <HoverCard
                                trigger={
                                  <ProductLink
                                    productId={tx.product_id}
                                    className="font-medium hover:text-accent-500 hover:underline underline-offset-2 max-md:relative max-md:hit-44"
                                  >
                                    {tx.product_name}
                                    {tx.variant_name && (
                                      <span className="text-foreground-secondary font-normal">
                                        {' '}
                                        / {tx.variant_name}
                                        {tx.sub_variant_name ? ` / ${tx.sub_variant_name}` : ''}
                                      </span>
                                    )}
                                  </ProductLink>
                                }
                                align="left"
                                side="bottom"
                                width="260px"
                              >
                                <div className="p-3 space-y-2">
                                  <p className="text-sm font-semibold text-foreground leading-tight">
                                    {tx.product_name}
                                  </p>
                                  {tx.variant_name && (
                                    <p className="text-xs text-foreground-secondary">
                                      {tx.variant_name}
                                      {tx.sub_variant_name ? ` / ${tx.sub_variant_name}` : ''}
                                    </p>
                                  )}
                                  {tx.product_sku && (
                                    <p className="text-xs font-mono text-foreground-muted inline-flex max-w-full items-center gap-1">
                                      <span className="min-w-0 break-all"><Ltr>{tx.product_sku}</Ltr></span>
                                      <CopySku sku={tx.product_sku} />
                                    </p>
                                  )}
                                  <div className="border-t border-border-default pt-2 space-y-1.5 text-xs">
                                    <div className="flex justify-between">
                                      <span className="text-foreground-secondary">{t('inventory.columns.type')}</span>
                                      <span
                                        className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${TYPE_BADGE[tx.transaction_type] || ''}`}
                                      >
                                        {typeWord(tx.transaction_type)}
                                      </span>
                                    </div>
                                    <div className="flex justify-between">
                                      <span className="text-foreground-secondary">{t('inventory.columns.change')}</span>
                                      <span
                                        className={`font-mono font-semibold ${chg > 0 ? 'text-green-600 dark:text-green-400' : chg < 0 ? 'text-red-500' : 'text-foreground-secondary'}`}
                                      >
                                        <Ltr>{fmtChange(chg)}</Ltr>
                                      </span>
                                    </div>
                                    <div className="flex justify-between">
                                      <span className="text-foreground-secondary">{t('inventory.ledger.balanceAfter')}</span>
                                      <span className="font-mono font-medium text-foreground">
                                        {Number(tx.quantity_after)}
                                      </span>
                                    </div>
                                    {tx.notes && (
                                      <div className="pt-1 border-t border-border-default">
                                        <p className="text-foreground-secondary leading-snug [overflow-wrap:anywhere]">
                                          {tx.notes === CORRECTION ? t('stockMovements.correction') : tx.notes}
                                        </p>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </HoverCard>
                              {tx.product_sku && (
                                <p className="text-xs text-foreground-muted font-mono mt-0.5 inline-flex items-center gap-1">
                                  <span className="min-w-0 break-all"><Ltr>{tx.product_sku}</Ltr></span>
                                  <CopySku sku={tx.product_sku} />
                                </p>
                              )}
                            </td>
                            <td data-label={LEDGER_SORT_COLS[2].label} className="px-4 py-3">
                              <span
                                className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium capitalize ${TYPE_BADGE[tx.transaction_type] || ''}`}
                              >
                                {typeWord(tx.transaction_type)}
                              </span>
                            </td>
                            <td data-label={LEDGER_SORT_COLS[3].label}
                              className={`px-4 py-3 text-end font-mono font-semibold ${chg > 0 ? 'text-green-600 dark:text-green-400' : chg < 0 ? 'text-red-500' : 'text-foreground-secondary'}`}
                            >
                              <Ltr>{fmtChange(chg)}</Ltr>
                              {tx.quantity_in_unit != null && tx.unit_label && (
                                <span className="block text-xs font-normal text-foreground-muted">
                                  <Ltr>
                                    ({Number(tx.quantity_in_unit) > 0 ? '+' : ''}
                                    {Number(tx.quantity_in_unit)} {tx.unit_label})
                                  </Ltr>
                                </span>
                              )}
                            </td>
                            <td data-label={LEDGER_SORT_COLS[4].label} className="px-4 py-3 text-end font-mono text-foreground font-medium">
                              {Number(tx.quantity_after)}
                            </td>
                            <td data-label={LEDGER_SORT_COLS[5].label} className="px-4 py-3 text-xs hidden md:table-cell">{refLink}</td>
                            <td data-label={LEDGER_SORT_COLS[6].label} className="px-4 py-3 text-xs hidden md:table-cell">
                              <BatchCell tx={tx} />
                            </td>
                          </tr>
                        )
                      }

                      return (
                        <React.Fragment key={`group-${group.refId}`}>
                          {/* Level-1: GRN / order header — collapses all products */}
                          <tr
                            className="bg-surface-secondary/60 hover:bg-surface-secondary cursor-pointer transition-colors select-none"
                            onClick={() => toggleGroup(group.refId)}
                          >
                            <td className="px-4 py-2.5 text-foreground-secondary whitespace-nowrap text-xs">
                              {f.date(group.date)}
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="flex items-center gap-2">
                                <ChevronRight aria-hidden className={`w-3.5 h-3.5 text-foreground-secondary shrink-0 transition-transform ${expanded ? 'rotate-90' : ''}`} />
                                <span className="text-sm font-medium text-foreground">
                                  {productCount === 1 ? (
                                    <>
                                      {group.txs[0].product_name}
                                      {group.txs[0].variant_name && (
                                        <span className="text-foreground-secondary font-normal">
                                          {' '}
                                          / {group.txs[0].variant_name}
                                        </span>
                                      )}
                                    </>
                                  ) : (
                                    t('inventory.ledger.productCount', { count: productCount })
                                  )}
                                  <span className="ms-2 text-xs text-foreground-muted font-normal">
                                    {t('inventory.ledger.entries', { count: group.txs.length })}
                                  </span>
                                </span>
                              </div>
                            </td>
                            <td data-label={LEDGER_SORT_COLS[2].label} className="px-4 py-2.5">
                              <span
                                className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium capitalize ${TYPE_BADGE[txType] || ''}`}
                              >
                                {typeWord(txType)}
                              </span>
                            </td>
                            <td data-label={LEDGER_SORT_COLS[3].label}
                              className={`px-4 py-2.5 text-end font-mono font-semibold ${totalChange > 0 ? 'text-green-600 dark:text-green-400' : totalChange < 0 ? 'text-red-500' : 'text-foreground-secondary'}`}
                            >
                              {fmtChange(totalChange)}
                              <span className="block text-xs font-normal text-foreground-muted">{t('inventory.ledger.netTotal')}</span>
                            </td>
                            <td data-label={LEDGER_SORT_COLS[4].label} className="px-4 py-2.5 text-end text-foreground-muted text-xs font-mono">—</td>
                            <td data-label={LEDGER_SORT_COLS[5].label} className="px-4 py-2.5 text-xs hidden md:table-cell">{refLink}</td>
                            <td data-label={LEDGER_SORT_COLS[6].label} className="px-4 py-2.5 hidden md:table-cell" />
                          </tr>

                          {/* Level-2: per-product rows (shown when level-1 expanded) */}
                          {expanded &&
                            productSubGroups.map(pg => {
                              const pgTotalChange =
                                Math.round(pg.txs.reduce((s, row) => s + Number(row.quantity_change), 0) * 1000) / 1000
                              const isSerialPg = pg.txs.length > 1 && pg.txs.every(row => row.serial_number)
                              const isBatchPg =
                                !isSerialPg && pg.txs.length > 1 && pg.txs.some(row => row.lot_number || row.batch_id)
                              const isExpandable = isSerialPg || isBatchPg
                              const serialKey = `${group.refId}::${pg.key}`
                              const serialExpanded = expandedSerialProducts.has(serialKey)
                              const repTx = pg.txs[pg.txs.length - 1] // last tx has final balance

                              return (
                                <React.Fragment key={`pg-${pg.key}`}>
                                  {/* Product row — clickable if it has serial or batch sub-rows */}
                                  <tr
                                    className={`bg-surface/40 transition-colors border-s-2 border-accent-500/30 ${isExpandable ? 'cursor-pointer hover:bg-surface-secondary/30 select-none' : 'hover:bg-surface-secondary/20'}`}
                                    onClick={isExpandable ? () => toggleSerialProduct(serialKey) : undefined}
                                  >
                                    <td className="px-4 py-2.5 text-foreground-secondary whitespace-nowrap text-xs ps-8" />
                                    <td className="px-4 py-2.5 ps-8 text-foreground">
                                      <div className="flex items-center gap-2">
                                        {isExpandable && (
                                          <ChevronRight aria-hidden className={`w-3 h-3 text-foreground-secondary shrink-0 transition-transform ${serialExpanded ? 'rotate-90' : ''}`} />
                                        )}
                                        <div>
                                          <ProductLink
                                            productId={repTx.product_id}
                                            className="text-sm font-medium hover:text-accent-500 hover:underline underline-offset-2"
                                          >
                                            {repTx.product_name}
                                            {repTx.variant_name && (
                                              <span className="text-foreground-secondary font-normal">
                                                {' '}
                                                / {repTx.variant_name}
                                                {repTx.sub_variant_name ? ` / ${repTx.sub_variant_name}` : ''}
                                              </span>
                                            )}
                                          </ProductLink>
                                          {repTx.product_sku && (
                                            <p className="text-xs text-foreground-muted font-mono mt-0.5 inline-flex items-center gap-1">
                                              <span className="min-w-0 break-all"><Ltr>{repTx.product_sku}</Ltr></span>
                                              <CopySku sku={repTx.product_sku} />
                                            </p>
                                          )}
                                          {isSerialPg && (
                                            <p className="text-xs text-foreground-muted mt-0.5">
                                              {serialExpanded
                                                ? t('inventory.ledger.serialsCollapse', { count: pg.txs.length })
                                                : t('inventory.ledger.serialsExpand', { count: pg.txs.length })}
                                            </p>
                                          )}
                                          {isBatchPg && (
                                            <p className="text-xs text-foreground-muted mt-0.5">
                                              {serialExpanded
                                                ? t('inventory.ledger.batchesCollapse', { count: pg.txs.length })
                                                : t('inventory.ledger.batchesExpand', { count: pg.txs.length })}
                                            </p>
                                          )}
                                        </div>
                                      </div>
                                    </td>
                                    <td data-label={LEDGER_SORT_COLS[2].label} className="px-4 py-2.5" />
                                    <td data-label={LEDGER_SORT_COLS[3].label}
                                      className={`px-4 py-2.5 text-end font-mono font-semibold text-sm ${pgTotalChange > 0 ? 'text-green-600 dark:text-green-400' : pgTotalChange < 0 ? 'text-red-500' : 'text-foreground-secondary'}`}
                                    >
                                      {fmtChange(pgTotalChange)}
                                      {isExpandable && (
                                        <span className="block text-xs font-normal text-foreground-muted">
                                          {t('inventory.ledger.netTotal')}
                                        </span>
                                      )}
                                    </td>
                                    <td data-label={LEDGER_SORT_COLS[4].label} className="px-4 py-2.5 text-end font-mono text-foreground font-medium text-sm">
                                      {isExpandable ? '—' : Number(repTx.quantity_after)}
                                    </td>
                                    <td data-label={LEDGER_SORT_COLS[5].label} className="px-4 py-2.5 text-xs hidden md:table-cell" />
                                    <td data-label={LEDGER_SORT_COLS[6].label} className="px-4 py-2.5 text-xs hidden md:table-cell">
                                      {isSerialPg ? (
                                        <span className="font-mono text-xs text-foreground-secondary">
                                          {pg.txs
                                            .slice(0, 2)
                                            .map(row => row.serial_number)
                                            .join(', ')}
                                          {pg.txs.length > 2 ? ` ${t('inventory.ledger.more', { count: pg.txs.length - 2 })}` : ''}
                                        </span>
                                      ) : isBatchPg ? (
                                        <span className="font-mono text-xs text-foreground-secondary">
                                          {pg.txs
                                            .slice(0, 2)
                                            .map(row => row.lot_number)
                                            .filter(Boolean)
                                            .join(', ')}
                                          {pg.txs.length > 2 ? ` ${t('inventory.ledger.more', { count: pg.txs.length - 2 })}` : ''}
                                        </span>
                                      ) : (
                                        <BatchCell tx={repTx} />
                                      )}
                                    </td>
                                  </tr>

                                  {/* Level-3: individual serial rows */}
                                  {isSerialPg &&
                                    serialExpanded &&
                                    pg.txs.map(tx => {
                                      const chg = Number(tx.quantity_change)
                                      return (
                                        <tr
                                          key={tx.id}
                                          className="bg-surface/20 hover:bg-surface-secondary/20 transition-colors border-s-4 border-accent-500/20"
                                        >
                                          <td className="px-4 py-2 text-foreground-secondary whitespace-nowrap text-xs ps-14" />
                                          <td className="px-4 py-2 ps-14 text-foreground">
                                            <span className="break-all font-mono text-xs text-foreground-secondary">
                                              {tx.serial_number}
                                            </span>
                                            {tx.lot_number && (
                                              <span className="block font-mono text-xs text-foreground-muted">
                                                {tx.lot_number}
                                              </span>
                                            )}
                                          </td>
                                          <td data-label={LEDGER_SORT_COLS[2].label} className="px-4 py-2" />
                                          <td data-label={LEDGER_SORT_COLS[3].label}
                                            className={`px-4 py-2 text-end font-mono text-sm ${chg > 0 ? 'text-green-600 dark:text-green-400' : chg < 0 ? 'text-red-500' : 'text-foreground-secondary'}`}
                                          >
                                            <Ltr>{fmtChange(chg)}</Ltr>
                                          </td>
                                          <td data-label={LEDGER_SORT_COLS[4].label} className="px-4 py-2 text-end font-mono text-foreground text-sm">
                                            {Number(tx.quantity_after)}
                                          </td>
                                          <td data-label={LEDGER_SORT_COLS[5].label} className="px-4 py-2 hidden md:table-cell" />
                                          <td data-label={LEDGER_SORT_COLS[6].label} className="px-4 py-2 text-xs hidden md:table-cell">
                                            {tx.expiry_date &&
                                              (() => {
                                                const d = new Date(tx.expiry_date)
                                                const now = new Date()
                                                const diffDays = Math.floor((d.getTime() - now.getTime()) / 86400000)
                                                const cls =
                                                  diffDays < 0
                                                    ? 'bg-red-500/10 text-red-500'
                                                    : diffDays <= 30
                                                      ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                                                      : 'bg-green-500/10 text-green-700 dark:text-green-400'
                                                return (
                                                  <span
                                                    className={`inline-flex px-1.5 py-0.5 rounded text-xs font-medium ${cls}`}
                                                  >
                                                    {formatDate(tx.expiry_date)}
                                                  </span>
                                                )
                                              })()}
                                          </td>
                                        </tr>
                                      )
                                    })}

                                  {/* Level-3: individual batch/lot rows */}
                                  {isBatchPg &&
                                    serialExpanded &&
                                    pg.txs.map(tx => {
                                      const chg = Number(tx.quantity_change)
                                      return (
                                        <tr
                                          key={tx.id}
                                          className="bg-surface/20 hover:bg-surface-secondary/20 transition-colors border-s-4 border-accent-500/20"
                                        >
                                          <td className="px-4 py-2 text-foreground-secondary whitespace-nowrap text-xs ps-14" />
                                          <td className="px-4 py-2 ps-14 text-foreground">
                                            <span className="font-mono text-xs text-foreground-secondary">
                                              {tx.lot_number || '—'}
                                            </span>
                                          </td>
                                          <td data-label={LEDGER_SORT_COLS[2].label} className="px-4 py-2" />
                                          <td data-label={LEDGER_SORT_COLS[3].label}
                                            className={`px-4 py-2 text-end font-mono text-sm ${chg > 0 ? 'text-green-600 dark:text-green-400' : chg < 0 ? 'text-red-500' : 'text-foreground-secondary'}`}
                                          >
                                            <Ltr>{fmtChange(chg)}</Ltr>
                                          </td>
                                          <td data-label={LEDGER_SORT_COLS[4].label} className="px-4 py-2 text-end font-mono text-foreground text-sm">
                                            {Number(tx.quantity_after)}
                                          </td>
                                          <td data-label={LEDGER_SORT_COLS[5].label} className="px-4 py-2 hidden md:table-cell" />
                                          <td data-label={LEDGER_SORT_COLS[6].label} className="px-4 py-2 text-xs hidden md:table-cell">
                                            {tx.expiry_date &&
                                              (() => {
                                                const d = new Date(tx.expiry_date)
                                                const now = new Date()
                                                const diffDays = Math.floor((d.getTime() - now.getTime()) / 86400000)
                                                const cls =
                                                  diffDays < 0
                                                    ? 'bg-red-500/10 text-red-500'
                                                    : diffDays <= 30
                                                      ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                                                      : 'bg-green-500/10 text-green-700 dark:text-green-400'
                                                return (
                                                  <span
                                                    className={`inline-flex px-1.5 py-0.5 rounded text-xs font-medium ${cls}`}
                                                  >
                                                    {formatDate(tx.expiry_date)}
                                                  </span>
                                                )
                                              })()}
                                          </td>
                                        </tr>
                                      )
                                    })}
                                </React.Fragment>
                              )
                            })}
                        </React.Fragment>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <div className="px-4 pb-4">
                <InfiniteFooter shown={transactions.length} control={txList} noun={t('inventory.ledger.footerNoun')} />
              </div>
            </div>
          )}
          </ListBusy>
        </div>
      ) : (
        <div className="space-y-4">
          <div data-tour="inventory.filters">
          <ListFilters
            entity="inventory.valuation"
            fields={VALUATION_FIELDS}
            aliases={VALUATION_ALIASES}
            search={PRODUCT_SEARCH}
            noun={t('inventory.valuation.noun')}
            tab="valuation"
            exportable
          />
          </div>

          {valuation ? (
            <>
              <WidgetArea area="inventory.valuation.kpis" className={india ? 'grid grid-cols-2 sm:grid-cols-4 gap-3' : 'grid grid-cols-2 sm:grid-cols-3 gap-3'}>
                <SummaryCard
                  label={india ? t('inventory.valuation.stockValueEx') : abroadValue}
                  value={money0(valuation.totalValue || 0)}
                  accent
                  sub={t('inventory.valuation.nSkus', { count: valTotal })}
                />
                {india && (
                  <SummaryCard
                    label={t('inventory.valuation.stockValueIncl')}
                    value={money0(valuation.totalValueInclGst || 0)}
                    accent
                    sub={valFilters ? t('inventory.valuation.matching') : t('inventory.valuation.allProducts')}
                  />
                )}
                <SummaryCard label={t('inventory.valuation.totalSkus')} value={String(valTotal)} sub={valFilters ? t('inventory.valuation.matching') : t('inventory.valuation.acrossAll')} />
                <SummaryCard
                  label={t('inventory.valuation.inStock')}
                  value={String(
                    valuation.inStockCount ?? allValRows.filter(p => parseFloat(p.inventory_quantity || '0') > 0).length
                  )}
                  sub={valFilters ? t('inventory.valuation.matching') : t('inventory.valuation.acrossAll')}
                />
              </WidgetArea>
            </>
          ) : shownTotals?.failed ? (
            <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-foreground-muted">
              {t('inventory.valuation.totalsFailed')}
              <button type="button" onClick={retryTotals} className="font-medium text-accent-500 hover:text-accent-600 transition-colors max-md:relative max-md:hit-44">
                {tc('actions.retry')}
              </button>
            </p>
          ) : (
            <LoadingKpis labels={india ? [t('inventory.valuation.stockValueEx'), t('inventory.valuation.stockValueIncl'), t('inventory.valuation.totalSkus'), t('inventory.valuation.inStock')] : [abroadValue, t('inventory.valuation.totalSkus'), t('inventory.valuation.inStock')]} />
          )}
          <ListBusy busy={loading} dim={!loading}>
          {loading ? (
            <LoadingTable columns={valCols.map(c => c.label)} numeric={valCols.filter(c => c.type === 'number').map(c => c.label)} />
          ) : (
            <>
              <div className="bg-surface-elevated rounded-xl border border-border-default overflow-hidden" data-tour="inventory.table">
                <div className="overflow-x-auto">
                  {/* Below md: price, GST % and incl.-GST value (abroad: price) are hidden so quantity, value and Adjust fit on a phone. */}
                  <table className={india ? 'w-full text-sm tabular-nums max-md:[&>*>tr>:nth-child(6)]:hidden max-md:[&>*>tr>:nth-child(7)]:hidden max-md:[&>*>tr>:nth-child(9)]:hidden' : 'w-full text-sm tabular-nums max-md:[&>*>tr>:nth-child(6)]:hidden'}>
                    <thead className="bg-surface-secondary border-b border-border-default">
                      <tr>
                        <SortTh col={VAL_SORT_COLS[0]} className={VAL_TH} />
                        <SortTh col={VAL_SORT_COLS[1]} className={`${VAL_TH} hidden sm:table-cell`} />
                        <SortTh col={VAL_SORT_COLS[2]} className={`${VAL_TH} hidden md:table-cell`} />
                        <SortTh col={VAL_SORT_COLS[3]} align="right" className={VAL_TH} />
                        <SortTh col={VAL_SORT_COLS[4]} align="center" className={`${VAL_TH} hidden sm:table-cell`} />
                        <SortTh col={VAL_SORT_COLS[5]} align="right" className={VAL_TH} />
                        {india && <SortTh col={VAL_SORT_COLS[6]} align="right" className={VAL_TH} />}
                        <SortTh col={VAL_SORT_COLS[7]} align="right" className={VAL_TH} />
                        {india && <SortTh col={VAL_SORT_COLS[8]} align="right" className={VAL_TH} />}
                        <th className="px-3 py-2.5 text-end whitespace-nowrap text-xs font-medium text-foreground-muted uppercase tracking-wider md:w-[130px]">
                          {t('inventory.valuation.actions')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-default">
                      {valTree.length === 0 && (
                        <tr>
                          <td colSpan={10} className="py-12 text-center text-foreground-secondary text-sm">
                            {valFilters ? t('inventory.valuation.noMatch') : t('inventory.valuation.noneInStock')}
                          </td>
                        </tr>
                      )}
                      {valTree.map(prod => {
                        const productExpanded = expandedValProducts.has(prod.productId)
                        const chevron = (expanded: boolean) => (
                          <ChevronRight aria-hidden className={`w-4 h-4 shrink-0 transition-transform ${expanded ? 'rotate-90' : ''}`} />
                        )

                        if (prod.simpleLeaf && prod.variants.length === 0) {
                          const p = prod.simpleLeaf
                          const firstCell = (
                            <HoverCard
                              trigger={
                                <ProductLink
                                  productId={p.id}
                                  className="hover:text-accent-500 hover:underline underline-offset-2"
                                >
                                  {p.name}
                                </ProductLink>
                              }
                              align="left"
                              side="bottom"
                              width="260px"
                            >
                              <div className="p-3 space-y-2">
                                <p className="text-sm font-semibold text-foreground leading-tight">{p.name}</p>
                                {(p.row_sku || p.sku) && (
                                  <p className="break-all text-xs font-mono text-foreground-muted">{p.row_sku || p.sku}</p>
                                )}
                                <div className="border-t border-border-default pt-2 space-y-1.5 text-xs">
                                  <div className="flex justify-between">
                                    <span className="text-foreground-secondary">{t('inventory.columns.stock')}</span>
                                    <span className="font-semibold text-foreground">
                                      {parseFloat(p.inventory_quantity || '0')}
                                    </span>
                                  </div>
                                  <div className="flex justify-between">
                                    <span className="text-foreground-secondary">{india ? t('inventory.valuation.priceExGst') : abroadPrice}</span>
                                    <span className="font-medium text-foreground">
                                      {unitMoney(parseFloat(p.cost_price || '0'))}
                                    </span>
                                  </div>
                                  <div className="flex justify-between">
                                    <span className="text-foreground-secondary">{t('inventory.valuation.stockValue')}</span>
                                    <span className="font-semibold text-foreground">
                                      {money0(
                                        parseFloat(p.inventory_quantity || '0') * parseFloat(p.cost_price || '0')
                                      )}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </HoverCard>
                          )
                          return renderValLeaf(p, firstCell, '—')
                        }

                        return (
                          <React.Fragment key={prod.productId}>
                            <tr className="hover:bg-surface-secondary/50 transition-colors">
                              <td className="px-3 py-2 font-medium text-foreground min-w-[9rem] md:min-w-[14rem] max-w-[22rem]">
                                <button
                                  onClick={() => toggleValProduct(prod.productId)}
                                  className="flex items-center gap-1.5 text-start hover:text-secondary-500 transition-colors"
                                >
                                  {chevron(productExpanded)}
                                  <HoverCard
                                    trigger={
                                      <ProductLink
                                        productId={prod.head.id}
                                        className="hover:text-accent-500 hover:underline underline-offset-2"
                                      >
                                        {prod.head.name}
                                      </ProductLink>
                                    }
                                    align="left"
                                    side="bottom"
                                    width="260px"
                                  >
                                    <div className="p-3 space-y-2">
                                      <p className="text-sm font-semibold text-foreground leading-tight">
                                        {prod.head.name}
                                      </p>
                                      {(prod.head.row_sku || prod.head.sku) && (
                                        <p className="break-all text-xs font-mono text-foreground-muted">
                                          {prod.head.row_sku || prod.head.sku}
                                        </p>
                                      )}
                                      <div className="border-t border-border-default pt-2 space-y-1.5 text-xs">
                                        <div className="flex justify-between">
                                          <span className="text-foreground-secondary">{t('inventory.columns.stock')}</span>
                                          <span className="font-semibold text-foreground">{prod.stock}</span>
                                        </div>
                                        <div className="flex justify-between">
                                          <span className="text-foreground-secondary">{t('inventory.valuation.stockValue')}</span>
                                          <span className="font-semibold text-foreground">
                                            {money0(prod.valueEx)}
                                          </span>
                                        </div>
                                      </div>
                                    </div>
                                  </HoverCard>
                                </button>
                              </td>
                              <td className="px-3 py-2 text-foreground-secondary hidden sm:table-cell">—</td>
                              <td className="px-3 py-2 font-mono text-xs whitespace-nowrap text-foreground-secondary hidden md:table-cell">
                                <span className="inline-flex items-center gap-1">
                                  <span className="max-w-[10rem] truncate" title={prod.head.row_sku || prod.head.sku || undefined}>{prod.head.row_sku || prod.head.sku || '—'}</span>
                                  {(prod.head.row_sku || prod.head.sku) && (
                                    <CopySku sku={prod.head.row_sku || prod.head.sku} />
                                  )}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-end whitespace-nowrap font-medium text-foreground">{prod.stock}</td>
                              <td className="px-3 py-2 text-center text-foreground-muted text-xs hidden sm:table-cell">
                                —
                              </td>
                              <td className="px-3 py-2 text-end whitespace-nowrap text-foreground-muted">—</td>
                              {india && <td className="px-3 py-2 text-end whitespace-nowrap text-foreground-muted text-sm">—</td>}
                              <td className="px-3 py-2 text-end whitespace-nowrap font-semibold text-foreground">
                                {money0(prod.valueEx)}
                              </td>
                              {india && (
                                <td className="px-3 py-2 text-end whitespace-nowrap font-semibold text-foreground">
                                  {money0(prod.valueIncl)}
                                </td>
                              )}
                              <td className="px-3 py-2 text-end whitespace-nowrap text-foreground-muted">—</td>
                            </tr>
                            {productExpanded &&
                              prod.variants.map(variant => {
                                const variantExpanded = expandedValVariants.has(variant.variantId)
                                const hasSubs = variant.subVariants.length > 0

                                if (!hasSubs && variant.leaf) {
                                  const p = variant.leaf
                                  const firstCell = (
                                    <span className="ps-8 flex items-center gap-1.5">
                                      <span className="text-foreground-secondary">{p.variant_name || '—'}</span>
                                    </span>
                                  )
                                  return renderValLeaf(p, firstCell, p.variant_name || '—')
                                }

                                const vHead = variant.leaf || variant.subVariants[0]
                                return (
                                  <React.Fragment key={variant.variantId}>
                                    <tr className="hover:bg-surface-secondary/50 transition-colors">
                                      <td className="px-3 py-2 font-medium text-foreground min-w-[9rem] md:min-w-[14rem] max-w-[22rem]">
                                        <button
                                          onClick={() => toggleValVariant(variant.variantId)}
                                          className="ps-8 flex items-center gap-1.5 text-start hover:text-secondary-500 transition-colors"
                                        >
                                          {chevron(variantExpanded)}
                                          <span className="text-foreground-secondary">{vHead.variant_name || '—'}</span>
                                        </button>
                                      </td>
                                      <td className="px-3 py-2 text-foreground-secondary hidden sm:table-cell">
                                        {vHead.variant_name || '—'}
                                      </td>
                                      <td className="px-3 py-2 font-mono text-xs whitespace-nowrap text-foreground-secondary hidden md:table-cell">
                                        <span className="inline-flex items-center gap-1">
                                          <span className="max-w-[10rem] truncate" title={vHead.row_sku || vHead.sku || undefined}>{vHead.row_sku || vHead.sku || '—'}</span>
                                          {(vHead.row_sku || vHead.sku) && <CopySku sku={vHead.row_sku || vHead.sku} />}
                                        </span>
                                      </td>
                                      <td className="px-3 py-2 text-end whitespace-nowrap font-medium text-foreground">
                                        {variant.stock}
                                      </td>
                                      <td className="px-3 py-2 text-center text-foreground-muted text-xs hidden sm:table-cell">
                                        —
                                      </td>
                                      <td className="px-3 py-2 text-end whitespace-nowrap text-foreground-muted">—</td>
                                      {india && <td className="px-3 py-2 text-end whitespace-nowrap text-foreground-muted text-sm">—</td>}
                                      <td className="px-3 py-2 text-end whitespace-nowrap font-semibold text-foreground">
                                        {money0(variant.valueEx)}
                                      </td>
                                      {india && (
                                        <td className="px-3 py-2 text-end whitespace-nowrap font-semibold text-foreground">
                                          {money0(variant.valueIncl)}
                                        </td>
                                      )}
                                      <td className="px-3 py-2 text-end whitespace-nowrap text-foreground-muted">—</td>
                                    </tr>
                                    {variantExpanded &&
                                      variant.subVariants.map(sv => {
                                        const firstCell = (
                                          <span className="ps-12 flex items-center gap-1.5">
                                            <span className="text-foreground-secondary">
                                              {sv.sub_variant_name || '—'}
                                            </span>
                                          </span>
                                        )
                                        const variantCell = sv.variant_name
                                          ? sv.sub_variant_name
                                            ? `${sv.variant_name} / ${sv.sub_variant_name}`
                                            : sv.variant_name
                                          : sv.sub_variant_name || '—'
                                        return renderValLeaf(sv, firstCell, variantCell)
                                      })}
                                  </React.Fragment>
                                )
                              })}
                          </React.Fragment>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="px-4 pb-4">
                  <InfiniteFooter shown={valTree.length} control={{ ...valList, total: valuation?.total ?? null }} noun={t('inventory.valuation.footerNoun')} />
                </div>
              </div>
            </>
          )}
          </ListBusy>
        </div>
      )}
    </div>
  )
}

type Tab = 'overview' | StockView

const TAB_IDS: Tab[] = ['overview', 'ledger', 'valuation']

// Old links without a tab land on the list their filters belong to.
function initialTab(sp: URLSearchParams): Tab {
  const param = sp.get('tab')
  if (TAB_IDS.includes(param as Tab)) return param as Tab
  if (['ledger_search', 'ledger_from', 'ledger_to'].some(k => sp.get(k))) return 'ledger'
  if (['val_search', 'val_category', 'val_brand', 'val_stock'].some(k => sp.get(k))) return 'valuation'
  return 'overview'
}

export default function InventoryClient() {
  const t = useTranslations('admin.commerce')
  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: t('inventory.tabs.overview') },
    { id: 'ledger', label: t('inventory.tabs.ledger') },
    { id: 'valuation', label: t('inventory.tabs.valuation') },
  ]
  const searchParams = useSearchParams()
  const router = useRouter()
  const [tab, setTab] = useState<Tab>(() => initialTab(new URLSearchParams(searchParams.toString())))

  // Switching tabs keeps the filters (search and from / to are shared by the tabs that have them).
  function handleTabChange(key: Tab) {
    setTab(key)
    const p = new URLSearchParams(searchParams.toString())
    p.set('tab', key)
    p.delete('page')
    router.push(`${ap('/admin/inventory')}?${p}`, { scroll: false })
  }

  return (
    <TabActionsHost>
      <div className="space-y-5 max-md:space-y-4">
        <div data-tour="inventory.tabs">
          <Tabs tabs={tabs} value={tab} onChange={handleTabChange} />
        </div>
        <div>
          {tab === 'overview' && <div data-tour="inventory.overview"><InventoryOverviewTab /></div>}
          {tab !== 'overview' && <StockTab key={tab} view={tab} />}
        </div>
      </div>
    </TabActionsHost>
  )
}
