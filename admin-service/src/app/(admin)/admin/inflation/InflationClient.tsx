'use client'

import { useEffect, useState, useCallback, useMemo, Fragment } from 'react'
import { Undo2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { moneyText } from '@/lib/orders/store-money'
import IconButton from '@/components/ui/IconButton'
import AdminSelect, { SelectOption } from '@/components/admin/AdminSelect'
import { EmptyState, ErrorState, Pager, PageBody, SortTh, fetchJson, usePagedList, useListSort, PageHeader, LoadingTable, Sk, badgeCls, fieldInputCls, useActionToast, type SortCol } from '@/components/admin/kit'
import { useConfirm } from '@/contexts/ConfirmContext'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import InflationHistoryMobileList from './_components/InflationHistoryMobileList'
import { MobileSort } from '@/components/admin/kit/list-sort'
import InflationOverview from './_components/InflationOverview'
import { TabActionsHost } from '@/components/admin/kit'
import { TabLinks, useListTab } from '../products/_components/catalog-overview'

interface Category {
  id: string
  name: string
  parent_category_id: string | null
}

interface Brand {
  id: string
  name: string
}

interface PriceSnapshot {
  mrp_ex_gst: number | null
  mrp: number | null
  price_ex_gst: number | null
  base_price: number | null
}

interface PreviewVariant {
  id: string
  variant_name: string
  current: PriceSnapshot
  projected: PriceSnapshot
}

interface PreviewProduct {
  id: string
  name: string
  has_variants: boolean
  current: PriceSnapshot
  projected: PriceSnapshot
  variants: PreviewVariant[]
}

interface SnapshotVariant {
  id: string
  variant_name: string
  before: PriceSnapshot
  after: PriceSnapshot
}

interface SnapshotProduct {
  id: string
  name: string
  has_variants: boolean
  before: PriceSnapshot
  after: PriceSnapshot
  variants: SnapshotVariant[]
}

interface InflationLog {
  id: string
  category_name: string
  percentage: number
  applied_fields: string[]
  product_count: number
  applied_by: string
  applied_at: string
  snapshot: SnapshotProduct[] | null
  is_rollback: boolean
  rolled_back_at: string | null
  rolled_back_by: string | null
}

type T = (key: string) => string

// Abroad prices carry no GST: no ex-GST columns, and the MRP reads as the list price.
const previewColumns = (t: T, india: boolean): { key: keyof PriceSnapshot; label: string }[] =>
  india
    ? [
        { key: 'mrp_ex_gst', label: t('inflation.col.mrpExGst') },
        { key: 'mrp', label: t('inflation.col.mrpInclGst') },
        { key: 'price_ex_gst', label: t('inflation.col.sellingExGst') },
        { key: 'base_price', label: t('inflation.col.sellingInclGst') },
      ]
    : [
        { key: 'mrp', label: t('inflation.col.listPrice') },
        { key: 'base_price', label: t('inflation.col.sellingPrice') },
      ]

const logColumns = (t: T): SortCol[] => [
  { key: 'category', label: t('inflation.col.category') },
  { key: 'pct', label: '%', type: 'number' },
  { key: 'products', label: t('inflation.col.products'), type: 'number' },
  { key: 'applied_by', label: t('inflation.col.appliedBy') },
  { key: 'applied_at', label: t('inflation.col.date'), type: 'date' },
]

export default function InflationClient({ categories, brands }: { categories: Category[]; brands: Brand[] }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const formatters = useStoreFormatters()
  const india = useStoreIsIndia()
  const currency = useStoreConfig().region?.currency
  const fmt = (val: number | null): string => (val == null ? '—' : moneyText(val, currency, val.toFixed(2)))
  const dateOnly = (v: string) => formatters.date(v, { day: 'numeric', month: 'numeric', year: 'numeric' })
  const PREVIEW_COLS = previewColumns(t, india)
  const LOG_COLS = logColumns(t)
  const tab = useListTab()
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null)
  const [percentage, setPercentage] = useState('')
  const [productList, setProductList] = useState<
    { id: string; name: string; brand_id: string | null; brand_name: string | null }[]
  >([])
  const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(new Set())
  const [selectedBrandId, setSelectedBrandId] = useState<string>('')
  const [productListLoading, setProductListLoading] = useState(false)
  const [preview, setPreview] = useState<PreviewProduct[] | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [applying, setApplying] = useState(false)
  const [applyError, setApplyError] = useState<string | null>(null)
  const [applySuccess, setApplySuccess] = useState<string | null>(null)
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null)
  const [rollingBack, setRollingBack] = useState<string | null>(null)
  const [rollbackError, setRollbackError] = useState<string | null>(null)
  const confirm = useConfirm()
  const canWrite = useCanWrite('financial:write')

  const toast = useActionToast()
  useEffect(() => {
    if (previewError) toast.error(previewError)
  }, [previewError, toast])
  useEffect(() => {
    if (applyError) toast.error(applyError)
  }, [applyError, toast])
  useEffect(() => {
    if (applySuccess) toast.success(applySuccess)
  }, [applySuccess, toast])
  useEffect(() => {
    if (rollbackError) toast.error(rollbackError)
  }, [rollbackError, toast])

  // The history sits under the apply form: 10 runs a page with arrows.
  const PAGE_SIZE = 10
  const logSort = useListSort('log')
  const logList = usePagedList<InflationLog>({
    key: `logs|${logSort.sort ?? ''}|${logSort.dir}`,
    pageSize: PAGE_SIZE,
    fetchPage: async (p, signal) => {
      const sortQs = logSort.sort ? `&sort=${encodeURIComponent(logSort.sort)}&dir=${logSort.dir}` : ''
      const data = await fetchJson(`/api/admin/inflation/logs?limit=${PAGE_SIZE}&offset=${(p - 1) * PAGE_SIZE}${sortQs}`, signal)
      return { rows: data.logs || [], total: data.total ?? null }
    },
  })
  const logs = logList.rows
  const pagedLogs = logs
  const logsLoading = logList.loading

  async function loadProducts(category: Category, brandId?: string) {
    setProductListLoading(true)
    setProductList([])
    setSelectedProductIds(new Set())
    setPreview(null)
    try {
      const url = `/api/admin/inflation/products?category_id=${category.id}${brandId ? `&brand_id=${brandId}` : ''}`
      const res = await fetch(url)
      const data = await res.json()
      const list: { id: string; name: string; brand_id: string | null; brand_name: string | null }[] =
        data.products || []
      setProductList(list)
      setSelectedProductIds(new Set(list.map(p => p.id)))
    } catch {
    } finally {
      setProductListLoading(false)
    }
  }

  function toggleProduct(id: string) {
    setSelectedProductIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
    setPreview(null)
  }

  function toggleSelectAll() {
    const allFiltered = filteredProductList.map(p => p.id)
    const allSelected = allFiltered.every(id => selectedProductIds.has(id))
    setSelectedProductIds(prev => {
      const next = new Set(prev)
      if (allSelected) {
        allFiltered.forEach(id => next.delete(id))
      } else {
        allFiltered.forEach(id => next.add(id))
      }
      return next
    })
    setPreview(null)
  }

  async function handleRollback(log: InflationLog) {
    const ok = await confirm({
      title: t('inflation.rollbackTitle'),
      message: t('inflation.rollbackMessage'),
      confirmLabel: t('inflation.rollbackConfirm'),
      cancelLabel: tc('actions.cancel'),
      variant: 'danger',
    })
    if (!ok) return
    setRollingBack(log.id)
    setRollbackError(null)
    try {
      const res = await fetch('/api/admin/inflation/rollback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ log_id: log.id }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('inflation.rollbackFailed'))
      fetchLogs()
    } catch (e: any) {
      setRollbackError(e.message)
    } finally {
      setRollingBack(null)
    }
  }

  const topCategories = categories.filter(c => !c.parent_category_id)
  const subCategories = categories.filter(c => c.parent_category_id)

  const categoryOptions: SelectOption[] = topCategories.flatMap(parent => {
    const subs = subCategories.filter(s => s.parent_category_id === parent.id)
    return [
      { value: parent.id, label: parent.name, group: parent.name },
      ...subs.map(s => ({ value: s.id, label: s.name, group: parent.name, indent: true })),
    ]
  })

  // Brands that actually appear in the loaded product list
  const availableBrands = useMemo(() => {
    const seen = new Map<string, string>()
    productList.forEach(p => {
      if (p.brand_id && p.brand_name) seen.set(p.brand_id, p.brand_name)
    })
    return Array.from(seen.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [productList])

  const brandOptions: SelectOption[] = [
    { value: '', label: t('inflation.allBrands') },
    ...brands.map(b => ({ value: b.id, label: b.name })),
  ]

  const filteredProductList = useMemo(
    () => (selectedBrandId ? productList.filter(p => p.brand_id === selectedBrandId) : productList),
    [productList, selectedBrandId]
  )

  const fetchLogs = logList.reload

  async function handlePreview() {
    if (!selectedCategory || !percentage || selectedProductIds.size === 0) return
    setPreviewLoading(true)
    setPreviewError(null)
    setPreview(null)
    try {
      const params = new URLSearchParams({
        category_id: selectedCategory.id,
        percentage,
        product_ids: [...selectedProductIds].join(','),
      })
      const res = await fetch(`/api/admin/inflation?${params}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('inflation.previewFailed'))
      setPreview(data.preview)
    } catch (e: any) {
      setPreviewError(e.message)
    } finally {
      setPreviewLoading(false)
    }
  }

  async function handleApply() {
    if (!selectedCategory || !percentage || !preview || selectedProductIds.size === 0) return
    setApplying(true)
    setApplyError(null)
    setApplySuccess(null)
    try {
      const res = await fetch('/api/admin/inflation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category_id: selectedCategory.id,
          category_name: selectedCategory.name,
          percentage: parseFloat(percentage),
          product_ids: [...selectedProductIds],
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('inflation.applyFailed'))
      setApplySuccess(t('inflation.applied', { percentage, count: data.product_count, name: selectedCategory.name }))
      setPreview(null)
      setPercentage('')
      setSelectedCategory(null)
      setProductList([])
      setSelectedProductIds(new Set())
      fetchLogs()
    } catch (e: any) {
      setApplyError(e.message)
    } finally {
      setApplying(false)
    }
  }

  const pct = parseFloat(percentage)
  const canPreview = !!selectedCategory && !!percentage && pct > 0 && pct <= 100 && selectedProductIds.size > 0
  const canApply = canPreview && !!preview && preview.length > 0

  return (
    <TabActionsHost>
    <PageBody>
      <PageHeader
        title={t('inflation.title')}
        description={india ? t('inflation.description') : t('inflation.abroad.description')}
      />

      <TabLinks
        base="/admin/inflation"
        active={tab}
        tabs={[
          { id: 'overview', label: t('inflation.tabs.overview') },
          { id: 'list', label: t('inflation.tabs.history') },
        ]}
      />

      {tab === 'overview' ? (
        <InflationOverview />
      ) : (
        <>
          <div className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5 space-y-5 max-md:space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('inflation.applyTitle')}</h2>

            <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_200px] gap-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-xs text-foreground-muted">{t('inflation.categoryRequired')}</label>
                <AdminSelect
                  value={selectedCategory?.id || ''}
                  placeholder={t('inflation.selectCategory')}
                  options={categoryOptions}
                  onChange={val => {
                    const cat = categories.find(c => c.id === val) || null
                    setSelectedCategory(cat)
                    setPreview(null)
                    if (cat) loadProducts(cat, selectedBrandId || undefined)
                    else {
                      setProductList([])
                      setSelectedProductIds(new Set())
                    }
                  }}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-xs text-foreground-muted">{t('inflation.brand')}</label>
                <AdminSelect
                  value={selectedBrandId}
                  placeholder={t('inflation.allBrands')}
                  options={brandOptions}
                  onChange={val => {
                    setSelectedBrandId(val)
                    setPreview(null)
                    if (selectedCategory) loadProducts(selectedCategory, val || undefined)
                  }}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-xs text-foreground-muted">
                  {t('inflation.percentRequired')}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="100"
                  value={percentage}
                  onChange={e => {
                    setPercentage(e.target.value)
                    setPreview(null)
                  }}
                  placeholder={t('inflation.percentPlaceholder')}
                  className={fieldInputCls}
                />
              </div>
            </div>

            {(productListLoading || productList.length > 0) && (
              <div className="border border-border-default rounded-lg overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2.5 bg-surface border-b border-border-default gap-3 flex-wrap">
                  <p className="text-sm font-medium text-foreground">
                    {productListLoading
                      ? t('inflation.loadingProducts')
                      : t('inflation.selectedCount', { selected: selectedProductIds.size, count: productList.length })}
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    {!productListLoading && availableBrands.length > 1 && (
                      <div className="w-48">
                        <AdminSelect
                          value={selectedBrandId}
                          placeholder={t('inflation.allBrands')}
                          options={brandOptions}
                          onChange={val => {
                            setSelectedBrandId(val)
                            setPreview(null)
                          }}
                        />
                      </div>
                    )}
                    {!productListLoading && filteredProductList.length > 0 && (
                      <button
                        type="button"
                        onClick={toggleSelectAll}
                        className="text-xs font-medium text-accent-500 hover:text-accent-600 transition-colors whitespace-nowrap"
                      >
                        {filteredProductList.every(p => selectedProductIds.has(p.id)) ? t('inflation.deselectAll') : t('inflation.selectAll')}
                      </button>
                    )}
                  </div>
                </div>
                {productListLoading ? (
                  <div className="max-h-72 overflow-y-auto divide-y divide-border-default">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <div key={i} className="flex items-center gap-3 px-4 py-2.5">
                        <Sk className="w-4 h-4 rounded shrink-0" />
                        <Sk className="h-3.5 flex-1" />
                        <Sk className="h-3 w-16" />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="max-h-72 overflow-y-auto divide-y divide-border-default">
                    {filteredProductList.map(p => (
                      <label
                        key={p.id}
                        className="flex items-center gap-3 px-4 py-2.5 cursor-pointer hover:bg-surface transition-colors"
                      >
                        <input
                          type="checkbox"
                          checked={selectedProductIds.has(p.id)}
                          onChange={() => toggleProduct(p.id)}
                          className="w-4 h-4 accent-accent-500 rounded"
                        />
                        <span className="min-w-0 break-words text-sm text-foreground">{p.name}</span>
                        {p.brand_name && <span className="text-xs text-foreground-muted ms-auto">{p.brand_name}</span>}
                      </label>
                    ))}
                    {filteredProductList.length === 0 && (
                      <p className="px-4 py-3 text-sm text-foreground-muted">
                        {t('inflation.noBrandProducts')}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-3 items-center">
              <button
                type="button"
                onClick={handlePreview}
                disabled={!canPreview || previewLoading}
                className="control-md border border-border-default bg-surface-elevated text-foreground hover:bg-surface-secondary font-medium disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {previewLoading ? t('inflation.loading') : t('inflation.previewChanges')}
              </button>
              {preview && canWrite && (
                <button
                  type="button"
                  onClick={handleApply}
                  disabled={!canApply || applying}
                  className="control-md bg-accent-500 hover:bg-accent-600 text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {applying ? t('inflation.applying') : t('inflation.applyTo', { count: preview.length })}
                </button>
              )}
            </div>

          </div>

          {preview && preview.length > 0 && (
            <div className="bg-surface-elevated rounded-xl border border-border-default">
              <div className="px-4 sm:px-5 py-4 border-b border-border-default flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('inflation.previewHeading', { name: selectedCategory?.name ?? '' })}</h2>
                <span className="text-xs text-foreground-muted bg-surface px-2.5 py-1 rounded-full border border-border-default">
                  {india ? t('inflation.onMrp', { percentage }) : t('inflation.abroad.onList', { percentage })}
                </span>
              </div>
              <div className="md:overflow-x-auto">
                <table className="table-stack w-full text-sm">
                  <thead className="bg-surface-secondary/50 border-b border-border-default">
                    <tr>
                      <th className="text-start py-2.5 px-4 font-medium text-xs text-foreground-muted">{t('inflation.productVariant')}</th>
                      {PREVIEW_COLS.map(c => (
                        <th
                          key={c.key}
                          className="text-end py-2.5 px-3 font-medium text-xs text-foreground-muted whitespace-nowrap"
                        >
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-default">
                    {preview.map(p => (
                      <>
                        <tr key={p.id} className="bg-surface-elevated/50">
                          <td className="py-2.5 px-4 font-medium text-foreground">{p.name}</td>
                          {PREVIEW_COLS.map(c => (
                            <td key={c.key} data-label={c.label} className="py-2.5 px-3 text-end tabular-nums">
                              {p.has_variants && p.variants.length > 0 ? (
                                <span className="text-foreground-muted text-xs">{t('inflation.seeVariants')}</span>
                              ) : (
                                <>
                                  <span className="text-foreground-muted line-through me-1.5 text-xs">
                                    {fmt(p.current[c.key])}
                                  </span>
                                  <span className="text-green-600 dark:text-green-400 font-medium">
                                    {fmt(p.projected[c.key])}
                                  </span>
                                </>
                              )}
                            </td>
                          ))}
                        </tr>
                        {p.has_variants &&
                          p.variants.map(v => (
                            <tr key={v.id} className="bg-surface">
                              <td className="py-2 px-4 ps-8 text-foreground-secondary text-xs">{v.variant_name}</td>
                              {PREVIEW_COLS.map(c => (
                                <td key={c.key} data-label={c.label} className="py-2 px-3 text-end text-xs tabular-nums">
                                  <span className="text-foreground-muted line-through me-1.5">
                                    {fmt(v.current[c.key])}
                                  </span>
                                  <span className="text-green-600 dark:text-green-400 font-medium">
                                    {fmt(v.projected[c.key])}
                                  </span>
                                </td>
                              ))}
                            </tr>
                          ))}
                      </>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {preview && preview.length === 0 && (
            <EmptyState title={t('inflation.noActiveProducts')} />
          )}

          <div data-card="" className="bg-surface-elevated rounded-xl border border-border-default overflow-hidden">
            <div className="px-4 sm:px-5 py-4 border-b border-border-default flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('inflation.history')}</h2>
              <ExportButton exportKey="inflation.history" />
            </div>
            {logsLoading ? (
              <LoadingTable columns={[...LOG_COLS.map(c => c.label), '']} numeric={LOG_COLS.filter(c => c.type === 'number').map(c => c.label)} rows={4} bare />
            ) : logs.length === 0 && logList.error ? (
              <ErrorState
                bare
                body={logList.error}
                actionNode={
                  <button type="button" onClick={logList.reload} className="control-sm border border-border-default text-foreground hover:bg-surface-secondary">
                    {t('inflation.retry')}
                  </button>
                }
              />
            ) : logs.length === 0 ? (
              <EmptyState bare title={t('inflation.empty')} />
            ) : (
              <div>
                <div className="md:hidden p-4 pt-3 space-y-3">
                  <MobileSort cols={LOG_COLS} ns="log" />
                  <InflationHistoryMobileList
                    logs={pagedLogs}
                    canWrite={canWrite}
                    rollingBack={rollingBack}
                    onRollback={handleRollback}
                  />
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-surface-secondary/50 border-b border-border-default">
                      <tr>
                        <SortTh ns="log" col={LOG_COLS[0]} className="py-2.5 px-4 font-medium text-xs text-foreground-muted" />
                        <SortTh ns="log" col={LOG_COLS[1]} align="right" className="py-2.5 px-3 font-medium text-xs text-foreground-muted" />
                        <SortTh ns="log" col={LOG_COLS[2]} align="right" className="py-2.5 px-3 font-medium text-xs text-foreground-muted" />
                        <SortTh ns="log" col={LOG_COLS[3]} className="py-2.5 px-3 font-medium text-xs text-foreground-muted" />
                        <SortTh ns="log" col={LOG_COLS[4]} className="py-2.5 px-3 font-medium text-xs text-foreground-muted" />
                        <th className="py-2.5 px-3"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-default">
                      {pagedLogs.map(log => (
                        <Fragment key={log.id}>
                          <tr
                            onClick={() => setExpandedLogId(expandedLogId === log.id ? null : log.id)}
                            className={`transition-colors cursor-pointer ${log.snapshot ? 'hover:bg-surface' : ''} ${expandedLogId === log.id ? 'bg-surface' : ''} ${log.rolled_back_at ? 'opacity-60' : ''}`}
                          >
                            <td className="py-2.5 px-4 font-medium text-foreground">
                              <span className="flex items-center gap-1.5">
                                {log.snapshot && (
                                  <svg
                                    className={`w-3.5 h-3.5 text-foreground-muted shrink-0 transition-transform rtl:-scale-x-100 ${expandedLogId === log.id ? 'rotate-90 rtl:-rotate-90' : ''}`}
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    stroke="currentColor"
                                    strokeWidth={2}
                                  >
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                                  </svg>
                                )}
                                {log.category_name}
                                {log.is_rollback && (
                                  <span className={`${badgeCls('amber')} ms-1`}>
                                    {t('inflation.rollback')}
                                  </span>
                                )}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-end tabular-nums font-semibold">
                              <span
                                className={
                                  log.is_rollback
                                    ? 'text-orange-600 dark:text-orange-400'
                                    : 'text-accent-500'
                                }
                              >
                                {log.is_rollback ? '−' : '+'}
                                {log.percentage}%
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-end tabular-nums text-foreground">{log.product_count}</td>
                            <td className="py-2.5 px-3 text-foreground-secondary">{log.applied_by}</td>
                            <td className="py-2.5 px-3 text-foreground-muted text-xs whitespace-nowrap">
                              {dateOnly(log.applied_at)}{' '}
                              {formatters.date(log.applied_at, { hour: '2-digit', minute: '2-digit' })}
                              {log.rolled_back_at && (
                                <span className="block text-orange-500 dark:text-orange-400">
                                  {t('inflation.rolledBackOn', { date: dateOnly(log.rolled_back_at) })}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-end" onClick={e => e.stopPropagation()}>
                              {canWrite && !log.is_rollback && !log.rolled_back_at && log.snapshot && (
                                <IconButton size="sm" icon={Undo2} variant="danger" label={t('inflation.rollback')} busy={rollingBack === log.id} onClick={() => handleRollback(log)} />
                              )}
                            </td>
                          </tr>
                          {expandedLogId === log.id && log.snapshot && (
                            <tr key={`${log.id}-detail`}>
                              <td colSpan={6} className="p-0 bg-surface border-b border-border-default">
                                <div className="overflow-x-auto">
                                  <table className="w-full text-xs">
                                    <thead className="bg-surface-secondary border-b border-border-default">
                                      <tr>
                                        <th className="text-start py-2 px-6 font-medium text-xs text-foreground-muted">
                                          {t('inflation.productVariant')}
                                        </th>
                                        {PREVIEW_COLS.map(c => (
                                          <th
                                            key={c.key}
                                            className="text-end py-2 px-3 font-medium text-foreground-muted whitespace-nowrap"
                                          >
                                            {c.label}
                                          </th>
                                        ))}
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border-default">
                                      {log.snapshot.map(p => (
                                        <>
                                          <tr key={p.id} className="bg-surface">
                                            <td className="py-2 px-6 font-medium text-foreground">{p.name}</td>
                                            {PREVIEW_COLS.map(c => (
                                              <td key={c.key} className="py-2 px-3 text-end tabular-nums">
                                                {p.has_variants && p.variants.length > 0 ? (
                                                  <span className="text-foreground-muted">{t('inflation.seeVariants')}</span>
                                                ) : (
                                                  <>
                                                    <span className="text-foreground-muted line-through me-1.5">
                                                      {fmt(p.before[c.key])}
                                                    </span>
                                                    <span className="text-green-600 dark:text-green-400 font-medium">
                                                      {fmt(p.after[c.key])}
                                                    </span>
                                                  </>
                                                )}
                                              </td>
                                            ))}
                                          </tr>
                                          {p.has_variants &&
                                            p.variants.map(v => (
                                              <tr key={v.id} className="bg-surface-secondary/50">
                                                <td className="py-1.5 px-6 ps-10 text-foreground-secondary">
                                                  {v.variant_name}
                                                </td>
                                                {PREVIEW_COLS.map(c => (
                                                  <td key={c.key} className="py-1.5 px-3 text-end tabular-nums">
                                                    <span className="text-foreground-muted line-through me-1.5">
                                                      {fmt(v.before[c.key])}
                                                    </span>
                                                    <span className="text-green-600 dark:text-green-400 font-medium">
                                                      {fmt(v.after[c.key])}
                                                    </span>
                                                  </td>
                                                ))}
                                              </tr>
                                            ))}
                                        </>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pager control={logList.pager} noun={t('inflation.runsNoun')} className="px-4 pb-3" />
              </div>
            )}
          </div>
        </>
      )}
    </PageBody>
    </TabActionsHost>
  )
}
