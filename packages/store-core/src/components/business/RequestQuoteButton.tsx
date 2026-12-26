'use client'

import { useState, useEffect, useId } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import { FileText, Package, X } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { useRouter } from 'next/navigation'
import CustomSelect from '@/components/visitor/CustomSelect'
import QuantityInput from '@/components/shared/QuantityInput'
import { applyDiscount } from '@/lib/catalog/pricing'
import { bp } from '@/lib/shared/business-path'
import { unitInForce } from '@jeffi/api-contracts/src/selling-units'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreCurrency } from '@/components/business/store-money'

interface SubVariantOption {
  id: string
  sub_variant_name: string
  sku?: string | null
  price?: number | null
  mrp?: number | null
  stock_status?: string
  is_active?: boolean
}

interface VariantOption {
  id: string
  variant_name: string
  sku?: string | null
  price?: number | null
  mrp?: number | null
  stock_status?: string
  unit?: string | null
  sub_variants?: SubVariantOption[]
}

interface QuoteItem {
  productId?: string
  variantId?: string
  subVariantId?: string
  description: string
  quantity: number
  unit?: string
  unitMin?: number
  unitMax?: number
  unitStep?: number
  unitFactor?: number
  unitDimension?: string
  currentPrice?: number | null
  imageUrl?: string | null
  brandName?: string | null
  categoryName?: string | null
  sku?: string | null
  stockStatus?: 'in' | 'out' | null
  variants?: VariantOption[]
  businessDiscountPct?: number
}

interface ProductUnit {
  id: string
  variant_id: string | null
  sub_variant_id: string | null
  unit: string
  factor: number
  is_base: boolean
  display_label: string | null
  dimension: string
  min_qty?: number | null
  max_qty?: number | null
  qty_step?: number | null
}

interface Props {
  items: QuoteItem[]
  className?: string
  label?: string
  unitMeta?: {
    key: string
    label: string | null
    min: number
    max: number | null
    step: number
    factor: number
    dimension: string
  }
  productUnits?: ProductUnit[]
}

const MAX_DISCOUNT_PCT = 30

function PriceBreakdown({
  currentPrice,
  requestedPrice,
  discountPct,
  unitLabel,
}: {
  currentPrice: number
  requestedPrice: number | null
  discountPct: string
  unitLabel?: string
}) {
  const t = useTranslations('business.quoteButton')
  const fmt = useStoreFormatters()
  const pct = discountPct ? parseFloat(discountPct) : null
  const derived = requestedPrice ?? (pct != null && pct > 0 && pct < 100 ? applyDiscount(currentPrice, pct) : null)
  const effectivePct = derived != null ? Math.round(((currentPrice - derived) / currentPrice) * 100) : null
  const saving = derived != null ? currentPrice - derived : null
  const minAllowed = applyDiscount(currentPrice, MAX_DISCOUNT_PCT)
  const overLimit = derived != null && derived < minAllowed

  return (
    <div className="ui-card rounded-xl border border-accent-200 dark:border-accent-800 bg-accent-50 dark:bg-accent-900/20 overflow-hidden">
      <div className="px-3 py-2.5 grid grid-cols-3 divide-x rtl:divide-x-reverse divide-accent-200 dark:divide-accent-800">
        <div className="min-w-0 pe-2 text-center">
          <p className="text-[10px] uppercase tracking-wide text-foreground-muted mb-0.5 break-words">{t('current')}</p>
          <p className="text-xs font-bold text-foreground tabular-nums [overflow-wrap:anywhere]">
            {fmt.money(currentPrice)}
          </p>
        </div>
        <div className="min-w-0 px-2 text-center">
          <p className="text-[10px] uppercase tracking-wide text-foreground-muted mb-0.5 break-words">{t('yourTarget')}</p>
          <p
            className={`text-xs font-bold tabular-nums [overflow-wrap:anywhere] ${overLimit ? 'text-red-500' : derived != null ? 'text-accent-600 dark:text-accent-400' : 'text-foreground-muted'}`}
          >
            {derived != null
              ? fmt.money(derived)
              : '—'}
          </p>
        </div>
        <div className="min-w-0 ps-2 text-center">
          <p className="text-[10px] uppercase tracking-wide text-foreground-muted mb-0.5 break-words">{t('discount')}</p>
          <p
            className={`text-xs font-bold [overflow-wrap:anywhere] ${overLimit ? 'text-red-500' : effectivePct != null && effectivePct > 0 ? 'text-green-600 dark:text-green-400' : 'text-foreground-muted'}`}
          >
            {effectivePct != null && effectivePct > 0 ? t('percentOff', { percent: effectivePct }) : '—'}
          </p>
        </div>
      </div>
      {overLimit && (
        <div className="px-3 py-1.5 bg-red-50 dark:bg-red-900/20 border-t border-red-200 dark:border-red-800 text-center">
          <p className="text-[10px] font-medium text-red-600 dark:text-red-400">
            {t('maxDiscount', {
              percent: MAX_DISCOUNT_PCT,
              amount: fmt.money(minAllowed),
            })}
          </p>
        </div>
      )}
      {!overLimit && saving != null && saving > 0 && (
        <div className="px-3 py-1.5 bg-green-50 dark:bg-green-900/20 border-t border-green-100 dark:border-green-900/40 text-center">
          <p className="text-[10px] font-medium text-green-700 dark:text-green-400">
            {t('saving', {
              amount: fmt.money(saving),
              unit: unitLabel || t('unit'),
            })}
          </p>
        </div>
      )}
      {derived != null && derived >= currentPrice && (
        <div className="px-3 py-1.5 bg-amber-50 dark:bg-amber-900/20 border-t border-amber-100 dark:border-amber-900/40 text-center">
          <p className="text-[10px] text-amber-700 dark:text-amber-400">{t('atOrAbove')}</p>
        </div>
      )}
    </div>
  )
}

