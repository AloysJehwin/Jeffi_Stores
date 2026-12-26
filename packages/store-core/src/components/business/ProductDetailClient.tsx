'use client'

import { useState, useCallback, useEffect, useMemo } from 'react'
import type { ProductAddon } from '@/lib/catalog/product-addons-shared'
import Link from 'next/link'
import { ArrowLeftRight, Lock, RefreshCw, Share2, ShieldCheck, Truck } from 'lucide-react'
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
import { isEuropeanStore } from '@/lib/legals/europe'
import dynamic from 'next/dynamic'
import { useTranslations } from 'next-intl'
import { useStoreCurrency } from '@/components/business/store-money'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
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
  /** false: the store charges no delivery at all. */
  deliveryChargesEnabled?: boolean
}

interface PolicyProps {
  returnAllowed: boolean
  returnDays: number
  replacementAllowed: boolean
  replacementDays: number
  isCodAllowed?: boolean
  freeShippingThreshold?: number
  deliveryChargesEnabled?: boolean
}

const DeliveryInfo = ({
  returnAllowed,
  returnDays,
  replacementAllowed,
  replacementDays,
  isCodAllowed,
  freeShippingThreshold = 500,
  deliveryChargesEnabled = true,
}: PolicyProps) => {
  const t = useTranslations('business.product')
  const { loose } = useStoreCurrency()
  // UPI, net banking and wallets are India's; abroad the strip keeps only "secure payment".
  const isIndia = useStoreIsIndia()
  const europe = isEuropeanStore(useStoreConfig().region?.country)
  // The business host has no /legal pages; they live on the store's storefront.
  const legal = `${useStoreConfig().storefrontOrigin ?? ''}/legal`
  // Same rule as checkout: no charges at all → free on every order; a threshold of 0 → no free-delivery offer.
  const freeSub = !deliveryChargesEnabled
    ? t('delivery.freeAllSub')
    : freeShippingThreshold > 0
      ? t('delivery.freeSub', { amount: loose(freeShippingThreshold) })
      : null
  const items = [
    ...(freeSub
      ? [
          {
            icon: <Truck className="w-6 h-6 sm:w-7 sm:h-7" strokeWidth={1.5} />,
            label: t('delivery.freeTitle'),
            sub: freeSub,
            color: 'bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400',
            href: `${legal}/shipping-policy`,
          },
        ]
      : []),
    {
      icon: (
        <RefreshCw className="w-6 h-6 sm:w-7 sm:h-7" strokeWidth={1.5} />
      ),
      label: returnAllowed ? t('delivery.returnsTitle') : t('delivery.nonReturnableTitle'),
      sub: returnAllowed ? t('delivery.returnsSub', { days: returnDays }) : t('delivery.nonReturnableSub'),
      color: returnAllowed
        ? 'bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400'
        : 'bg-red-50 dark:bg-red-900/20 text-red-500 dark:text-red-400',
      href: `${legal}/return-refund-policy`,
    },
    {
      icon: (
        <ArrowLeftRight className="w-6 h-6 sm:w-7 sm:h-7" strokeWidth={1.5} />
      ),
      label: replacementAllowed ? t('delivery.replacementTitle') : t('delivery.nonReplaceableTitle'),
      sub: replacementAllowed ? t('delivery.replacementSub', { days: replacementDays }) : t('delivery.nonReplaceableSub'),
      color: replacementAllowed
        ? 'bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400'
        : 'bg-red-50 dark:bg-red-900/20 text-red-500 dark:text-red-400',
      href: `${legal}/return-refund-policy`,
    },
    {
      icon: (
        <ShieldCheck className="w-6 h-6 sm:w-7 sm:h-7" strokeWidth={1.5} />
      ),
      label: t('delivery.genuineTitle'),
      sub: t('delivery.genuineSub'),
      color: 'bg-purple-50 dark:bg-purple-900/20 text-purple-600 dark:text-purple-400',
      href: `${legal}/warranty-policy`,
    },
  ]
  // In Europe nothing is promised that nobody has set, as on the storefront: no number of days for faulty goods and no
  // "100% Genuine". The odd last tile takes the row.
  const tiles = europe
    ? [
        ...items.slice(0, -2),
        {
          ...items[items.length - 2],
          label: t('delivery.faultyTitle'),
          sub: t('delivery.faultySub'),
          color: 'bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400',
        },
      ]
    : items

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 items-stretch">
        {tiles.map((item, i) => (
          <Link
            key={i}
            href={item.href}
            target="_blank"
            rel="noopener noreferrer"
            className={`ui-card flex flex-col sm:flex-row items-start gap-2 sm:gap-2.5 p-2.5 sm:p-3 rounded-xl border border-border-default bg-surface hover:bg-surface-secondary hover:border-accent-300 transition-colors group h-full overflow-hidden${europe && tiles.length % 2 && i === tiles.length - 1 ? ' col-span-2' : ''}`}
          >
            <div className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${item.color}`}>
              {item.icon}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground leading-tight break-words group-hover:text-accent-600 transition-colors">
                {item.label}
              </p>
              <p className="text-[11px] text-foreground-muted leading-snug mt-0.5 break-words">{item.sub}</p>
            </div>
          </Link>
        ))}
      </div>

      <Link
        href={`${legal}/faq`}
        target="_blank"
        rel="noopener noreferrer"
        className="ui-card flex flex-wrap items-center gap-x-2.5 gap-y-1.5 px-3 py-2.5 max-md:min-h-control rounded-xl border border-border-default bg-surface hover:bg-surface-secondary hover:border-accent-300 transition-colors group"
      >
        <Lock className="w-4 h-4 text-green-600 shrink-0" />
        <span className="text-[11px] font-medium text-foreground-muted group-hover:text-accent-600 transition-colors leading-tight">
          {t('payment.secure')}
        </span>
        <div className="flex items-center gap-1 flex-wrap">
          {/* i18n-keys: business.product.payment.* */}
          {isIndia && ['upi', 'cards', 'netBanking', 'wallets'].map(m => (
            <span
              key={m}
              className="ui-badge text-[10px] font-semibold text-foreground-secondary bg-surface-secondary border border-border-default px-1 py-0.5 rounded whitespace-nowrap"
            >
              {t(`payment.${m}`)}
            </span>
          ))}
          {isCodAllowed && (
            <span className="ui-badge text-[10px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 px-1 py-0.5 rounded whitespace-nowrap">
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
  deliveryChargesEnabled = true,
}: ProductDetailClientProps) {
  const t = useTranslations('business.product')
  // Razorpay's bank offers are Indian: abroad neither the strip nor its request runs.
  const isIndia = useStoreIsIndia()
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
  const [quoteQty, setQuoteQty] = useState(1)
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
    isCodAllowed: isIndia && (product.is_cod_allowed ?? false),
    freeShippingThreshold,
    deliveryChargesEnabled,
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
      <div className="order-2 lg:order-none lg:ps-4 min-w-0">
        <div className="flex items-start justify-between gap-3 mb-4">
          <h1 className="ui-heading text-2xl sm:text-3xl font-bold text-foreground flex-1 min-w-0 [overflow-wrap:anywhere]">{product.name}</h1>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleShare}
              aria-label={t('share')}
              className="ui-btn w-11 max-md:w-control h-11 max-md:h-control max-md:-mt-1 rounded-full border border-border-secondary bg-surface-elevated hover:bg-surface-secondary flex items-center justify-center text-foreground-secondary hover:text-accent-500 transition-colors"
            >
              <Share2 className="w-5 h-5" />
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
          isCodAllowed={isIndia && (product.is_cod_allowed ?? false)}
          addons={(product as { addons?: ProductAddon[] }).addons}
          onVariantChange={handleVariantChange}
          onSelectionChange={(vId, svId) => {
            setSelectedVariantId(vId)
            setSelectedSubVariantId(svId)
          }}
          onUnitChange={(key, label, meta) => setSelectedUnit({ key, label, ...meta })}
          onQuantityChange={setQuoteQty}
          categoryId={categoryId ?? null}
          productUnits={product.product_units ?? []}
          digital={isDigital}
          delivered={!(product as { is_digital?: boolean }).is_digital}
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
                  quantity: quoteQty,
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
              className="ui-btn mt-3 w-full flex items-center justify-center gap-2 px-6 py-3 max-md:min-h-control max-md:py-1.5 rounded-lg border-2 border-accent-500 text-accent-600 dark:text-accent-400 font-semibold text-sm hover:bg-accent-50 dark:hover:bg-accent-900/20 transition-colors disabled:opacity-60"
              unitMeta={selectedUnit}
              productUnits={product.product_units ?? []}
            />
          )
        })()}

        {isIndia && <RazorpayOffers />}

        {/* Product Specifications — rendered in page.tsx Specifications card */}
      </div>

      <div className="order-3 lg:hidden">{!isDigital && <DeliveryInfo {...policy} />}</div>
    </>
  )
}
