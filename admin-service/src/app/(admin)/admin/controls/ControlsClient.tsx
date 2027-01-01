'use client'

import { useState, useMemo, useCallback, useEffect } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ChevronLeft } from 'lucide-react'
import { DEFAULT_CURRENCY, currencySymbol } from '@jeffi/i18n'
import AdminSelect, { SelectOption } from '@/components/admin/AdminSelect'
import GalleryPicker from '@/components/admin/GalleryPicker'
import DatePicker from '@/components/ui/DatePicker'
import AiMediaButton from '@/components/admin/ai/AiMediaButton'
import { AI_SIZE_PRESETS } from '@/lib/ai/media-features'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import {
  ALL_DIMENSIONS,
  UNITS,
  type Dimension,
  computeAreaFactor,
  computeVolumeFactor,
} from '@/lib/catalog/units'
import ProductsAdvancedFilters from '../products/_components/ProductsAdvancedFilters'
import { EmptyState, PageBody, PageHeader, SegmentedControl, Sk, fieldInputCls, useActionToast } from '@/components/admin/kit'
import { ProductRowsSkeleton } from './_components/ControlsLoadingParts'
import BulkOpFields, { PANEL_OPS, bulkReady, bulkValue, type BulkFields } from './_components/BulkOpFields'
import { OPERATIONS, operationsFor, type OpDef, type OpKey } from './_components/operations'
import ControlsHistory from './_components/ControlsHistory'
import TaxonomyControls from './_components/TaxonomyControls'
import { ADMIN_PRODUCT_FILTER_FIELDS, type AdvancedFilterField } from '@/lib/catalog/product-attribute-filters-shared'
import { ALLOWED_GST_RATES } from '@/lib/catalog/product-validation'
import { priceUnits } from '@/lib/filters/region'

type Target = 'products' | 'categories' | 'brands'

interface Category {
  id: string
  name: string
  parent_category_id: string | null
}
interface Brand {
  id: string
  name: string
}

interface Product {
  id: string
  name: string
  sku: string
  has_variants: boolean
  mrp_ex_gst: string | null
  mrp: string | null
  price_ex_gst: string | null
  base_price: string | null
  discount_pct: string
  gst_percentage: string
  grade: string | null
  condition: string
  target_gender: string | null
  shipping_class: string
  tax_class: string
  hsn_code: string | null
  handling_days: number
  warranty_months: number | null
  is_featured: boolean
  is_searchable: boolean
  is_active: boolean
  brand_name: string | null
  category_name: string | null
  variant_mrp_min: string | null
  variant_mrp_max: string | null
}

function fmt(v: string | null, money: (n: number) => string) {
  if (!v) return '—'
  const n = parseFloat(v)
  return isNaN(n) ? '—' : money(n)
}

const inputCls = fieldInputCls