type FieldState = {
  quantity: number
  quantityRaw: string
  unit: string
  unitMin: number
  unitMax: number | null
  unitStep: number
  unitFactor: number
  unitDimension: string
  requested_price: string
  discount_pct: string
  notes: string
  selectedVariantId: string
  selectedSubVariantId: string
}

function resolveItemState(item: QuoteItem, f: FieldState) {
  const unitFactor = f.unitFactor > 1 ? f.unitFactor : 1
  if (!item.variants?.length) {
    const basePrice = item.currentPrice ?? null
    return {
      currentPrice: basePrice != null ? basePrice * unitFactor : null,
      sku: item.sku ?? null,
      stockStatus: item.stockStatus ?? null,
      description: item.description,
      variantId: item.variantId,
      subVariantId: item.subVariantId,
    }
  }
  const variant = item.variants.find(v => v.id === f.selectedVariantId) ?? null
  const subVariant = variant?.sub_variants?.find(sv => sv.id === f.selectedSubVariantId) ?? null
  const rawPrice = subVariant?.price ?? variant?.price ?? null
  const discPct = item.businessDiscountPct ?? 0
  const basePrice =
    rawPrice != null
      ? discPct > 0
        ? applyDiscount(Number(rawPrice), discPct)
        : Number(rawPrice)
      : (item.currentPrice ?? null)
  const currentPrice = basePrice != null ? basePrice * unitFactor : null
  const sku = subVariant?.sku || variant?.sku || item.sku || null
  const itemStockStatus = subVariant?.stock_status ?? variant?.stock_status ?? null
  const stockStatus: 'in' | 'out' | null =
    itemStockStatus != null ? (itemStockStatus !== 'Out of Stock' ? 'in' : 'out') : (item.stockStatus ?? null)
  const descParts = [item.description.split(' — ')[0], variant?.variant_name, subVariant?.sub_variant_name].filter(
    Boolean
  )
  return {
    currentPrice,
    sku,
    stockStatus,
    description: descParts.join(' — '),
    variantId: variant?.id ?? item.variantId,
    subVariantId: subVariant?.id ?? item.subVariantId,
  }
}

function itemHasInput(f: FieldState) {
  return !!(f.requested_price || f.discount_pct || f.notes)
}

