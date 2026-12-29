'use client'

import PriorPriceNote from '@/components/shared/PriorPrice'
import { announcesReduction, type ShownPrior } from '@/lib/catalog/prior-price-shared'
import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useDialogA11y } from '@/lib/a11y/use-dialog'
import { createPortal } from 'react-dom'
import { motion, useReducedMotion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import { useShopperPrices } from '@/components/visitor/useShopperPrices'
import { useLocaleRouter, useLocalizedHref } from '@/components/i18n/LocaleRouting'
import { useCart } from '@/contexts/CartContext'
import { useToast } from '@/contexts/ToastContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { mrpDiscountPct, pickUnitPrice } from '@/lib/catalog/pricing'
import { round2 } from '@/lib/catalog/gst'
import { trackAddToCart } from '@/lib/client/analytics'
import QuantityInput from '@/components/shared/QuantityInput'
import InCartQtyHint from '@/components/shared/InCartQtyHint'
import { inCartQuantity, pickerQtyCap } from '@/lib/catalog/cart-unit-cap'
import { startBuyNow } from '@/lib/client/buy-now'
import { useProductLikeShare } from '@/components/visitor/useProductLikeShare'
import UnitLabel from '@/components/shared/UnitLabel'
import type { SoldPack } from '@jeffi/api-contracts/src/sold-as'
import { usePackPrice } from './PackNote'
import { contentLabel, sellingUnitPrice, unitInForce, unitsInForce } from '@jeffi/api-contracts/src/selling-units'
import { ownWayText } from '@jeffi/i18n'
import { TaxNote } from '@/components/shared/CheckoutTax'

interface VariantImage {
  id: string
  image_url: string
  thumbnail_url: string
  is_primary: boolean
}

interface SubVariant {
  id: string
  sub_variant_name: string
  sku?: string | null
  price: number | null
  mrp: number | null
  price_ex_gst: number | null
  stock_status: string
  is_active: boolean
}

interface Variant {
  id: string
  variant_name: string
  sku: string
  price: number | null
  mrp: number | null
  price_ex_gst: number | null
  stock_status: string
  pricing_type?: string
  unit?: string
  numeric_value?: number | null
  variant_type?: string | null
  sub_variant_type?: string | null
  variant_images?: VariantImage[]
  sub_variants?: SubVariant[]
}

interface ProductUnit {
  id: string
  variant_id: string | null
  sub_variant_id: string | null
  unit: string
  factor: number
  is_base: boolean
  is_purchase_default: boolean
  display_label: string | null
  dimension: string
  min_qty?: number | null
  max_qty?: number | null
  qty_step?: number | null
}

interface VariantsResponse {
  product_variants: Variant[]
  product_units: ProductUnit[]
  is_digital?: boolean
}

interface QuickAddPickerProps {
  productId: string
  productName: string
  slug: string
  onClose: () => void
  onStop: (e: React.MouseEvent) => void
  imageUrl?: string | null
  brandName?: string | null
  categoryName?: string | null
  displayPrice?: number
  /** The pack displayPrice is for, where only packs can be bought. */
  pack?: SoldPack | null
  mrp?: number | null
  discountPct?: number
  priorPrice?: ShownPrior | null
  inStock?: boolean
  isDigital?: boolean
  portal?: 'storefront' | 'business'
  productHref?: string
}

const GENERIC_UNITS = new Set(['unit', 'units', 'pc', 'pcs', 'piece', 'pieces', 'nos', 'no', 'each'])

const ICON_BTN =
  'ui-btn flex-shrink-0 w-control h-control md:w-8 md:h-8 rounded-full border border-border-default bg-surface-secondary flex items-center justify-center text-foreground-muted transition-colors disabled:opacity-60'

/** Like (storefront only) + Share + Close for the quick-add popup header. */
export function QuickAddHeaderActions({
  productId,
  productName,
  slug,
  href,
  showWishlist,
  onClose,
  onStop,
}: {
  productId: string
  productName: string
  slug: string
  href: string
  showWishlist: boolean
  onClose: () => void
  onStop: (e: React.MouseEvent) => void
}) {
  const t = useTranslations('storefront')
  const tc = useTranslations('common')
  const { isInWishlist, wishlistLoading, handleWishlist, handleShare } = useProductLikeShare({
    id: productId,
    slug,
    name: productName,
    href,
  })
  return (
    <div className="flex-shrink-0 flex items-center gap-1 sm:gap-1.5">
      {showWishlist && (
        <button
          type="button"
          onClick={handleWishlist}
          disabled={wishlistLoading}
          aria-label={isInWishlist ? t('product.wishlist.remove') : t('product.wishlist.add')}
          aria-pressed={isInWishlist}
          className={`${ICON_BTN} ${isInWishlist ? 'text-red-600 dark:text-red-400 border-red-300' : 'hover:text-red-500 hover:border-red-300'}`}
        >
          <svg
            className="w-4 h-4"
            fill={isInWishlist ? 'currentColor' : 'none'}
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2} aria-hidden="true">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
            />
          </svg>
        </button>
      )}
      <button
        type="button"
        onClick={handleShare}
        aria-label={t('share.product')}
        className={`${ICON_BTN} hover:text-accent-500 hover:border-accent-400`}
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z"
          />
        </svg>
      </button>
      <button
        type="button"
        onClick={e => {
          onStop(e)
          onClose()
        }}
        aria-label={tc('actions.close')}
        className="ui-btn flex-shrink-0 w-control h-control -me-2 sm:me-0 md:w-7 md:h-7 rounded-full text-xl sm:text-base text-foreground-muted hover:text-foreground flex items-center justify-center"
      >
        &#215;
      </button>
    </div>
  )
}