export default function ControlsClient({
  categories,
  brands,
  specFields,
}: {
  categories: Category[]
  brands: Brand[]
  specFields: AdvancedFilterField[]
}) {
  const confirm = useConfirm()
  const canWrite = useCanWrite('controls:write')
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const india = useStoreIsIndia()
  const formatters = useStoreFormatters()
  const sign = currencySymbol(useStoreConfig().region?.currency || DEFAULT_CURRENCY)
  // India keeps its sign and two decimals without grouping; elsewhere the store's own money format.
  const price = (v: string | null) => fmt(v, n => (india ? `${sign}${n.toFixed(2)}` : formatters.money(n)))
  // Products, categories or brands; one job at a time runs for all of them (History shows it).
  const [target, setTarget] = useState<Target>('products')
  const [busy, setBusy] = useState(false)
  const [historyKey, setHistoryKey] = useState(0)
  const [dataKey, setDataKey] = useState(0)
  const started = useCallback(() => setHistoryKey(k => k + 1), [])

  // ── filters ───────────────────────────────────────────────────────────────
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const activeFilters = useMemo(() => {
    const out: Record<string, string> = {}
    searchParams.forEach((v, k) => {
      if (v && k !== 'page' && k !== '_adv') out[k] = v
    })
    return out
  }, [searchParams])

  // ── product list ──────────────────────────────────────────────────────────
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  // ── operation ─────────────────────────────────────────────────────────────
  const [opKey, setOpKey] = useState<OpKey | ''>('')
  const [opValue, setOpValue] = useState('')
  const [opFields, setOpFields] = useState<BulkFields>({})
  const [inheritToVariants, setInheritToVariants] = useState(true)
  // set_images: one image replaces a chosen slot (1-based) on each product.
  // Source is either a fresh upload or an existing gallery image.
  const [imageSource, setImageSource] = useState<'upload' | 'gallery'>('upload')
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [imagePreview, setImagePreview] = useState<string | null>(null)
  const [imageSlot, setImageSlot] = useState('1')
  const [imageAlt, setImageAlt] = useState('')
  const [imageError, setImageError] = useState<string | null>(null)
  // Gallery picker (shared component)
  const [galleryOpen, setGalleryOpen] = useState(false)
  const [selectedGallery, setSelectedGallery] = useState<{
    id: string
    thumbnail_url: string | null
    image_url: string
    file_name: string
  } | null>(null)
  // The picked file's preview address: made once, given back when another file takes its place.
  useEffect(() => {
    if (!imageFile) return setImagePreview(null)
    const url = URL.createObjectURL(imageFile)
    setImagePreview(url)
    return () => URL.revokeObjectURL(url)
  }, [imageFile])
  const picked =
    imageSource === 'upload'
      ? imageFile && { name: imageFile.name, url: imagePreview }
      : selectedGallery && { name: selectedGallery.file_name, url: selectedGallery.thumbnail_url || selectedGallery.image_url }
  const [applying, setApplying] = useState(false)
  const [applyError, setApplyError] = useState<string | null>(null)
  const [applySuccess, setApplySuccess] = useState<string | null>(null)

  const toast = useActionToast()
  useEffect(() => {
    if (applyError) toast.error(applyError)
  }, [applyError, toast])
  useEffect(() => {
    if (applySuccess) toast.success(applySuccess)
  }, [applySuccess, toast])

  // ── selling unit sub-fields ───────────────────────────────────────────────
  const [suDimension, setSuDimension] = useState<Dimension>('count')
  const [suUnit, setSuUnit] = useState('pc')
  const [suIsCustom, setSuIsCustom] = useState(false)
  const [suFactor, setSuFactor] = useState('1')
  const [suLabel, setSuLabel] = useState('')
  const [suMinQty, setSuMinQty] = useState('1')
  const [suMaxQty, setSuMaxQty] = useState('')
  const [suQtyStep, setSuQtyStep] = useState('1')
  // custom measurement fields (for non-count custom units)
  const [suCustomDimUnit, setSuCustomDimUnit] = useState('m')
  const [suCustomLength, setSuCustomLength] = useState('')
  const [suCustomWidth, setSuCustomWidth] = useState('')
  const [suCustomHeight, setSuCustomHeight] = useState('')

  function defaultDimUnit(dim: Dimension): string {
    if (dim === 'length' || dim === 'area' || dim === 'volume') return 'm'
    if (dim === 'weight') return 'kg'
    return 'm'
  }

  function handleSuDimensionChange(dim: Dimension) {
    setSuDimension(dim)
    setSuUnit('')
    setSuIsCustom(false)
    setSuFactor('')
    setSuCustomDimUnit(defaultDimUnit(dim))
    setSuCustomLength('')
    setSuCustomWidth('')
    setSuCustomHeight('')
  }

  function handleSuUnitChange(v: string) {
    if (v === '__custom') {
      setSuIsCustom(true)
      setSuUnit('')
      setSuFactor('')
      return
    }
    setSuIsCustom(false)
    setSuUnit(v)
    if (suDimension === 'count') {
      const def = UNITS.count.find(u => u.key === v)
      setSuFactor(def?.multiplier != null ? String(def.multiplier) : '1')
    } else {
      const def = (UNITS[suDimension] || []).find(u => u.key === v)
      setSuFactor(def?.toSi != null ? String(def.toSi) : '')
    }
  }

  // derived flags matching BaseUnitForm logic
  const suDimUnits = UNITS[suDimension] || []
  const suSelectedDef = suDimUnits.find(u => u.key === suUnit)
  const suIsPredefined = suDimension === 'count' ? suSelectedDef?.multiplier != null : suSelectedDef?.toSi != null
  const suShowFactor = suDimension === 'count' && !suIsCustom

  // custom measurement preview
  const suCustomMeasureUnits = suDimension === 'weight' ? UNITS.weight : UNITS.length

  function computeSuCustomFactor(): { factor: number; label: string } | null {
    const len = parseFloat(suCustomLength)
    if (!len || len <= 0) return null
    try {
      if (suDimension === 'area') {
        const w = parseFloat(suCustomWidth)
        if (!w || w <= 0) return null
        const factor = computeAreaFactor({ length: len, width: w, dim_unit: suCustomDimUnit }, 'm2')
        return { factor, label: 'm²' }
      }
      if (suDimension === 'volume') {
        const w = parseFloat(suCustomWidth)
        const h = parseFloat(suCustomHeight)
        if (!w || w <= 0 || !h || h <= 0) return null
        const factor = computeVolumeFactor({ length: len, width: w, height: h, dim_unit: suCustomDimUnit }, 'L')
        return { factor, label: 'L' }
      }
      if (suDimension === 'length') {
        const def = UNITS.length.find(u => u.key === suCustomDimUnit)
        if (!def?.toSi) return null
        return { factor: len * def.toSi, label: 'm' }
      }
      if (suDimension === 'weight') {
        const def = UNITS.weight.find(u => u.key === suCustomDimUnit)
        if (!def?.toSi) return null
        return { factor: len * def.toSi, label: 'kg' }
      }
    } catch {
      return null
    }
    return null
  }

  const suCustomPreview = suIsCustom && suDimension !== 'count' ? computeSuCustomFactor() : null

  const opDef = OPERATIONS.find(o => o.key === opKey) ?? null
  // i18n-keys: admin.core.controls.opUnits.*
  const opUnit =
    opDef?.unit === 'days' || opDef?.unit === 'months'
      ? t(`controls.opUnits.${opDef.unit}`)
      : opDef?.unit === 'currency'
        ? sign
        : opDef?.unit

  // ── category / brand select options ──────────────────────────────────────
  const topCats = categories.filter(c => !c.parent_category_id)
  const subCats = categories.filter(c => c.parent_category_id)
  const categoryOptions: SelectOption[] = topCats.flatMap(p => {
    const subs = subCats.filter(s => s.parent_category_id === p.id)
    return [
      { value: p.id, label: p.name, group: p.name },
      ...subs.map(s => ({ value: s.id, label: s.name, group: p.name, indent: true })),
    ]
  })
  const brandOptions: SelectOption[] = brands.map(b => ({ value: b.id, label: b.name }))
  const inline = !!opDef && !['custom', 'images', 'panel'].includes(opDef.inputType)
  // Clearable inputs clear on a blank value; clearable selects on their "none" choice.
  const typed = !!opDef && ['number', 'text', 'date'].includes(opDef.inputType)
  const clearing = !!opDef?.clearable && (typed ? !opValue : opValue === 'none')
  const selectOptions = (def: OpDef): SelectOption[] => {
    if (def.inputType === 'category') return categoryOptions
    if (def.inputType === 'brand') return [{ value: 'none', label: t('controls.options.set_brand.none') }, ...brandOptions]
    if (def.inputType === 'gst') return ALLOWED_GST_RATES.map(r => ({ value: String(r), label: `${r}%` }))
    // i18n-keys: admin.core.controls.options.*
    return (def.options ?? []).map(o => ({ value: o, label: t(`controls.options.${def.key}.${o}`) }))
  }

  // ── load products ─────────────────────────────────────────────────────────
  // Quiet: no skeleton, the selection stays (on rows still listed), an error keeps the rows shown.
  const loadProducts = useCallback(async (filters: Record<string, string>, keepSuccess = false, quiet = false) => {
    if (Object.keys(filters).length === 0) {
      setProducts([])
      setSelectedIds(new Set())
      return
    }
    if (!quiet) {
      setLoading(true)
      setLoadError(null)
    }
    if (!keepSuccess) setApplySuccess(null)
    try {
      const params = new URLSearchParams(filters)
      const res = await fetch(`/api/admin/controls?${params}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('controls.errors.load'))
      const list: Product[] = data.products || []
      setProducts(list)
      if (quiet) setSelectedIds(prev => new Set(list.filter(p => prev.has(p.id)).map(p => p.id)))
      else setSelectedIds(new Set(list.map(p => p.id)))
    } catch (e: any) {
      if (quiet) return
      setLoadError(e.message)
      setProducts([])
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [t])

  useEffect(() => {
    loadProducts(activeFilters)
  }, [activeFilters, loadProducts])
  useLiveRefresh(() => void loadProducts(activeFilters, true, true))

  function toggleProduct(id: string) {
    setSelectedIds(prev => {
      const n = new Set(prev)
      n.has(id) ? n.delete(id) : n.add(id)
      return n
    })
    setApplySuccess(null)
  }

  function toggleAll() {
    const allIds = products.map(p => p.id)
    const allSelected = allIds.every(id => selectedIds.has(id))
    setSelectedIds(allSelected ? new Set() : new Set(allIds))
  }

  // ── apply operation ───────────────────────────────────────────────────────
  async function handleApply() {
    if (!canApply) return

    // i18n-keys: admin.core.controls.ops.*
    const label = t(`controls.ops.${opDef.key}`)
    const ok = await confirm({
      title: t('controls.confirm.applyTitle', { label }),
      message:
        opKey === 'set_images'
          ? t('controls.confirm.imageMessage', { slot: imageSlot })
          : clearing
            ? t('controls.confirm.clearMessage', { count: selectedIds.size })
            : t('controls.confirm.updateMessage', { count: selectedIds.size }),
      confirmLabel: t('controls.confirm.yesApply'),
      cancelLabel: tc('actions.cancel'),
      variant: opDef.danger ? 'danger' : 'default',
    })
    if (!ok) return

    setApplying(true)
    setApplyError(null)
    setApplySuccess(null)
    try {
      let res: Response
      if (opKey === 'set_images') {
        // Multipart: replace image slot N on every selected product, from an
        // uploaded file OR a chosen gallery image.
        const fd = new FormData()
        fd.append('operation', 'set_images')
        fd.append('product_ids', JSON.stringify([...selectedIds]))
        fd.append('slot', String(parseInt(imageSlot, 10) || 1))
        if (imageSource === 'gallery' && selectedGallery) {
          fd.append('gallery_image_id', selectedGallery.id)
        } else if (imageFile) {
          fd.append('image_count', '1')
          fd.append('image_0', imageFile)
        }
        if (imageAlt.trim()) fd.append('alt_text', imageAlt.trim())
        // No Content-Type header — the browser sets the multipart boundary.
        res = await fetch('/api/admin/controls', { method: 'POST', body: fd })
      } else {
        const value =
          opKey === 'set_selling_unit'
            ? {
                unit: suUnitKey,
                factor: parseFloat(suEffectiveFactor),
                dimension: suDimension,
                display_label: suLabel || null,
                min_qty: parseFloat(suMinQty) || 1,
                max_qty: suMaxQty.trim() ? parseFloat(suMaxQty) : null,
                qty_step: parseFloat(suQtyStep) || 1,
              }
            : PANEL_OPS.includes(opKey)
              ? bulkValue(opKey, opFields)
              : clearing
                ? ''
                : opValue
        res = await fetch('/api/admin/controls', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            operation: opKey,
            value,
            product_ids: [...selectedIds],
            inherit_to_variants: inheritToVariants,
          }),
        })
      }
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || tc('status.failed'))
      // A job now: History shows it with its progress, and rolls it back once it ends.
      setApplySuccess(data.skipped ? t('controls.jobs.startedSkipped', { label, skipped: data.skipped }) : t('controls.jobs.started', { label }))
      setOpValue('')
      setOpFields({})
      if (opKey === 'set_images') {
        setImageFile(null)
        setSelectedGallery(null)
        setImageAlt('')
        setImageError(null)
      }
      started()
    } catch (e: any) {
      setApplyError(e.message)
    } finally {
      setApplying(false)
    }
  }

  const suUnitKey = suIsCustom ? suUnit.trim() : suUnit

  function handleReset() {
    router.push(pathname)
    setProducts([])
    setSelectedIds(new Set())
    setOpKey('')
    setOpValue('')
    setOpFields({})
    setApplyError(null)
    setApplySuccess(null)
    setSuDimension('count')
    setSuUnit('pc')
    setSuIsCustom(false)
    setSuFactor('1')
    setSuLabel('')
    setSuMinQty('1')
    setSuMaxQty('')
    setSuQtyStep('1')
  }
  const suEffectiveFactor =
    suIsCustom && suDimension !== 'count' && suCustomPreview ? String(suCustomPreview.factor) : suFactor
  const canApply =
    !!opDef &&
    selectedIds.size > 0 &&
    !applying &&
    !busy &&
    (opKey === 'set_selling_unit'
      ? !!suUnitKey && parseFloat(suEffectiveFactor) > 0
      : opKey === 'set_images'
        ? (imageSource === 'upload' ? !!imageFile : !!selectedGallery) && parseInt(imageSlot, 10) >= 1
        : PANEL_OPS.includes(opKey)
          ? bulkReady(opKey, opFields)
          : !!opValue || clearing)

  // Validate + accept ONE picked image file (≤5MB, jpeg/png/webp — matches src/lib/s3.ts).
  const MAX_IMG = 5 * 1024 * 1024
  const IMG_TYPES = ['image/jpeg', 'image/png', 'image/webp']
  function pickImageFile(list: FileList | null) {
    if (!list || list.length === 0) return
    const f = list[0]
    setImageError(null)
    if (!IMG_TYPES.includes(f.type)) {
      setImageError(t('controls.images.badType', { name: f.name }))
      return
    }
    if (f.size > MAX_IMG) {
      setImageError(t('controls.images.tooBig', { name: f.name }))
      return
    }
    setImageFile(f)
  }

  // ── operation groups ──────────────────────────────────────────────────────
  const opGroups = useMemo(() => {
    const g: Record<string, OpDef[]> = {}
    for (const op of operationsFor(india)) {
      g[op.group] = g[op.group] || []
      g[op.group].push(op)
    }
    return g
  }, [india])

  // i18n-keys: admin.core.controls.groups.*
  const opOptions: SelectOption[] = Object.entries(opGroups).flatMap(([group, ops]) =>
    ops.map(op => ({ value: op.key, label: t(`controls.ops.${op.key}`), group: t(`controls.groups.${group}`) }))
  )

  return (
    <PageBody>
      <PageHeader
        title={t('controls.title')}
        description={target !== 'products' ? t('controls.taxonomy.description') : india ? t('controls.description') : t('controls.abroad.description')}
        choice={
          <SegmentedControl<Target>
            ariaLabel={t('controls.taxonomy.targetLabel')}
            value={target}
            onChange={setTarget}
            options={[
              { value: 'products', label: t('controls.taxonomy.targets.products') },
              { value: 'categories', label: t('controls.taxonomy.targets.categories') },
              { value: 'brands', label: t('controls.taxonomy.targets.brands') },
            ]}
          />
        }
      />

      {target !== 'products' ? (
        <TaxonomyControls key={target} target={target} busy={busy} refreshKey={dataKey} onStarted={started} />
      ) : (
        <>
          {/* ── Step 1 · Filter ──────────────────────────────────────────── */}
          <section data-tour="controls.filter" className="bg-surface-elevated rounded-xl border border-border-default overflow-hidden">
            <div className="flex items-center gap-3 px-4 py-3 border-b border-border-default bg-surface-secondary/50">
              <span className="flex items-center justify-center w-6 h-6 rounded-full bg-accent-500 text-white text-xs font-bold shrink-0">
                1
              </span>
              <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground flex-1">{t('controls.filter.title')}</h2>
              {Object.keys(activeFilters).length > 0 && (
                <button
                  type="button"
                  onClick={() => router.push(pathname)}
                  className="text-xs text-foreground-muted hover:text-red-500 transition-colors max-md:relative max-md:hit-44"
                >
                  {t('controls.filter.clearAll')}
                </button>
              )}
            </div>
            <div className="p-4 space-y-3">
              <ProductsAdvancedFilters
                fields={[...priceUnits(ADMIN_PRODUCT_FILTER_FIELDS), ...specFields]}
                valuesEndpoint="/api/admin/controls/attribute-values"
                toolbar={{
                  search: { placeholder: t('controls.filter.search'), param: 'search' },
                  filters: [
                    { name: 'category_id', label: t('controls.filter.category'), options: categoryOptions, multi: true },
                    { name: 'brand_id', label: t('controls.filter.brand'), options: brandOptions, multi: true },
                    {
                      name: 'is_active',
                      label: t('controls.filter.status'),
                      allLabel: tc('status.active'),
                      options: [
                        { value: 'false', label: tc('status.inactive') },
                        { value: 'any', label: t('controls.filter.activeAndInactive') },
                      ],
                    },
                    {
                      name: 'stock',
                      label: t('controls.filter.stock'),
                      multi: true,
                      options: [
                        { value: 'low', label: t('controls.filter.lowStock') },
                        { value: 'out', label: t('controls.filter.outOfStock') },
                      ],
                    },
                  ],
                }}
              />

              {loadError && <p className="[overflow-wrap:anywhere] text-xs text-red-600 dark:text-red-400">{loadError}</p>}
            </div>
          </section>

          {/* ── Step 2 · Select ──────────────────────────────────────────── */}
          {(loading || products.length > 0) && (
            <section data-tour="controls.select" className="bg-surface-elevated rounded-xl border border-border-default overflow-hidden">
              <div className="flex items-center gap-3 px-4 py-3 border-b border-border-default bg-surface-secondary/50 flex-wrap">
                <span className="flex items-center justify-center w-6 h-6 rounded-full bg-accent-500 text-white text-xs font-bold shrink-0">
                  2
                </span>
                <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground flex-1">
                  {t('controls.select.title')}
                  {!loading && (
                    <span className="ms-2 font-normal text-foreground-muted">
                      {t('controls.select.selected', { selected: selectedIds.size, total: products.length })}
                    </span>
                  )}
                </h2>
                {loading ? (
                  <Sk className="h-3.5 w-20" />
                ) : (
                  products.length > 0 && (
                    <button
                      type="button"
                      onClick={toggleAll}
                      className="text-xs font-medium text-accent-500 hover:text-accent-600 transition-colors max-md:relative max-md:hit-44"
                    >
                      {products.every(p => selectedIds.has(p.id)) ? t('controls.select.deselectAll') : t('controls.select.selectAll')}
                    </button>
                  )
                )}
              </div>

              {loading ? (
                <ProductRowsSkeleton />
              ) : (
                <div className="max-h-[28rem] overflow-y-auto grid grid-cols-1 lg:grid-cols-2 gap-x-4 [&>label]:border-b [&>label]:border-border-default">
                  {products.map(p => (
                    <label
                      key={p.id}
                      className="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 py-2.5 cursor-pointer hover:bg-surface transition-colors"
                    >
                      <input
                        type="checkbox"
                        checked={selectedIds.has(p.id)}
                        onChange={() => toggleProduct(p.id)}
                        className="mt-0.5 w-4 h-4 accent-accent-500 rounded shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <span className="text-sm text-foreground [overflow-wrap:anywhere]">{p.name}</span>
                        {p.grade && <span className="ms-2 text-xs text-foreground-muted">{t('controls.select.grade', { grade: p.grade })}</span>}
                      </div>
                      <div className="w-full sm:w-auto sm:max-w-[45%] text-end shrink-0 space-y-0.5 [overflow-wrap:anywhere]">
                        <p className="text-xs text-foreground-muted">
                          {p.category_name ?? '—'} {p.brand_name ? `· ${p.brand_name}` : ''}
                        </p>
                        <p className="text-xs text-foreground">
                          {p.mrp_ex_gst
                            ? india
                              ? t('controls.select.priceOff', { price: price(p.mrp_ex_gst), discount: p.discount_pct })
                              : t('controls.abroad.priceOff', { price: price(p.mrp_ex_gst), discount: p.discount_pct })
                            : p.variant_mrp_min
                              ? p.variant_mrp_min === p.variant_mrp_max
                                ? india
                                  ? t('controls.select.priceVariant', { price: price(p.variant_mrp_min) })
                                  : t('controls.abroad.priceVariant', { price: price(p.variant_mrp_min) })
                                : india
                                  ? t('controls.select.priceVariants', { min: price(p.variant_mrp_min), max: price(p.variant_mrp_max) })
                                  : t('controls.abroad.priceVariants', { min: price(p.variant_mrp_min), max: price(p.variant_mrp_max) })
                              : '—'}
                        </p>
                      </div>
                    </label>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* ── Step 3 · Operation ─────────────────────────────────────────── */}
          {products.length > 0 && (
            <section
              data-tour="controls.operation"
              className={`bg-surface-elevated rounded-xl border border-border-default overflow-hidden transition-opacity ${selectedIds.size === 0 ? 'opacity-60' : ''}`}
            >
              <div className="flex items-center gap-3 px-4 py-3 border-b border-border-default bg-surface-secondary/50">
                <span className="flex items-center justify-center w-6 h-6 rounded-full bg-accent-500 text-white text-xs font-bold shrink-0">
                  3
                </span>
                <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground flex-1">{t('controls.operation.title')}</h2>
                {selectedIds.size === 0 && <span className="text-xs text-foreground-muted">{t('controls.operation.selectFirst')}</span>}
              </div>
              <div className="p-4 space-y-4">
                <div
                  className={`grid grid-cols-1 gap-3 items-end ${
                    inline
                      ? 'sm:grid-cols-[1fr_1fr_auto]' // Operation · Value · Apply
                      : 'sm:grid-cols-2' // Operation · Apply (equal halves)
                  }`}
                >
                  <div>
                    <label className="block text-xs font-medium text-foreground-secondary mb-1.5">{t('controls.operation.label')}</label>
                    <AdminSelect
                      value={opKey}
                      placeholder={t('controls.operation.choose')}
                      options={opOptions}
                      onChange={v => {
                        setOpKey(v as OpKey)
                        setOpValue('')
                        setOpFields({})
                        setApplyError(null)
                        setApplySuccess(null)
                      }}
                    />
                  </div>

                  {opDef && inline && (
                    <div>
                      <label className="block text-xs font-medium text-foreground-secondary mb-1.5">
                        {t('controls.operation.value')} {opUnit ? <span className="text-foreground-muted">({opUnit})</span> : null}
                      </label>
                      {opDef.inputType === 'date' ? (
                        <DatePicker value={opValue} onChange={setOpValue} clearable className="w-full" aria-label={t('controls.operation.value')} />
                      ) : typed ? (
                        <input
                          type={opDef.inputType}
                          value={opValue}
                          onChange={e => setOpValue(e.target.value)}
                          aria-label={t('controls.operation.value')}
                          placeholder={opDef.example ? t('controls.eg', { value: opDef.example }) : opDef.placeholder}
                          className={inputCls}
                        />
                      ) : (
                        <AdminSelect
                          ariaLabel={t('controls.operation.value')}
                          value={opValue}
                          placeholder={t('controls.operation.select')}
                          options={selectOptions(opDef)}
                          onChange={setOpValue}
                        />
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleApply}
                    disabled={!canApply}
                    data-tour="controls.apply"
                    className={`control-md w-full font-semibold whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed ${
                      opDef?.danger
                        ? 'bg-red-600 hover:bg-red-700 text-white'
                        : 'bg-accent-500 hover:bg-accent-600 text-white'
                    } ${!canWrite ? 'hidden' : ''}`}
                  >
                    {applying ? t('controls.operation.applying') : t('controls.operation.applyTo', { count: selectedIds.size })}
                  </button>

                </div>

                {opKey === 'set_selling_unit' &&
                  (() => {
                    const lockedCls =
                      'flex h-control items-center px-3 border border-border-secondary rounded-lg bg-surface-secondary text-sm'
                    return (
                      <div className="bg-surface border border-border-default rounded-lg p-3 space-y-3">
                        {/* Row 1: Dimension / Unit / Factor / Label */}
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                          <div>
                            <label className="block text-[10px] text-foreground-muted mb-0.5">{t('controls.unit.dimension')}</label>
                            <AdminSelect
                              value={suDimension}
                              // i18n-keys: admin.core.controls.dimensions.*
                              options={ALL_DIMENSIONS.map(d => ({ value: d, label: t(`controls.dimensions.${d}`) }))}
                              onChange={v => handleSuDimensionChange(v as Dimension)}
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] text-foreground-muted mb-0.5">{t('controls.unit.name')}</label>
                            {suIsCustom ? (
                              <div className="flex gap-1">
                                <input
                                  autoFocus
                                  value={suUnit}
                                  onChange={e => setSuUnit(e.target.value)}
                                  placeholder={t('controls.unit.namePlaceholder')}
                                  className={`${inputCls} min-w-0 flex-1`}
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSuIsCustom(false)
                                    setSuUnit('')
                                    setSuFactor('')
                                  }}
                                  className="inline-flex items-center justify-center px-2 max-md:min-w-control text-foreground-muted hover:text-foreground border border-border-secondary rounded-lg shrink-0"
                                  title={t('controls.unit.pickFromList')}
                                  aria-label={t('controls.unit.pickFromList')}
                                >
                                  {/* globals.css turns it for right-to-left. */}
                                  <ChevronLeft aria-hidden className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <AdminSelect
                                value={suUnit}
                                placeholder={t('controls.unit.pick')}
                                options={[
                                  ...suDimUnits.map(u => ({ value: u.key, label: u.label })),
                                  { value: '__custom', label: t('controls.unit.custom') },
                                ]}
                                onChange={handleSuUnitChange}
                              />
                            )}
                          </div>

                          {suShowFactor ? (
                            <div>
                              <label className="block text-[10px] text-foreground-muted mb-0.5">
                                {suIsPredefined ? t('controls.unit.perUnitLocked') : t('controls.unit.perUnit')}
                              </label>
                              {suIsPredefined ? (
                                <div className={lockedCls} title={t('controls.unit.predefined')}>
                                  <span className="font-mono text-foreground">{suFactor}</span>
                                  <span className="ms-2 text-[10px] text-foreground-muted">{t('controls.unit.fixed')}</span>
                                </div>
                              ) : (
                                <input
                                  type="number"
                                  step="0.0001"
                                  min="0.0001"
                                  value={suFactor}
                                  onChange={e => setSuFactor(e.target.value)}
                                  className={inputCls}
                                  placeholder={t('controls.eg', { value: '12' })}
                                />
                              )}
                            </div>
                          ) : (
                            <div className="invisible" aria-hidden />
                          )}

                          <div>
                            <label className="block text-[10px] text-foreground-muted mb-0.5">{t('controls.unit.displayLabel')}</label>
                            <input
                              value={suLabel}
                              onChange={e => setSuLabel(e.target.value)}
                              className={inputCls}
                              placeholder={t('controls.unit.displayPlaceholder')}
                            />
                          </div>
                        </div>

                        {/* Row 2: Min / Max / Qty step */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                          <div>
                            <label className="block text-[10px] text-foreground-muted mb-0.5">{t('controls.unit.minQty')}</label>
                            <input
                              type="number"
                              step="any"
                              min="0.000001"
                              value={suMinQty}
                              onChange={e => setSuMinQty(e.target.value)}
                              className={inputCls}
                              placeholder="1"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-foreground-muted mb-0.5">
                              {t('controls.unit.maxQty')}
                            </label>
                            <input
                              type="number"
                              step="any"
                              min="0.000001"
                              value={suMaxQty}
                              onChange={e => setSuMaxQty(e.target.value)}
                              className={inputCls}
                              placeholder={t('controls.eg', { value: '50' })}
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-foreground-muted mb-0.5">
                              {suDimension === 'count' ? t('controls.unit.stepLocked') : t('controls.unit.step')}
                            </label>
                            {suDimension === 'count' ? (
                              <div className={lockedCls}>
                                <span className="font-mono text-foreground">1</span>
                                <span className="ms-2 text-[10px] text-foreground-muted">{t('controls.unit.fixed')}</span>
                              </div>
                            ) : (
                              <input
                                type="number"
                                step="any"
                                min="0.000001"
                                value={suQtyStep}
                                onChange={e => setSuQtyStep(e.target.value)}
                                className={inputCls}
                                placeholder={t('controls.eg', { value: '0.25' })}
                              />
                            )}
                          </div>
                        </div>

                        {/* Custom measurement panel (non-count custom units only) */}
                        {suIsCustom && suDimension !== 'count' && (
                          <div className="border border-dashed border-border-secondary rounded p-2 space-y-1">
                            <p className="text-[10px] text-foreground-muted uppercase tracking-wide">{t('controls.unit.measurements')}</p>
                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                              <div>
                                <label className="block text-[10px] text-foreground-muted mb-0.5">{t('controls.unit.unit')}</label>
                                <AdminSelect
                                  value={suCustomDimUnit}
                                  options={suCustomMeasureUnits.map(u => ({ value: u.key, label: u.label }))}
                                  onChange={v => setSuCustomDimUnit(v)}
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-foreground-muted mb-0.5">
                                  {suDimension === 'weight' ? t('controls.unit.weight') : t('controls.unit.length')}
                                </label>
                                <input
                                  type="number"
                                  step="0.001"
                                  min="0.001"
                                  value={suCustomLength}
                                  onChange={e => setSuCustomLength(e.target.value)}
                                  className={inputCls}
                                  placeholder={t('controls.eg', { value: '3' })}
                                />
                              </div>
                              {(suDimension === 'area' || suDimension === 'volume') && (
                                <div>
                                  <label className="block text-[10px] text-foreground-muted mb-0.5">{t('controls.unit.width')}</label>
                                  <input
                                    type="number"
                                    step="0.001"
                                    min="0.001"
                                    value={suCustomWidth}
                                    onChange={e => setSuCustomWidth(e.target.value)}
                                    className={inputCls}
                                    placeholder={t('controls.eg', { value: '2' })}
                                  />
                                </div>
                              )}
                              {suDimension === 'volume' && (
                                <div>
                                  <label className="block text-[10px] text-foreground-muted mb-0.5">{t('controls.unit.height')}</label>
                                  <input
                                    type="number"
                                    step="0.001"
                                    min="0.001"
                                    value={suCustomHeight}
                                    onChange={e => setSuCustomHeight(e.target.value)}
                                    className={inputCls}
                                    placeholder={t('controls.eg', { value: '1' })}
                                  />
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Custom factor preview */}
                        {suCustomPreview && (
                          <p className="text-[11px] text-accent-600 font-medium">
                            1 {suUnit || t('controls.unit.fallback')} ={' '}
                            {formatters.number(suCustomPreview.factor, { maximumFractionDigits: 4 })}{' '}
                            {suCustomPreview.label}
                          </p>
                        )}

                        {/* Inherit toggle */}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 border-t border-border-default">
                          <label className="flex items-center gap-2 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={inheritToVariants}
                              onChange={e => setInheritToVariants(e.target.checked)}
                              className="w-4 h-4 accent-accent-500 rounded"
                            />
                            <span className="text-sm text-foreground">{t('controls.unit.inherit')}</span>
                          </label>
                          <span className="text-xs text-foreground-muted">
                            {inheritToVariants ? t('controls.unit.inheritOn') : t('controls.unit.inheritOff')}
                          </span>
                        </div>
                      </div>
                    )
                  })()}

                {/* set_images — slot selector + single-image picker */}
                {opKey === 'set_images' && (
                  <div className="bg-surface border border-border-default rounded-lg p-3 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-[10rem_1fr] gap-3 items-start">
                      {/* Which image slot to replace */}
                      <div>
                        <label className="block text-xs font-medium text-foreground-secondary mb-1.5">
                          {t('controls.images.slot')}
                        </label>
                        <AdminSelect
                          value={imageSlot}
                          options={Array.from({ length: 8 }, (_, i) => ({
                            value: String(i + 1),
                            label: i === 0 ? t('controls.images.slotPrimary', { number: i + 1 }) : t('controls.images.slotOption', { number: i + 1 }),
                          }))}
                          onChange={setImageSlot}
                        />
                        <p className="text-[10px] text-foreground-muted mt-1">{t('controls.images.slotHint')}</p>
                      </div>

                      {/* Picker / preview */}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                          <label className="block text-xs font-medium text-foreground-secondary">{t('controls.images.newImage')}</label>
                          {/* Source toggle: Upload / Gallery */}
                          <div className="inline-flex h-control-sm rounded-md border border-border-secondary overflow-hidden text-xs">
                            <button
                              type="button"
                              onClick={() => setImageSource('upload')}
                              className={`px-2.5 h-full ${imageSource === 'upload' ? 'bg-accent-500 text-white' : 'bg-surface text-foreground-secondary hover:bg-surface-secondary'}`}
                            >
                              {t('controls.images.upload')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setImageSource('gallery')}
                              className={`px-2.5 h-full border-s border-border-secondary ${imageSource === 'gallery' ? 'bg-accent-500 text-white' : 'bg-surface text-foreground-secondary hover:bg-surface-secondary'}`}
                            >
                              {t('controls.images.gallery')}
                            </button>
                          </div>
                        </div>
                        {/* AI image: saved to the gallery, then used like a gallery pick. */}
                        <div className="mb-1.5 flex justify-end">
                          <AiMediaButton
                            feature="product_image"
                            compact
                            sizes={[AI_SIZE_PRESETS.square, AI_SIZE_PRESETS.portrait]}
                            defaultPrompt="High-end studio product photo on seamless white, soft shadow, catalogue lighting"
                            saveToGallery
                            onPick={img => {
                              if (!img.galleryId) return
                              setImageSource('gallery')
                              setSelectedGallery({
                                id: img.galleryId,
                                thumbnail_url: null,
                                image_url: img.url,
                                file_name: t('controls.images.aiImage'),
                              })
                            }}
                          />
                        </div>

                        {/* Selected preview (shared for both sources) */}
                        {picked ? (
                          <div className="flex items-center gap-3">
                            <div
                              role="img"
                              aria-label={picked.name}
                              className="w-20 h-20 rounded-lg border border-border-default bg-cover bg-center shrink-0"
                              style={picked.url ? { backgroundImage: `url(${JSON.stringify(picked.url)})` } : undefined}
                            />
                            <div className="min-w-0">
                              <p title={picked.name} className="text-sm text-foreground truncate">
                                {picked.name}
                              </p>
                              <p className="text-xs text-foreground-muted">
                                {imageSource === 'upload' ? t('controls.images.uploadedFile') : t('controls.images.fromGallery')}
                              </p>
                              <button
                                type="button"
                                onClick={() => {
                                  if (imageSource === 'upload') setImageFile(null)
                                  else setSelectedGallery(null)
                                }}
                                className="text-xs text-red-600 dark:text-red-400 hover:underline mt-0.5"
                              >
                                {tc('actions.remove')}
                              </button>
                            </div>
                          </div>
                        ) : imageSource === 'upload' ? (
                          <>
                            <label
                              htmlFor="bulk-image-input"
                              className="flex flex-col items-center justify-center gap-1.5 border-2 border-dashed border-border-secondary rounded-lg py-6 px-4 cursor-pointer hover:border-accent-500 transition-colors text-center"
                            >
                              <svg
                                className="w-6 h-6 text-foreground-muted"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                strokeWidth={1.75}
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                                />
                              </svg>
                              <span className="text-sm text-foreground font-medium">{t('controls.images.clickToAdd')}</span>
                              <span className="text-xs text-foreground-muted">{t('controls.images.formats')}</span>
                            </label>
                            <input
                              id="bulk-image-input"
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              className="hidden"
                              onChange={e => {
                                pickImageFile(e.target.files)
                                e.target.value = ''
                              }}
                            />
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setGalleryOpen(true)}
                            className="flex flex-col items-center justify-center gap-1.5 w-full border-2 border-dashed border-border-secondary rounded-lg py-6 px-4 hover:border-accent-500 transition-colors text-center"
                          >
                            <svg
                              className="w-6 h-6 text-foreground-muted"
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                              strokeWidth={1.75}
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                d="M4 6a2 2 0 012-2h12a2 2 0 012 2v12a2 2 0 01-2 2H6a2 2 0 01-2-2V6zm2 10l3.5-4.5 2.5 3 3.5-4.5L20 16"
                              />
                            </svg>
                            <span className="text-sm text-foreground font-medium">{t('controls.images.chooseFromGallery')}</span>
                            <span className="text-xs text-foreground-muted">{t('controls.images.reuse')}</span>
                          </button>
                        )}
                      </div>
                    </div>

                {imageError && <p className="text-xs text-red-600 dark:text-red-400">{imageError}</p>}

                <div>
                  <label className="block text-xs font-medium text-foreground-secondary mb-1.5">
                    {t('controls.images.altText')} <span className="text-foreground-muted">{t('controls.images.optional')}</span>
                  </label>
                  <input
                    type="text"
                    value={imageAlt}
                    onChange={e => setImageAlt(e.target.value)}
                    placeholder={t('controls.images.altPlaceholder')}
                    className={inputCls}
                  />
                </div>

                <p className="text-xs text-orange-600 dark:text-orange-400 bg-orange-500/5 rounded p-2.5 border border-orange-500/40">
                  {imageSlot === '1'
                    ? t('controls.images.replaceHintPrimary', { slot: imageSlot })
                    : t('controls.images.replaceHint', { slot: imageSlot })}
                </p>

                    {/* Gallery picker — shared component, single-select */}
                    {galleryOpen && (
                      <GalleryPicker
                        mode="single"
                        onClose={() => setGalleryOpen(false)}
                        onConfirm={imgs => {
                          const g = imgs[0]
                          if (g)
                            setSelectedGallery({
                              id: g.id,
                              thumbnail_url: g.thumbnail_url,
                              image_url: g.image_url,
                              file_name: g.custom_name || g.file_name,
                            })
                          setGalleryOpen(false)
                        }}
                      />
                    )}
                  </div>
                )}

                {PANEL_OPS.includes(opKey) && (
                  <BulkOpFields
                    opKey={opKey}
                    fields={opFields}
                    onChange={setOpFields}
                    inheritToVariants={inheritToVariants}
                    onInherit={setInheritToVariants}
                  />
                )}

                {/* operation hint */}
                {opDef && (opDef.hint || (opDef.clearable && typed)) && (
                  <p className="text-xs text-foreground-muted bg-surface rounded p-2.5 border border-border-default">
                    {/* i18n-keys: admin.core.controls.hints.* */}
                    {opDef.hint ? t(`controls.hints.${opDef.key}`) : null}
                    {opDef.hint && opDef.clearable && typed ? ' ' : null}
                    {opDef.clearable && typed ? t('controls.operation.blankClears') : null}
                  </p>
                )}
                {opKey === 'inflate_price' && (
                  <p className="text-xs text-foreground-muted bg-surface rounded p-2.5 border border-border-default">
                    {india ? t('controls.operation.inflateHint') : t('controls.abroad.inflateHint')}
                  </p>
                )}
                {opKey === 'set_discount' && (
                  <p className="text-xs text-foreground-muted bg-surface rounded p-2.5 border border-border-default">
                    {india ? t('controls.operation.discountHint') : t('controls.abroad.discountHint')}
                  </p>
                )}
                {opKey === 'set_mrp_ex_gst' && (
                  <p className="text-xs text-foreground-muted bg-surface rounded p-2.5 border border-border-default">
                    {t('controls.operation.mrpHint')}
                  </p>
                )}
                {busy && <p className="text-xs text-amber-700 dark:text-amber-400">{t('controls.jobs.waitForIt')}</p>}
              </div>
            </section>
          )}

      {Object.keys(activeFilters).length > 0 && !loading && products.length === 0 && (
        <EmptyState title={t('controls.empty.noMatch')} />
      )}

          {Object.keys(activeFilters).length === 0 && (
            <EmptyState
              title={t('controls.empty.title')}
              body={t.rich('controls.empty.example', { b: chunks => <strong>{chunks}</strong> })}
            />
          )}
        </>
      )}

      <ControlsHistory
        refreshKey={historyKey}
        onActiveChange={setBusy}
        onEnded={() => {
          setDataKey(k => k + 1)
          void loadProducts(activeFilters, true, true)
        }}
      />
    </PageBody>
  )
}
