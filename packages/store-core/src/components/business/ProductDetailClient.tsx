'use client'

import { useState, useCallback, useEffect, useMemo } from 'react'
import type { ProductAddon } from '@/lib/catalog/product-addons-shared'
import Link from 'next/link'
import ProductImageGallery from '@/components/visitor/ProductImageGallery'
import { ownerRibbon, type RibbonFields } from '@/lib/catalog/ribbon'
import ProductActions from '@/components/business/ProductActions'
import RequestQuoteButton from '@/components/business/RequestQuoteButton'
import RazorpayOffers from '@/components/visitor/RazorpayOffers'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { digitalActive } from '@/lib/catalog/digital'
import { applyDiscount, mrpDiscountPct, pickUnitPrice } from '@/lib/catalog/pricing'
import ProductWarningBadges from '@/components/shared/ProductWarningBadges'
import { round2 } from '@/lib/catalog/gst'
import { resolveReturnPolicy } from '@/lib/catalog/return-policy-rules'
import dynamic from 'next/dynamic'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { DocumentList } from '@/components/media/MediaItemView'
import { resolveMedia, type ProductMediaItem } from '@/lib/catalog/product-media-shared'

// Players and 3D load only when a product has such media.
const ProductMediaGallery = dynamic(() => import('@/components/media/ProductMediaGallery'), { ssr: false })

interface ProductImage {
  id: string
  image_url: string
  thumbnail_url: string
  is_primary: boolean
  display_order?: number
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
  mrp_ex_gst: number | null
  price_ex_gst: number | null
  stock_status: string
  pricing_type?: string
  unit?: string
  numeric_value?: number | null
  sub_variant_type?: string | null
  sell_unit_id?: string | null
  variant_images?: ProductImage[]
  sub_variants?: SubVariant[]
}

interface ProductDetailClientProps {
  product: RibbonFields & {
    id: string
    name: string
    sku: string
    slug: string
    description?: string | null
    base_price: number
    mrp?: number | null
    price_ex_gst?: number | null
    gst_percentage?: number | null
    stock_status: string
    has_variants: boolean
    variant_type?: string | null
    discount_pct?: number | null
    extra_delivery_days?: number | null
    handling_days?: number | null
    weight?: number | null
    dimensions?: string | null
    return_window_days?: number | null
    brands?: {
      id: string
      name: string
      slug: string
      return_allowed?: boolean
      return_window_days?: number
      replacement_allowed?: boolean
      replacement_window_days?: number
    } | null
    categories?: {
      id: string
      name: string
      slug: string
      return_allowed?: boolean
      return_window_days?: number
      replacement_allowed?: boolean
      replacement_window_days?: number
    } | null
    product_images: ProductImage[]
    product_variants: Variant[]
    media?: ProductMediaItem[]
    product_units?: Array<{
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
    }>
    sell_unit_id?: string | null
    // Identification & Compliance
    barcode?: string | null
    isbn?: string | null
    asin?: string | null
    brand_part_number?: string | null
    country_of_origin?: string | null
    // Physical Attributes
    color?: string | null
    color_hex?: string | null
    volume_ml?: number | null
    net_weight_grams?: number | null
    fragile?: boolean | null
    hazardous?: boolean | null
    flammable?: boolean | null
    // Certifications & Standards
    certifications?: string[] | null
    compliance_standard?: string | null
    safety_rating?: string | null
    warranty_months?: number | null
    warranty_type?: string | null
    // Condition & Lifecycle
    condition?: string | null
    // Age & Audience
    age_min?: number | null
    age_max?: number | null
    target_gender?: string | null
    target_audience?: string[] | null
    is_cod_allowed?: boolean | null
  }
  initialSkuParam?: string
  freeShippingThreshold?: number
}

interface PolicyProps {
  returnAllowed: boolean
  returnDays: number
  replacementAllowed: boolean
  replacementDays: number
  isCodAllowed?: boolean
  freeShippingThreshold?: number
}