export default function QuickAddPicker({
  productId,
  productName,
  slug,
  onClose,
  onStop,
  imageUrl,
  brandName,
  categoryName,
  displayPrice,
  pack,
  mrp,
  discountPct,
  priorPrice,
  inStock,
  isDigital: isDigitalProp = false,
  portal = 'storefront',
  productHref,
}: QuickAddPickerProps) {
  const prefersReduced = useReducedMotion()
  const router = useLocaleRouter()
  const localize = useLocalizedHref()
  const t = useTranslations('storefront')
  const locale = useLocale()
  const prices = useShopperPrices()
  const priceText = (n: number) => prices.amount(n, amount => t('product.price.rupees', { amount }))
  const packPrice = usePackPrice()
  const { addToCart, cartItems } = useCart()
  const { showToast } = useToast()
  const gstEnabled = useStoreConfig().flags.gstEnabled
  // Abroad we don't know whether a store's prices include tax, so no tax note there.
  const india = useStoreConfig().region?.isIndia !== false
  const currency = useStoreConfig().region?.currency

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [variants, setVariants] = useState<Variant[]>([])
  const [productUnits, setProductUnits] = useState<ProductUnit[]>([])
  const [adding, setAdding] = useState(false)

  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null)
  const [selectedSubVariantId, setSelectedSubVariantId] = useState<string | null>(null)
  const [quantity, setQuantity] = useState(1)
  const [quantityRaw, setQuantityRaw] = useState('1')
  const [apiDigital, setApiDigital] = useState(false)
  const isDigital = isDigitalProp || apiDigital

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(false)
    fetch(`/api/products/slug/${encodeURIComponent(slug)}/variants`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('load'))))
      .then((data: VariantsResponse) => {
        if (cancelled) return
        const vs = data.product_variants ?? []
        setVariants(vs)
        setProductUnits(data.product_units ?? [])
        setApiDigital(!!data.is_digital)
        const firstVariant = vs.find(v => v.stock_status !== 'Out of Stock') ?? vs[0] ?? null
        if (firstVariant) {
          setSelectedVariantId(firstVariant.id)
          const subs = firstVariant.sub_variants ?? []
          if (subs.length > 0) {
            const firstSub =
              subs.find(s => s.is_active && s.stock_status !== 'Out of Stock') ?? subs.find(s => s.is_active) ?? subs[0]
            setSelectedSubVariantId(firstSub?.id ?? null)
          }
        }
      })
      .catch(() => {
        if (!cancelled) setError(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [slug])

  const selectedVariant = variants.find(v => v.id === selectedVariantId) ?? null
  const subVariants = selectedVariant?.sub_variants ?? []
  const selectedSubVariant = subVariants.find(sv => sv.id === selectedSubVariantId) ?? null

  // The selection's units: the most specific level with units of its own, as a whole set (the server's rule).
  const unitSet = useMemo(
    () => unitsInForce(productUnits, selectedVariantId, selectedSubVariantId),
    [productUnits, selectedSubVariantId, selectedVariantId]
  )
  const sellUnit = useMemo(
    () => unitInForce(productUnits, selectedVariantId, selectedSubVariantId),
    [productUnits, selectedSubVariantId, selectedVariantId]
  )

  const effectiveUnitKey = sellUnit?.unit ?? 'unit'
  const effectiveUnitLabel = sellUnit?.display_label ?? sellUnit?.unit ?? null
  const unitFactor = sellUnit?.factor != null ? Number(sellUnit.factor) : 1

  const isContinuous =
    sellUnit?.dimension === 'length' ||
    sellUnit?.dimension === 'weight' ||
    sellUnit?.dimension === 'area' ||
    sellUnit?.dimension === 'volume'
  const qtyStep =
    sellUnit?.dimension === 'count'
      ? 1
      : sellUnit?.qty_step != null
        ? Number(sellUnit.qty_step)
        : isContinuous
          ? 0.001
          : 1
  const qtyMin = sellUnit?.min_qty != null ? Number(sellUnit.min_qty) : 1
  const qtyMax = sellUnit?.max_qty != null ? Number(sellUnit.max_qty) : undefined

  // What a pack holds; null for a unit that holds one. The price is the whole unit's, so its own name stands after it.
  const baseUnitLabel = contentLabel(unitSet, sellUnit)
  const showPerUnit = !!effectiveUnitLabel && (!!baseUnitLabel || !GENERIC_UNITS.has(effectiveUnitLabel.trim().toLowerCase()))

  const effectivePrice = useMemo(() => {
    if (selectedSubVariant) {
      if (!gstEnabled)
        return round2(
          pickUnitPrice({ inclusive: selectedSubVariant.price, exGst: selectedSubVariant.price_ex_gst }, false)
        )
      if (selectedSubVariant.price != null) return round2(Number(selectedSubVariant.price))
    }
    if (selectedVariant) {
      if (!gstEnabled)
        return round2(pickUnitPrice({ inclusive: selectedVariant.price, exGst: selectedVariant.price_ex_gst }, false))
      if (selectedVariant.price != null) return round2(Number(selectedVariant.price))
    }
    return 0
  }, [gstEnabled, selectedSubVariant, selectedVariant])

  const cap = pickerQtyCap(
    qtyMax,
    inCartQuantity(cartItems, {
      productId,
      variantId: selectedVariantId,
      subVariantId: selectedSubVariantId,
      buyMode: effectiveUnitKey,
    }),
    qtyMin
  )

  useEffect(() => {
    setQuantity(cap.min)
    setQuantityRaw(isContinuous ? Number(cap.min.toFixed(6)).toString() : String(cap.min))
  }, [selectedVariantId, selectedSubVariantId, effectiveUnitKey, cap.min, isContinuous])

  useEffect(() => {
    const subs = selectedVariant?.sub_variants ?? []
    if (subs.length > 0) {
      const stillValid = subs.find(s => s.id === selectedSubVariantId)
      if (!stillValid) {
        const firstActive =
          subs.find(s => s.is_active && s.stock_status !== 'Out of Stock') ?? subs.find(s => s.is_active) ?? subs[0]
        setSelectedSubVariantId(firstActive?.id ?? null)
      }
    } else {
      setSelectedSubVariantId(null)
    }
  }, [selectedVariantId])

  const selectedInStock =
    (selectedSubVariantId
      ? subVariants.find(s => s.id === selectedSubVariantId)?.stock_status
      : selectedVariant?.stock_status) !== 'Out of Stock'
  const pickerStock = selectedInStock ? Number.MAX_SAFE_INTEGER : 0

  const onConfirm = useCallback(async () => {
    if (adding) return
    if (subVariants.length > 0 && !selectedSubVariantId) {
      const type = selectedVariant?.sub_variant_type || t('product.options.subVariantLower')
      showToast(t('product.options.selectFirst', { type }), 'error')
      return
    }
    setAdding(true)
    if (isDigital) {
      const r = await startBuyNow(
        { productId, variantId: selectedVariantId, subVariantId: selectedSubVariantId, qty: 1 },
        portal
      )
      if (r.ok) {
        onClose()
        router.push(r.href)
      } else {
        showToast(r.error, 'error')
        setAdding(false)
      }
      return
    }
    try {
      await addToCart(
        productId,
        quantity,
        selectedVariantId || undefined,
        effectiveUnitKey,
        effectiveUnitKey,
        selectedSubVariantId || undefined
      )
      trackAddToCart({
        sku: selectedSubVariant?.sku || selectedVariant?.sku,
        name: productName,
        price: effectivePrice,
        quantity,
        variant: selectedSubVariant?.sub_variant_name || selectedVariant?.variant_name || null,
      }, currency)
      showToast(t('product.actions.added'), 'success')
      onClose()
    } catch (err) {
      showToast(err instanceof Error && err.message ? err.message : t('product.actions.addFailed'), 'error')
    } finally {
      setAdding(false)
    }
  }, [
    adding,
    addToCart,
    effectivePrice,
    productName,
    selectedSubVariant,
    effectiveUnitKey,
    isDigital,
    portal,
    router,
    onClose,
    productId,
    quantity,
    selectedSubVariantId,
    selectedVariant,
    selectedVariantId,
    showToast,
    subVariants.length,
    t,
  ])

  const body = (
    <div className="flex flex-col gap-4 max-h-[80vh] overflow-y-auto" onClick={onStop}>
      <div className="flex items-start gap-3">
        {imageUrl ? (
          <img
            src={imageUrl}
            alt={productName}
            className="flex-shrink-0 w-14 h-14 sm:w-16 sm:h-16 rounded-xl border border-border-default object-contain bg-surface-secondary"
          />
        ) : (
          <div className="flex-shrink-0 w-14 h-14 sm:w-16 sm:h-16 rounded-xl border border-border-default bg-surface-secondary" />
        )}
        <div className="min-w-0 flex-1">
          <h3 className="ui-heading text-base font-bold text-foreground leading-snug line-clamp-2">{productName}</h3>
          {brandName && <p className="text-sm text-foreground-secondary truncate">{brandName}</p>}
          {categoryName && <p className="text-sm text-foreground-secondary truncate">{categoryName}</p>}
        </div>
        <QuickAddHeaderActions
          productId={productId}
          productName={productName}
          slug={slug}
          href={productHref ?? `/products/${slug}`}
          showWishlist={portal !== 'business'}
          onClose={onClose}
          onStop={onStop}
        />
      </div>

      {(displayPrice != null || inStock != null) && (
        <div className="flex flex-col gap-2">
          {displayPrice != null && (
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-2xl font-bold text-primary-600 dark:text-primary-400">
                {prices.amount(displayPrice, amount => t('card.quickAdd.fromRupees', { amount: packPrice(amount, pack) }), price => t('product.bundle.from', { price: packPrice(price, pack) }))}
              </span>
              {mrp != null && mrp > displayPrice && (
                <span className="text-sm text-foreground-muted line-through">
                  {priceText(mrp)}
                </span>
              )}
              {mrpDiscountPct(mrp, displayPrice) > 0 && (
                <span className="ui-badge rounded-full bg-accent-500 px-2 py-0.5 text-xs font-semibold text-white">
                  {t('product.price.off', { percent: mrpDiscountPct(mrp, displayPrice) })}
                </span>
              )}
            </div>
          )}
          {displayPrice != null && announcesReduction(displayPrice, mrp, discountPct) && <PriorPriceNote prior={priorPrice} />}
          {inStock != null && (
            <div className="flex items-center gap-2 text-sm">
              <span
                className={`ui-badge inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium ${
                  inStock
                    ? 'bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300'
                    : 'bg-surface-secondary text-foreground-muted'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${inStock ? 'bg-green-500' : 'bg-foreground-muted'}`} />
                {inStock ? t('product.stock.inStock') : t('product.stock.outOfStock')}
              </span>
              {india && <span className="text-foreground-muted">{t('card.inclTaxesShort')}</span>}
              <TaxNote digital={isDigital} className="text-foreground-muted" />
            </div>
          )}
        </div>
      )}

      {loading && <div className="py-8 text-center text-sm text-foreground-muted">{t('card.quickAdd.loadingOptions')}</div>}

      {error && !loading && (
        <div className="py-6 text-center">
          <p className="text-sm text-foreground-muted mb-3">{t('card.quickAdd.loadFailed')}</p>
          <a
            href={localize(`/products/${slug}`)}
            onClick={onStop}
            className="text-sm font-medium text-accent-600 dark:text-accent-400 underline underline-offset-2"
          >
            {t('card.quickAdd.viewProduct')}
          </a>
        </div>
      )}

      {!loading && !error && (
        <>
          <div>
            <span className="block text-xs font-medium text-foreground-secondary mb-1.5">
              {t('product.options.select', {
                type:
                  selectedVariant?.variant_type ||
                  variants.find(v => v.variant_type)?.variant_type ||
                  t('product.options.variant'),
              })}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {variants.map(v => (
                <button
                  key={v.id}
                  type="button"
                  onClick={e => {
                    onStop(e)
                    setSelectedVariantId(v.id)
                  }}
                  className={`ui-btn px-3 py-1.5 min-h-control md:min-h-0 rounded-lg text-xs font-medium border transition-colors ${
                    selectedVariantId === v.id
                      ? 'bg-accent-500 text-white border-accent-500'
                      : v.stock_status !== 'Out of Stock'
                        ? 'bg-surface-elevated text-foreground-secondary border-border-secondary hover:border-accent-400'
                        : 'bg-surface-secondary text-foreground-muted border-dashed border-border-default'
                  }`}
                >
                  {v.stock_status === 'Out of Stock'
                    ? t('product.options.nameOutOfStock', { name: ownWayText(v.variant_name, locale) })
                    : <bdi>{v.variant_name}</bdi>}
                </button>
              ))}
            </div>
          </div>

          {subVariants.length > 0 && (
            <div>
              <span className="block text-xs font-medium text-foreground-secondary mb-1.5">
                {t('product.options.select', {
                  type: selectedVariant?.sub_variant_type || t('product.options.subVariant'),
                })}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {subVariants.map(sv => (
                  <button
                    key={sv.id}
                    type="button"
                    onClick={e => {
                      onStop(e)
                      setSelectedSubVariantId(sv.id)
                    }}
                    className={`ui-btn px-3 py-1.5 min-h-control md:min-h-0 rounded-lg text-xs font-medium border transition-colors ${
                      selectedSubVariantId === sv.id
                        ? 'bg-accent-500 text-white border-accent-500'
                        : sv.stock_status !== 'Out of Stock'
                          ? 'bg-surface-elevated text-foreground-secondary border-border-secondary hover:border-accent-400'
                          : 'bg-surface-secondary text-foreground-muted border-dashed border-border-default'
                    }`}
                  >
                    {sv.stock_status === 'Out of Stock'
                      ? t('product.options.nameOutOfStock', { name: ownWayText(sv.sub_variant_name, locale) })
                      : <bdi>{sv.sub_variant_name}</bdi>}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-xl font-bold text-primary-600 dark:text-primary-400">
              {priceText(sellingUnitPrice(effectivePrice, unitFactor))}
            </span>
            {showPerUnit && (
              <span className="text-xs text-foreground-secondary">
                / <UnitLabel label={effectiveUnitLabel} />
              </span>
            )}
            {baseUnitLabel && (
              <span className="text-xs text-foreground-muted">
                (1 <UnitLabel label={effectiveUnitLabel} /> = {prices.number(unitFactor, { maximumFractionDigits: 6 })}{' '}
                <UnitLabel label={baseUnitLabel} /> · {priceText(effectivePrice)} / <UnitLabel label={baseUnitLabel} />)
              </span>
            )}
          </div>

          {!isDigital && !cap.full && (
            <QuantityInput
              dimension={sellUnit?.dimension ?? 'count'}
              quantity={quantity}
              quantityRaw={quantityRaw}
              unitLabel={effectiveUnitLabel}
              unitKey={effectiveUnitKey}
              effectiveStock={pickerStock}
              qtyStep={qtyStep}
              qtyMin={cap.min}
              qtyMax={cap.max}
              onChange={(qty, raw) => {
                setQuantity(qty)
                setQuantityRaw(raw)
              }}
            />
          )}

          {!isDigital && <InCartQtyHint cap={cap} unitLabel={effectiveUnitLabel} />}

          <button
            type="button"
            onClick={e => {
              onStop(e)
              onConfirm()
            }}
            disabled={adding || (!isDigital && cap.full)}
            className="ui-btn w-full min-h-control md:min-h-0 bg-accent-500 hover:bg-accent-600 disabled:opacity-60 text-white text-sm font-semibold py-2.5 max-md:py-2 rounded-lg transition-colors"
          >
            {isDigital
              ? adding
                ? t('product.actions.processing')
                : t('product.actions.buyNow')
              : adding
                ? t('product.actions.adding')
                : cap.full
                  ? t('product.actions.maxInCart')
                  : t('card.addToCart')}
          </button>
        </>
      )}
    </div>
  )

  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogA11y(true, dialogRef, onClose)

  if (typeof document === 'undefined') return null

  const overlay = (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center"
      onClick={onStop}
      role="dialog"
      aria-modal="true"
      aria-label={isDigital ? t('product.sticky.quickBuy') : t('product.sticky.quickAdd')}
    >
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <motion.div
        initial={prefersReduced ? false : { y: '100%', opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
        onClick={onStop}
        className="relative w-full sm:w-[26rem] sm:max-w-[calc(100vw-2rem)] max-sm:max-h-[92dvh] max-sm:overflow-y-auto max-sm:overscroll-contain ui-raised bg-surface-elevated rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 pb-[calc(1.25rem+max(0.75rem,env(safe-area-inset-bottom)))] sm:pb-5"
      >
        <div className="w-10 h-1 bg-border-default rounded-full mx-auto mb-4 sm:hidden" />
        {body}
      </motion.div>
    </div>
  )

  return createPortal(overlay, document.body)
}