export default function RequestQuoteButton({
  items,
  className,
  label,
  unitMeta,
  productUnits = [],
}: Props) {
  const t = useTranslations('business.quoteButton')
  const tc = useTranslations('common')
  const fmt = useStoreFormatters()
  const { symbol, read, typed } = useStoreCurrency()
  const { user } = useAuth()
  const { showToast } = useToast()
  const router = useRouter()

  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const uid = useId()
  const [activeIdx, setActiveIdx] = useState(0)

  const [fields, setFields] = useState<FieldState[]>(() =>
    items.map(item => ({
      quantity: item.quantity || 1,
      quantityRaw: String(item.quantity || 1),
      unit: item.unit || 'Nos',
      unitMin: item.unitMin ?? 1,
      unitMax: item.unitMax ?? null,
      unitStep: item.unitStep ?? 1,
      unitFactor: item.unitFactor ?? 1,
      unitDimension: item.unitDimension ?? 'count',
      requested_price: '',
      discount_pct: '',
      notes: '',
      selectedVariantId: item.variantId || '',
      selectedSubVariantId: item.subVariantId || '',
    }))
  )
  const [overallNotes, setOverallNotes] = useState('')

  useEffect(() => {
    if (!open || !unitMeta) return
    setFields(prev =>
      prev.map((f, idx) => {
        if (idx !== activeIdx) return f
        const newMin = unitMeta.min
        // The page's quantity stays while it is in this unit and fits it; another unit starts at its minimum.
        const keep = f.unit === unitMeta.key && f.quantity >= newMin && (unitMeta.max == null || f.quantity <= unitMeta.max)
        return {
          ...f,
          unit: unitMeta.key,
          unitMin: newMin,
          unitMax: unitMeta.max,
          unitStep: unitMeta.step,
          unitFactor: unitMeta.factor,
          unitDimension: unitMeta.dimension,
          ...(keep ? {} : { quantity: newMin, quantityRaw: String(newMin) }),
        }
      })
    )
  }, [unitMeta, open, activeIdx])

  if (!user?.isBusiness || user.approvalStatus !== 'approved') return null

  const multiItem = items.length > 1

  function updateField(i: number, key: keyof FieldState, value: string | number) {
    setFields(prev =>
      prev.map((f, idx) => {
        if (idx !== i) return f
        if (key === 'discount_pct' && value !== '') {
          // keep the typed text (e.g. "10.") unless it exceeds the cap
          const capped = parseFloat(String(value)) > MAX_DISCOUNT_PCT ? String(MAX_DISCOUNT_PCT) : String(value)
          return { ...f, discount_pct: capped, requested_price: '' }
        }
        if (key === 'requested_price' && value !== '') return { ...f, requested_price: String(value), discount_pct: '' }
        return { ...f, [key]: value }
      })
    )
  }

  function updateVariantSelection(i: number, variantId: string, subVariantId: string) {
    // The default unit of the set in force for the picked option.
    const resolvedUnit = unitInForce(productUnits, variantId || null, subVariantId || null)
    setFields(prev =>
      prev.map((f, idx) => {
        if (idx !== i) return f
        return {
          ...f,
          selectedVariantId: variantId,
          selectedSubVariantId: subVariantId,
          ...(resolvedUnit
            ? {
                unit: resolvedUnit.unit,
                unitFactor: Number(resolvedUnit.factor),
                unitDimension: resolvedUnit.dimension,
                unitMin: resolvedUnit.min_qty != null ? Number(resolvedUnit.min_qty) : 1,
                unitMax: resolvedUnit.max_qty != null ? Number(resolvedUnit.max_qty) : null,
                unitStep:
                  resolvedUnit.qty_step != null
                    ? Number(resolvedUnit.qty_step)
                    : resolvedUnit.dimension === 'count'
                      ? 1
                      : 0.001,
                quantity: resolvedUnit.min_qty != null ? Number(resolvedUnit.min_qty) : 1,
                quantityRaw: String(resolvedUnit.min_qty != null ? Number(resolvedUnit.min_qty) : 1),
              }
            : {}),
        }
      })
    )
  }

  function handleOpen() {
    setFields(
      items.map(item => ({
        quantity: item.quantity || 1,
        quantityRaw: String(item.quantity || 1),
        unit: item.unit || 'Nos',
        unitDimension: item.unitDimension ?? 'count',
        unitMin: item.unitMin ?? 1,
        unitMax: item.unitMax ?? null,
        unitStep: item.unitStep ?? 1,
        unitFactor: item.unitFactor ?? 1,
        requested_price: '',
        discount_pct: '',
        notes: '',
        selectedVariantId: item.variantId || '',
        selectedSubVariantId: item.subVariantId || '',
      }))
    )
    setOverallNotes('')
    setActiveIdx(0)
    setOpen(true)
  }

  async function handleSubmit() {
    const unread = fields.findIndex(f => f.requested_price.trim() && read(f.requested_price) === null)
    if (unread >= 0) {
      setActiveIdx(unread)
      return showToast(t('badPrice', { item: items[unread].description, example: typed(1499.95) }), 'error')
    }
    setLoading(true)
    try {
      const payload = {
        notes: overallNotes.trim() || null,
        items: items.map((item, i) => {
          const f = fields[i]
          const resolved = resolveItemState(item, f)
          let requested_price = read(f.requested_price)
          if (requested_price == null && f.discount_pct && resolved.currentPrice) {
            requested_price = applyDiscount(resolved.currentPrice, parseFloat(f.discount_pct))
          }
          // enforce 30% cap — silently clamp; PriceBreakdown already warns the user
          if (requested_price != null && resolved.currentPrice != null && resolved.currentPrice > 0) {
            const minAllowed = applyDiscount(resolved.currentPrice, MAX_DISCOUNT_PCT)
            if (requested_price < minAllowed) requested_price = minAllowed
          }
          return {
            productId: item.productId,
            variantId: resolved.variantId,
            subVariantId: resolved.subVariantId,
            description: resolved.description,
            quantity: Number(f.quantity) || 1,
            unit: f.unit,
            requested_price,
            notes: f.notes.trim() || null,
          }
        }),
      }
      const res = await fetch('/api/business/rfqs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || t('submitFailed'), 'error')
        return
      }
      setOpen(false)
      showToast(t('submitted', { number: String(data.rfq?.rfq_number) }), 'success')
      router.push(bp('/business/quotes'))
    } catch {
      showToast(t('submitFailed'), 'error')
    } finally {
      setLoading(false)
    }
  }

  const activeItem = items[activeIdx]
  const activeField = fields[activeIdx]
  const activeResolved = resolveItemState(activeItem, activeField)

  const hasOverLimit = fields.some((f, i) => {
    const resolved = resolveItemState(items[i], f)
    const target = read(f.requested_price)
    if (!resolved.currentPrice || target == null) return false
    return target < applyDiscount(resolved.currentPrice, MAX_DISCOUNT_PCT)
  })

  const activeVariant = activeItem.variants?.find(v => v.id === activeField.selectedVariantId) ?? null
  const activeSubVariants = activeVariant?.sub_variants?.filter(sv => sv.is_active !== false) ?? []
  const hasVariantSelector = (activeItem.variants?.length ?? 0) > 0

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        className={
          className ||
          'ui-btn w-full flex items-center justify-center gap-2 px-6 py-3 max-md:min-h-control max-md:py-2 rounded-lg border-2 border-accent-500 text-accent-600 dark:text-accent-400 font-semibold text-sm hover:bg-accent-50 dark:hover:bg-accent-900/20 transition-colors'
        }
      >
        <FileText className="w-4 h-4 shrink-0" />
        {label ?? t('trigger')}
      </button>

      {open &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm"
              onClick={() => !loading && setOpen(false)}
            />

            <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 pointer-events-none">
              <div role="dialog" aria-modal="true" aria-labelledby={`${uid}-title`} className="ui-raised bg-surface-elevated border border-border-default rounded-2xl shadow-2xl w-full max-w-4xl pointer-events-auto flex flex-col max-h-[94dvh]">
                {/* Header */}
                <div className="flex items-center justify-between gap-3 ps-4 pe-2 sm:ps-5 sm:pe-3 py-2 sm:py-3 border-b border-border-default shrink-0">
                  <div className="min-w-0">
                    <h2 id={`${uid}-title`} className="ui-heading text-base font-semibold text-foreground">{t('title')}</h2>
                    {multiItem && (
                      <p className="text-xs text-foreground-muted mt-0.5">
                        {t('itemsHint', { count: items.length })}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => !loading && setOpen(false)}
                    aria-label={tc('actions.close')}
                    className="ui-btn shrink-0 w-11 max-md:w-control h-11 max-md:h-control flex items-center justify-center rounded-lg text-foreground-muted hover:text-foreground hover:bg-surface-secondary transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Body — stacks on mobile (one scroll, sticky footer), side-by-side on sm+ */}
                <div className="flex flex-col sm:flex-row flex-1 min-h-0 overflow-y-auto overscroll-contain sm:overflow-visible">
                  {/* LEFT — product info / item list */}
                  <div
                    className={`flex flex-col shrink-0 border-b sm:border-b-0 sm:border-e border-border-default ${multiItem ? 'sm:w-64 max-h-40 sm:max-h-none' : 'sm:w-72'}`}
                  >
                    {multiItem ? (
                      /* Cart: scrollable item list */
                      <div className="flex-1 overflow-y-auto py-2">
                        {items.map((item, i) => {
                          const f = fields[i]
                          const resolved = resolveItemState(item, f)
                          const hasInput = itemHasInput(f)
                          const isActive = i === activeIdx
                          return (
                            <button
                              key={i}
                              onClick={() => setActiveIdx(i)}
                              className={`w-full text-start px-3 py-2.5 max-md:min-h-control flex items-start gap-2.5 transition-colors border-s-2 ${
                                isActive
                                  ? 'bg-accent-50 dark:bg-accent-900/20 border-s-accent-500'
                                  : 'hover:bg-surface-secondary border-s-transparent'
                              }`}
                            >
                              <div className="ui-media w-10 h-10 rounded-lg border border-border-default bg-surface flex-shrink-0 overflow-hidden">
                                {item.imageUrl ? (
                                  <img
                                    src={item.imageUrl}
                                    alt={item.description}
                                    className="w-full h-full object-contain p-0.5"
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center">
                                    <Package className="w-5 h-5 text-foreground-muted" strokeWidth={1.5} />
                                  </div>
                                )}
                              </div>
                              <div className="flex-1 min-w-0">
                                <p
                                  className={`text-xs font-medium leading-snug line-clamp-2 ${isActive ? 'text-accent-600 dark:text-accent-400' : 'text-foreground'}`}
                                >
                                  {item.description.split(' — ')[0]}
                                </p>
                                {resolved.description.includes(' — ') && (
                                  <p className="text-[10px] text-foreground-muted truncate mt-0.5">
                                    {resolved.description.split(' — ').slice(1).join(' — ')}
                                  </p>
                                )}
                                <div className="flex items-center gap-1.5 mt-1">
                                  {resolved.stockStatus != null && (
                                    <span
                                      className={`flex items-center gap-0.5 text-[10px] font-medium ${resolved.stockStatus === 'in' ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}
                                    >
                                      <span
                                        className={`w-1 h-1 rounded-full ${resolved.stockStatus === 'in' ? 'bg-green-500' : 'bg-red-500'}`}
                                      />
                                      {resolved.stockStatus === 'in' ? t('inStock') : t('outOfStock')}
                                    </span>
                                  )}
                                  {hasInput && (
                                    <span
                                      className="ms-auto w-1.5 h-1.5 rounded-full bg-accent-500 flex-shrink-0"
                                      title={t('targetSet')}
                                    />
                                  )}
                                </div>
                              </div>
                            </button>
                          )
                        })}
                      </div>
                    ) : (
                      /* Single product: full product info panel */
                      <div className="sm:flex-1 sm:overflow-y-auto p-4 space-y-4">
                        {/* Phones: picture beside the name; sm+: picture above */}
                        <div className="flex gap-3 sm:block sm:space-y-4">
                          <div className="w-24 h-24 shrink-0 sm:aspect-square sm:h-auto sm:w-full rounded-xl border border-border-default bg-surface overflow-hidden">
                            {activeItem.imageUrl ? (
                              <img
                                src={activeItem.imageUrl}
                                alt={activeItem.description}
                                className="w-full h-full object-contain p-3"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <Package className="w-10 h-10 sm:w-16 sm:h-16 text-accent-300" strokeWidth={1} />
                              </div>
                            )}
                          </div>

                          {/* Product meta */}
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-foreground leading-snug [overflow-wrap:anywhere]">
                              {activeItem.description.split(' — ')[0]}
                            </p>
                            <div className="flex flex-wrap gap-x-2 gap-y-0.5 mt-1.5">
                              {activeItem.brandName && (
                                <span className="text-xs text-foreground-muted">{activeItem.brandName}</span>
                              )}
                              {activeItem.categoryName && (
                                <span className="text-xs text-foreground-muted">{activeItem.categoryName}</span>
                              )}
                            </div>
                            {activeResolved.stockStatus != null && (
                              <span
                                className={`inline-flex items-center gap-1 mt-2 text-xs font-medium ${activeResolved.stockStatus === 'in' ? 'text-green-600 dark:text-green-400' : 'text-red-500 dark:text-red-400'}`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${activeResolved.stockStatus === 'in' ? 'bg-green-500' : 'bg-red-500'}`}
                                />
                                {activeResolved.stockStatus === 'in' ? t('inStock') : t('outOfStock')}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Variant selector */}
                        {hasVariantSelector && (
                          <div className="space-y-2">
                            <div>
                              <label htmlFor={`${uid}-variant`} className="block text-xs font-medium text-foreground-secondary mb-1">
                                {t('variant')} <span className="text-red-500">*</span>
                              </label>
                              <CustomSelect
                                id={`${uid}-variant`}
                                value={activeField.selectedVariantId}
                                options={activeItem.variants!.map(v => ({ value: v.id, label: v.variant_name }))}
                                onChange={varId => updateVariantSelection(activeIdx, varId, '')}
                                placeholder={t('selectVariant')}
                              />
                            </div>
                            {activeSubVariants.length > 0 && (
                              <div>
                                <label htmlFor={`${uid}-size`} className="block text-xs font-medium text-foreground-secondary mb-1">
                                  {t('sizeOption')}
                                </label>
                                <CustomSelect
                                  id={`${uid}-size`}
                                  value={activeField.selectedSubVariantId}
                                  options={activeSubVariants.map(sv => ({ value: sv.id, label: sv.sub_variant_name }))}
                                  onChange={svId =>
                                    updateVariantSelection(activeIdx, activeField.selectedVariantId, svId)
                                  }
                                  placeholder={t('selectOption')}
                                />
                              </div>
                            )}
                          </div>
                        )}

                        {/* Current price display */}
                        {activeResolved.currentPrice != null && activeResolved.currentPrice > 0 && (
                          <div className="pt-2 border-t border-border-default">
                            <p className="text-[10px] uppercase tracking-wide text-foreground-muted mb-0.5">
                              {t('currentPrice')}
                            </p>
                            <p className="text-xl font-bold text-primary-600 dark:text-primary-400">
                              {fmt.money(activeResolved.currentPrice)}
                            </p>
                            {activeItem.businessDiscountPct && activeItem.businessDiscountPct > 0 && (
                              <p className="text-[10px] text-accent-600 dark:text-accent-400 mt-0.5">
                                {t('businessDiscount', { percent: activeItem.businessDiscountPct })}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* RIGHT — form for active item */}
                  <div className="flex flex-col min-w-0 sm:flex-1 sm:min-h-0">
                    <div className="sm:flex-1 sm:overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
                      {/* For multi-item: show compact product info at top of form */}
                      {multiItem && (
                        <div className="flex items-start gap-3 p-3 bg-surface-secondary rounded-xl">
                          <div className="ui-media w-14 h-14 rounded-lg border border-border-default bg-surface flex-shrink-0 overflow-hidden">
                            {activeItem.imageUrl ? (
                              <img
                                src={activeItem.imageUrl}
                                alt={activeItem.description}
                                className="w-full h-full object-contain p-1"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <Package className="w-6 h-6 text-foreground-muted" strokeWidth={1.5} />
                              </div>
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-foreground leading-snug line-clamp-2">
                              {activeResolved.description}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1">
                              {activeItem.brandName && (
                                <span className="text-xs text-foreground-muted">{activeItem.brandName}</span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1">
                              {activeResolved.stockStatus != null && (
                                <span
                                  className={`flex items-center gap-1 text-[10px] font-medium ${activeResolved.stockStatus === 'in' ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${activeResolved.stockStatus === 'in' ? 'bg-green-500' : 'bg-red-500'}`}
                                  />
                                  {activeResolved.stockStatus === 'in' ? t('inStock') : t('outOfStock')}
                                </span>
                              )}
                              {activeResolved.currentPrice != null && activeResolved.currentPrice > 0 && (
                                <span className="text-xs font-bold text-primary-600 dark:text-primary-400">
                                  {fmt.money(activeResolved.currentPrice)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Quantity + Unit */}
                      <div role="group" aria-labelledby={`${uid}-qty`}>
                        <label id={`${uid}-qty`} className="block text-xs font-medium text-foreground-secondary mb-1">
                          {t('quantity')} <span className="text-red-500">*</span>
                        </label>
                        <QuantityInput
                          dimension={activeField.unitDimension}
                          quantity={activeField.quantity}
                          quantityRaw={activeField.quantityRaw}
                          unitLabel={activeField.unit || null}
                          unitKey={activeField.unit || 'Nos'}
                          effectiveStock={activeField.unitMax ?? 9999}
                          qtyStep={activeField.unitStep}
                          qtyMin={activeField.unitMin}
                          qtyMax={activeField.unitMax ?? undefined}
                          onChange={(qty, raw) => {
                            setFields(prev =>
                              prev.map((f, idx) => (idx !== activeIdx ? f : { ...f, quantity: qty, quantityRaw: raw }))
                            )
                          }}
                        />
                        {activeField.unitFactor > 1 && (
                          <p className="mt-1 text-[11px] text-foreground-muted">
                            {t('pieces', { count: Math.round(Number(activeField.quantity) * activeField.unitFactor) })}
                          </p>
                        )}
                      </div>

                      {/* Target price */}
                      <div className="space-y-2">
                        <p className="text-xs font-medium text-foreground-secondary">
                          {t('targetPrice')} <span className="text-foreground-muted font-normal">{t('targetPriceHint')}</span>
                        </p>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label htmlFor={`${uid}-price`} className="block text-[11px] text-foreground-muted mb-1">
                              {t('perUnit', { unit: activeField.unit || t('unit'), currency: symbol })}
                            </label>
                            <div className="relative">
                              <span className="absolute start-3 top-1/2 -translate-y-1/2 text-foreground-muted text-sm">
                                {symbol}
                              </span>
                              <input
                                type="text"
                                inputMode="decimal"
                                id={`${uid}-price`}
                                value={activeField.requested_price}
                                onChange={e => updateField(activeIdx, 'requested_price', e.target.value)}
                                placeholder={
                                  activeResolved.currentPrice
                                    ? t('example', { amount: fmt.number(activeResolved.currentPrice * 0.9, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) })
                                    : t('example', { amount: '350.00' })
                                }
                                className={`ui-input w-full ${symbol.length > 1 ? 'ps-12' : 'ps-7'} pe-3 py-2 max-md:h-control text-sm rounded-lg border border-border-default bg-surface focus:outline-none focus:ring-2 focus:ring-accent-500`}
                              />
                            </div>
                          </div>
                          <div>
                            <label htmlFor={`${uid}-discount`} className="block text-[11px] text-foreground-muted mb-1">{t('percentDiscount')}</label>
                            <div className="relative">
                              <input
                                type="number"
                                min={0}
                                max={MAX_DISCOUNT_PCT}
                                step={0.1}
                                id={`${uid}-discount`}
                                value={activeField.discount_pct}
                                onChange={e => updateField(activeIdx, 'discount_pct', e.target.value)}
                                placeholder={t('example', { amount: '10' })}
                                className="ui-input w-full ps-3 pe-8 py-2 max-md:h-control text-sm rounded-lg border border-border-default bg-surface focus:outline-none focus:ring-2 focus:ring-accent-500"
                              />
                              <span className="absolute end-3 top-1/2 -translate-y-1/2 text-foreground-muted text-sm">
                                %
                              </span>
                            </div>
                          </div>
                        </div>
                        {activeResolved.currentPrice != null && activeResolved.currentPrice > 0 && (
                          <PriceBreakdown
                            currentPrice={activeResolved.currentPrice}
                            requestedPrice={read(activeField.requested_price)}
                            discountPct={activeField.discount_pct}
                            unitLabel={activeField.unit || undefined}
                          />
                        )}
                      </div>

                      {/* Item notes */}
                      <div>
                        <label htmlFor={`${uid}-item-notes`} className="block text-xs font-medium text-foreground-secondary mb-1">
                          {t('itemNotes')}{' '}
                          <span className="text-foreground-muted font-normal">{t('itemNotesHint')}</span>
                        </label>
                        <input
                          type="text"
                          id={`${uid}-item-notes`}
                          value={activeField.notes}
                          onChange={e => updateField(activeIdx, 'notes', e.target.value)}
                          placeholder={t('itemNotesPlaceholder')}
                          className="ui-input w-full px-3 py-2 max-md:h-control text-sm rounded-lg border border-border-default bg-surface focus:outline-none focus:ring-2 focus:ring-accent-500"
                        />
                      </div>

                      {/* Multi-item navigation hint */}
                      {multiItem && (
                        <div className="flex items-center justify-between gap-2">
                          <button
                            onClick={() => setActiveIdx(i => Math.max(0, i - 1))}
                            disabled={activeIdx === 0}
                            className="min-h-11 px-2 -ms-2 text-xs text-accent-600 dark:text-accent-400 disabled:opacity-30 hover:underline"
                          >
                            {t('previousItem')}
                          </button>
                          <span className="text-xs text-foreground-muted">
                            {activeIdx + 1} / {items.length}
                          </span>
                          <button
                            onClick={() => setActiveIdx(i => Math.min(items.length - 1, i + 1))}
                            disabled={activeIdx === items.length - 1}
                            className="min-h-11 px-2 -me-2 text-xs text-accent-600 dark:text-accent-400 disabled:opacity-30 hover:underline"
                          >
                            {t('nextItem')}
                          </button>
                        </div>
                      )}

                      {/* Overall notes (always visible in right panel) */}
                      <div className="pt-2 border-t border-border-default">
                        <label htmlFor={`${uid}-notes`} className="block text-xs font-medium text-foreground-secondary mb-1">
                          {t('additionalNotes')}{' '}
                          <span className="text-foreground-muted font-normal">
                            {t('additionalNotesHint')}
                          </span>
                        </label>
                        <textarea
                          id={`${uid}-notes`}
                          value={overallNotes}
                          onChange={e => setOverallNotes(e.target.value)}
                          rows={2}
                          placeholder={t('additionalPlaceholder')}
                          className="ui-input w-full px-3 py-2 text-sm rounded-lg border border-border-default bg-surface focus:outline-none focus:ring-2 focus:ring-accent-500 resize-none"
                        />
                      </div>
                    </div>

                    {/* Footer inside right panel; sticks to the bottom of the phone scroll */}
                    <div className="sticky bottom-0 sm:static bg-surface-elevated rounded-b-2xl sm:rounded-none px-4 sm:px-5 py-3 sm:py-4 border-t border-border-default shrink-0 space-y-2">
                      {hasOverLimit && (
                        <p className="text-xs text-red-500 dark:text-red-400 text-center">
                          {t('overLimit', { percent: MAX_DISCOUNT_PCT })}
                        </p>
                      )}
                      <div className="flex gap-3">
                        <button
                          onClick={handleSubmit}
                          disabled={loading || hasOverLimit}
                          className="ui-btn flex-1 min-w-0 min-h-11 max-md:min-h-control flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 bg-accent-500 hover:bg-accent-600 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {loading && (
                            <span className="inline-block w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                          )}
                          {loading ? t('submitting') : multiItem ? t('submitMany', { count: items.length }) : t('submit')}
                        </button>
                        <button
                          onClick={() => setOpen(false)}
                          disabled={loading}
                          className="ui-btn shrink-0 min-h-11 max-md:min-h-control px-4 sm:px-5 py-2.5 border border-border-default text-sm font-medium rounded-lg hover:bg-surface-secondary transition-colors disabled:opacity-60"
                        >
                          {tc('actions.cancel')}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </>,
          document.body
        )}
    </>
  )
}