const DeliveryInfo = ({
  returnAllowed,
  returnDays,
  replacementAllowed,
  replacementDays,
  isCodAllowed,
  freeShippingThreshold = 500,
}: PolicyProps) => {
  const t = useTranslations('business.product')
  const items = [
    {
      icon: (
        <svg
          className="w-7 h-7"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M9 17a2 2 0 11-4 0 2 2 0 014 0zM19 17a2 2 0 11-4 0 2 2 0 014 0z" />
          <path d="M13 16V5a1 1 0 00-1-1H4a1 1 0 00-1 1v11m10 0h-3M6 16H3m4-7h6l3 5" />
        </svg>
      ),
      label: t('delivery.freeTitle'),
      sub: t('delivery.freeSub', { amount: formatNumber(freeShippingThreshold) }),
      color: 'bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400',
      href: '/legal/shipping-policy',
    },
    {
      icon: (
        <svg
          className="w-7 h-7"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
        </svg>
      ),
      label: returnAllowed ? t('delivery.returnsTitle') : t('delivery.nonReturnableTitle'),
      sub: returnAllowed ? t('delivery.returnsSub', { days: returnDays }) : t('delivery.nonReturnableSub'),
      color: returnAllowed
        ? 'bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400'
        : 'bg-red-50 dark:bg-red-900/20 text-red-500 dark:text-red-400',
      href: '/legal/return-refund-policy',
    },
    {
      icon: (
        <svg
          className="w-7 h-7"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
        </svg>
      ),
      label: replacementAllowed ? t('delivery.replacementTitle') : t('delivery.nonReplaceableTitle'),
      sub: replacementAllowed ? t('delivery.replacementSub', { days: replacementDays }) : t('delivery.nonReplaceableSub'),
      color: replacementAllowed
        ? 'bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400'
        : 'bg-red-50 dark:bg-red-900/20 text-red-500 dark:text-red-400',
      href: '/legal/return-refund-policy',
    },
    {
      icon: (
        <svg
          className="w-7 h-7"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
        </svg>
      ),
      label: t('delivery.genuineTitle'),
      sub: t('delivery.genuineSub'),
      color: 'bg-purple-50 dark:bg-purple-900/20 text-purple-600 dark:text-purple-400',
      href: '/legal/warranty-policy',
    },
  ]

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 items-stretch">
        {items.map((item, i) => (
          <Link
            key={i}
            href={item.href}
            target="_blank"
            rel="noopener noreferrer"
            className="ui-card flex items-start gap-2.5 p-3 rounded-xl border border-border-default bg-surface hover:bg-surface-secondary hover:border-accent-300 transition-colors group h-full overflow-hidden"
          >
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${item.color}`}>
              {item.icon}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground leading-tight group-hover:text-accent-600 transition-colors">
                {item.label}
              </p>
              <p className="text-[11px] text-foreground-muted leading-snug mt-0.5">{item.sub}</p>
            </div>
          </Link>
        ))}
      </div>

      <Link
        href="/legal/faq"
        target="_blank"
        rel="noopener noreferrer"
        className="ui-card flex items-center gap-2.5 px-3 py-2.5 rounded-xl border border-border-default bg-surface hover:bg-surface-secondary hover:border-accent-300 transition-colors group"
      >
        <svg
          className="w-4 h-4 text-green-600 shrink-0"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
          />
        </svg>
        <span className="text-[11px] font-medium text-foreground-muted group-hover:text-accent-600 transition-colors w-10 leading-tight shrink-0">
          {t('payment.secure')}
        </span>
        <div className="flex items-center gap-1 flex-wrap ml-2">
          {/* i18n-keys: business.product.payment.* */}
          {['upi', 'cards', 'netBanking', 'wallets'].map(m => (
            <span
              key={m}
              className="ui-badge text-[9px] font-semibold text-foreground-secondary bg-surface-secondary border border-border-default px-1 py-0.5 rounded whitespace-nowrap"
            >
              {t(`payment.${m}`)}
            </span>
          ))}
          {isCodAllowed && (
            <span className="ui-badge text-[9px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 px-1 py-0.5 rounded whitespace-nowrap">
              {t('payment.cashOnDelivery')}
            </span>
          )}
        </div>
      </Link>
    </div>
  )
}

export default function ProductDetailClient({
  product,
  initialSkuParam,
  freeShippingThreshold = 500,
}: ProductDetailClientProps) {
  const t = useTranslations('business.product')
  const [variantImages, setVariantImages] = useState<ProductImage[] | undefined>(undefined)
  const media = useMemo(() => product.media ?? [], [product.media])
  const asImage = (m: ProductMediaItem) => ({
    id: m.id,
    image_url: m.url,
    thumbnail_url: m.thumbnail_url || m.url,
    is_primary: m.is_primary,
    blurhash: m.metadata?.blurhash ?? null,
  })
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null)
  const [selectedSubVariantId, setSelectedSubVariantId] = useState<string | null>(null)
  // Media follows the selection: sub-variant → variant → product, per kind.
  const mediaImages = useMemo(() => resolveMedia(media, {}).filter(m => m.kind === 'image').map(asImage), [media])
  const selected = useMemo(
    () => resolveMedia(media, { variantId: selectedVariantId, subVariantId: selectedSubVariantId }),
    [media, selectedVariantId, selectedSubVariantId]
  )
  const selImageKey = selected.filter(m => m.kind === 'image').map(m => m.id).join(',')
  const selImages = useMemo(
    () => (selectedVariantId && selImageKey !== mediaImages.map(i => i.id).join(',') ? selected.filter(m => m.kind === 'image').map(asImage) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selImageKey]
  )
  const extras = selected.filter(m => m.kind !== 'image' && m.kind !== 'document')
  const docs = selected.filter(m => m.kind === 'document')
  const [selectedUnit, setSelectedUnit] = useState<{
    key: string
    label: string | null
    min: number
    max: number | null
    step: number
    factor: number
    dimension: string
  }>({ key: 'Nos', label: null, min: 1, max: null, step: 1, factor: 1, dimension: 'count' })
  const { user } = useAuth()
  const { showToast } = useToast()
  const gstEnabled = useStoreConfig().flags.gstEnabled
  const isDigital = digitalActive(
    useStoreConfig().flags.digitalProductsEnabled,
    (product as { is_digital?: boolean }).is_digital ?? false
  )

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [product.slug])

  useEffect(() => {
    fetch(`/api/products/${product.id}/view`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Auth-Portal': 'business' },
    }).catch(() => {})
  }, [product.id])

  const hasVariants = product.has_variants && product.product_variants?.length > 0
  const baseDisplayPrice = pickUnitPrice({ inclusive: product.base_price, exGst: product.price_ex_gst }, gstEnabled)
  const gstRatePdp = product.gst_percentage ? Number(product.gst_percentage) : 0
  const rawMrp = product.mrp ? Number(product.mrp) : null
  const mrp = !gstEnabled && rawMrp != null && gstRatePdp > 0 ? round2(rawMrp / (1 + gstRatePdp / 100)) : rawMrp

  // Apply per-category business discount
  const categoryId = product.categories?.id
  const businessDiscountPct =
    user?.isBusiness && user.approvalStatus === 'approved' && categoryId
      ? (user.businessDiscountMap?.[categoryId] ?? 0)
      : 0
  const displayPrice = businessDiscountPct > 0 ? applyDiscount(baseDisplayPrice, businessDiscountPct) : baseDisplayPrice

  const mrpDiscount = mrp && mrp > displayPrice ? mrpDiscountPct(mrp, displayPrice) : 0

  // Same rule as order-time returns (lib/catalog/return-policy.ts).
  const resolved = resolveReturnPolicy({
    productReturnWindowDays: product.return_window_days,
    brand: product.brands,
    category: product.categories,
  })
  const returnAllowed = resolved.return_allowed
  const returnDays = returnAllowed ? resolved.return_window_days : 0
  const replacementAllowed = resolved.replacement_allowed
  const replacementDays = replacementAllowed ? resolved.replacement_window_days : 0
  const policy: PolicyProps = {
    returnAllowed,
    returnDays,
    replacementAllowed,
    replacementDays,
    isCodAllowed: product.is_cod_allowed ?? false,
    freeShippingThreshold,
  }

  const handleShare = useCallback(async () => {
    const url = window.location.href
    const shareData = { title: product.name, text: t('shareText', { name: product.name }), url }
    if (navigator.share) {
      try {
        await navigator.share(shareData)
      } catch {}
    } else {
      await navigator.clipboard.writeText(url)
      showToast(t('linkCopied'), 'success')
    }
  }, [product.name, t])

  const handleVariantChange = (variant: Variant | null) => {
    if (variant?.variant_images && variant.variant_images.length > 0) {
      setVariantImages(variant.variant_images)
    } else {
      setVariantImages(undefined)
    }
  }

  return (
    <>
      {/* Image column — order-1 on mobile, natural on desktop */}
      <div className="order-1 lg:order-none">
        <div className="relative rounded-xl">
          <ProductImageGallery
            images={mediaImages.length > 0 ? mediaImages : product.product_images || []}
            productName={product.name}
            variantImages={mediaImages.length > 0 ? selImages : variantImages}
            discountPct={
              businessDiscountPct > 0 ? null : product.discount_pct != null ? Number(product.discount_pct) : null
            }
            ribbonLabel={businessDiscountPct > 0 ? t('businessOffer') : undefined}
            ribbon={ownerRibbon(product)}
          />
        </div>

        {extras.length > 0 && (
          <div className="mt-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('extrasTitle')}</p>
            <ProductMediaGallery items={extras} ar aspect="aspect-video" />
          </div>
        )}
        {docs.length > 0 && (
          <div className="mt-4">
            <DocumentList items={docs} title={t('documentsTitle')} />
          </div>
        )}
        <div className="hidden lg:block mt-4">{!isDigital && <DeliveryInfo {...policy} />}</div>
      </div>

      {/* Product info column — order-2 on mobile, natural on desktop */}
      <div className="order-2 lg:order-none lg:pl-4 min-w-0">
        <div className="flex items-start justify-between gap-3 mb-4">
          <h1 className="ui-heading text-2xl sm:text-3xl font-bold text-foreground flex-1 min-w-0">{product.name}</h1>
          <div className="flex items-center gap-2 shrink-0 mt-1">
            <button
              onClick={handleShare}
              aria-label={t('share')}
              className="ui-btn w-10 h-10 rounded-full border border-border-secondary bg-surface-elevated hover:bg-surface-secondary flex items-center justify-center text-foreground-secondary hover:text-accent-500 transition-colors"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z"
                />
              </svg>
            </button>
          </div>
        </div>

        <ProductWarningBadges fragile={product.fragile} hazardous={product.hazardous} flammable={product.flammable} />

        <ProductActions
          productId={product.id}
          productName={product.name}
          sku={product.sku}
          stockStatus={product.stock_status}
          basePrice={displayPrice}
          basePriceExGst={product.price_ex_gst ?? null}
          salePrice={null}
          mrp={rawMrp}
          gstPercentage={product.gst_percentage ? Number(product.gst_percentage) : null}
          variants={hasVariants ? product.product_variants : []}
          variantType={product.variant_type || t('variantFallback')}
          initialSkuParam={initialSkuParam}
          extraDeliveryDays={Number(product.extra_delivery_days ?? 0)}
          // Bulk orders take the product's lead time when it is longer than normal handling.
          handlingDays={Math.max(Number(product.handling_days ?? 2), Number((product as { lead_time_days?: number | null }).lead_time_days ?? 0))}
          moq={(product as { moq?: number | null }).moq ?? null}
          isCodAllowed={product.is_cod_allowed ?? false}
          addons={(product as { addons?: ProductAddon[] }).addons}
          onVariantChange={handleVariantChange}
          onSelectionChange={(vId, svId) => {
            setSelectedVariantId(vId)
            setSelectedSubVariantId(svId)
          }}
          onUnitChange={(key, label, meta) => setSelectedUnit({ key, label, ...meta })}
          categoryId={categoryId ?? null}
          productUnits={product.product_units ?? []}
          sellUnitId={product.sell_unit_id ?? null}
          digital={isDigital}
          isSubscription={(product as { is_subscription?: boolean }).is_subscription ?? false}
          subscriptionIntervals={
            (product as { subscription_intervals?: string[] | null }).subscription_intervals ?? null
          }
        />

        {(() => {
          const primaryImage = product.product_images?.find(img => img.is_primary) || product.product_images?.[0]
          const overallStockQty = hasVariants
            ? (product.product_variants?.reduce(
                (sum: number, v: any) => sum + (v.stock_status !== 'Out of Stock' ? 1 : 0),
                0
              ) ?? 0)
            : product.stock_status !== 'Out of Stock'
              ? 1
              : 0
          return (
            <RequestQuoteButton
              items={[
                {
                  productId: product.id,
                  variantId: selectedVariantId || undefined,
                  subVariantId: selectedSubVariantId || undefined,
                  description: product.name,
                  quantity: 1,
                  unit: selectedUnit.key,
                  unitMin: selectedUnit.min,
                  unitMax: selectedUnit.max ?? undefined,
                  unitStep: selectedUnit.step,
                  unitFactor: selectedUnit.factor,
                  unitDimension: selectedUnit.dimension,
                  currentPrice: hasVariants ? null : displayPrice,
                  imageUrl: primaryImage?.image_url ?? null,
                  brandName: product.brands?.name ?? null,
                  categoryName: product.categories?.name ?? null,
                  sku: hasVariants ? null : product.sku || null,
                  stockStatus: hasVariants ? null : overallStockQty > 0 ? 'in' : 'out',
                  variants: hasVariants ? product.product_variants : undefined,
                  businessDiscountPct: businessDiscountPct > 0 ? businessDiscountPct : undefined,
                },
              ]}
              className="ui-btn mt-3 w-full flex items-center justify-center gap-2 px-6 py-3 rounded-lg border-2 border-accent-500 text-accent-600 dark:text-accent-400 font-semibold text-sm hover:bg-accent-50 dark:hover:bg-accent-900/20 transition-colors disabled:opacity-60"
              unitMeta={selectedUnit}
              productUnits={product.product_units ?? []}
            />
          )
        })()}

        <RazorpayOffers />

        {/* Product Specifications — rendered in page.tsx Specifications card */}
      </div>

      <div className="order-3 lg:hidden">{!isDigital && <DeliveryInfo {...policy} />}</div>
    </>
  )
}
