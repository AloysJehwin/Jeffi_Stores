'use client'

import { useState, useRef, useEffect } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate } from '@jeffi/i18n'
import Link from '@/components/i18n/LocaleLink'
import { useLocaleRouter } from '@/components/i18n/LocaleRouting'
import ImgWithSkeleton from '@/components/ui/ImgWithSkeleton'
import { backdropImg, onImgError } from '@/lib/shared/image-url'
import { useAuth } from '@/contexts/AuthContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { resolveEdd } from '@/lib/shipping/edd-cache'
import ProductWarningBadges from '@/components/shared/ProductWarningBadges'
import { digitalActive } from '@/lib/catalog/digital'
import QuickAddButton from '@/components/visitor/QuickAddButton'
import { useProductLikeShare } from '@/components/visitor/useProductLikeShare'
import { applyDiscount, mrpDiscountPct } from '@/lib/catalog/pricing'
import PriorPriceNote from '@/components/shared/PriorPrice'
import { announcesReduction, type ShownPrior } from '@/lib/catalog/prior-price-shared'
import { bp } from '@/lib/shared/business-path'
import { ribbonPillCls } from '@/components/shared/ribbon-styles'
import type { Ribbon } from '@/lib/catalog/ribbon'
import { useShopperPrices } from './useShopperPrices'
import { TaxNote } from '@/components/shared/CheckoutTax'
import type { SoldPack } from '@jeffi/api-contracts/src/sold-as'
import PackNote, { useCardPrice } from './PackNote'

interface ProductCardProps {
  id: string
  name: string
  slug: string
  hasVariants: boolean
  displayPrice: number
  /** The pack displayPrice is for, where only packs can be bought. */
  pack?: SoldPack | null
  mrp: number | null
  mrpDiscount: number
  /** Rule 4(13) prior price, shown with any reduction. */
  priorPrice?: ShownPrior | null
  effectiveStock: number
  primaryImage?: { image_url: string; thumbnail_url?: string; blurhash?: string | null } | null
  brandName?: string | null
  categoryName?: string | null
  categoryId?: string | null
  discountPct?: number
  extraDeliveryDays?: number
  handlingDays?: number
  fragile?: boolean | null
  hazardous?: boolean | null
  flammable?: boolean | null
  badge?: string | null
  /** The owner's ribbon (ownerRibbon): replaces the offer pill; null hides it; undefined keeps it. */
  ribbon?: Ribbon | null
  isDigital?: boolean
  portal?: 'storefront' | 'business'
  /** The image box's width / height, in place of 5:3. */
  imageAspect?: number | null
  /** One of a long list: images load lazily and the link prefetches on hover/focus instead of on sight. */
  deferred?: boolean
}

// Two columns on phones, two or three beside the filters on wider screens.
const CARD_SIZES = '(min-width: 1280px) 30vw, (min-width: 768px) 40vw, 50vw'
// Phones: tall enough that the corner buttons' hit areas stay apart, whatever the aspect. The set width matters:
// an auto one is worked out from the minimum height and runs past a narrow card.
const IMAGE_BOX = 'ui-media w-full border-2 border-border-default overflow-hidden rounded-lg max-sm:min-h-24'
// On the narrowest phones a step smaller, to end before the heart button.
const BADGE = 'px-2 max-[389px]:px-1 py-0.5 rounded-full text-xs max-[389px]:text-[11px] font-semibold'
// Buttons over the picture: 32px faces 12px apart, so their 44px hit areas don't overlap (phone-controls: keep).
const CORNER_BTN = 'ui-btn hit-44 relative w-8 h-8 rounded-full bg-surface-elevated border border-border-default shadow-sm flex items-center justify-center text-foreground-muted transition-all hover:scale-110 active:scale-95'

export default function ProductCard({
  id,
  name,
  slug,
  hasVariants,
  displayPrice,
  pack,
  mrp,
  mrpDiscount,
  priorPrice,
  effectiveStock,
  primaryImage,
  brandName,
  categoryName,
  categoryId,
  discountPct = 0,
  extraDeliveryDays = 0,
  handlingDays = 2,
  fragile,
  hazardous,
  flammable,
  badge,
  ribbon,
  isDigital = false,
  portal = 'storefront',
  imageAspect,
  deferred = false,
}: ProductCardProps) {
  const router = useLocaleRouter()
  const t = useTranslations('storefront')
  const locale = useLocale()
  const prices = useShopperPrices()
  const cardPrice = useCardPrice()
  const { user } = useAuth()
  const { gstEnabled, digitalProductsEnabled } = useStoreConfig().flags
  const digital = digitalActive(digitalProductsEnabled, isDigital)
  const inStock = digital || effectiveStock > 0
  const [quickAddSignal, setQuickAddSignal] = useState(0)
  const [edd, setEdd] = useState<string | null>(null)

  const isBusiness = portal === 'business'
  const productHref = isBusiness ? bp(`/business/products/${slug}`) : `/products/${slug}`

  const bizDiscountPct = isBusiness && categoryId ? (user?.businessDiscountMap?.[categoryId] ?? 0) : 0
  const businessPrice = bizDiscountPct > 0 ? applyDiscount(displayPrice, bizDiscountPct) : null
  const shownPrice = businessPrice ?? displayPrice
  const shownMrpDiscount = businessPrice && mrp && mrp > 0 ? mrpDiscountPct(mrp, businessPrice) : mrpDiscount

  useEffect(() => {
    if (digital) return
    resolveEdd(!!user, handlingDays, extraDeliveryDays, isBusiness ? 'business' : undefined).then(v => {
      if (v) setEdd(v)
    })
  }, [digital, user, handlingDays, extraDeliveryDays, isBusiness])

  // Touch long-press opens quick add. Pointer events, since React's touchstart is passive and can't preventDefault.
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressFired = useRef(false)
  const suppressClickUntil = useRef(0)
  const pressStart = useRef<{ x: number; y: number } | null>(null)

  // Events from the portalled quick-add popup bubble here through React; only the card's own DOM counts.
  const fromCard = (e: React.SyntheticEvent) => e.currentTarget.contains(e.target as Node)

  function startLongPress(e: React.PointerEvent) {
    if (e.pointerType !== 'touch' || !fromCard(e)) return
    longPressFired.current = false
    pressStart.current = { x: e.clientX, y: e.clientY }
    cancelLongPress()
    longPressTimer.current = setTimeout(() => {
      longPressFired.current = true
      setQuickAddSignal(n => n + 1)
    }, 450)
  }

  function cancelLongPress() {
    if (longPressTimer.current) clearTimeout(longPressTimer.current)
    longPressTimer.current = null
  }

  // The click that may follow a fired long-press lands wherever the finger lifts (often the popup's backdrop).
  function endLongPress() {
    cancelLongPress()
    if (longPressFired.current) {
      longPressFired.current = false
      suppressClickUntil.current = Date.now() + 400
    }
  }

  function moveLongPress(e: React.PointerEvent) {
    const start = pressStart.current
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) cancelLongPress()
  }

  const { isInWishlist, wishlistLoading, handleWishlist, handleShare } = useProductLikeShare({
    id,
    slug,
    name,
    href: productHref,
  })

  const wishlistIcon = (
    <svg
      className={`w-3.5 h-3.5 transition-transform duration-300 ${isInWishlist ? 'animate-heart-pulse' : ''}`}
      fill={isInWishlist ? 'currentColor' : 'none'}
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
      style={{ color: isInWishlist ? '#ef4444' : undefined }} aria-hidden="true">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
      />
    </svg>
  )

  const eddLabel =
    edd && !digital && inStock
      ? formatDate(`${edd}T12:00:00Z`, locale, { day: 'numeric', month: 'short' }, 'UTC')
      : null

  return (
    <div
      className="group h-full"
      onPointerDown={startLongPress}
      onPointerUp={endLongPress}
      onPointerCancel={endLongPress}
      onPointerMove={moveLongPress}
      onContextMenu={e => {
        if (fromCard(e)) e.preventDefault()
      }}
      onClickCapture={e => {
        if (Date.now() < suppressClickUntil.current) {
          suppressClickUntil.current = 0
          e.preventDefault()
          e.stopPropagation()
        }
      }}
    >
      {/* Phones mirror the app's card (mobile-service ProductCard): 20px radius, soft shadow, border only in dark. */}
      <div
        className="ui-card relative bg-surface-elevated rounded-[20px] sm:rounded-lg shadow sm:shadow-sm border border-transparent dark:border-border-default sm:border-border-default overflow-hidden transition-all duration-300 ease-out max-sm:active:scale-[0.98] hover:shadow-xl hover:-translate-y-1 hover:border-accent-300 dark:hover:border-accent-500 h-full flex flex-col"
        style={{ WebkitTouchCallout: 'none', userSelect: 'none' } as React.CSSProperties}
      >
        {/* Image, with the card's buttons over it so the title gets the card's full width. */}
        <div className="relative mx-3 mt-3">
          <div
            className={imageAspect ? `relative ${IMAGE_BOX}` : `relative aspect-[5/3] ${IMAGE_BOX}`}
            style={imageAspect ? { aspectRatio: imageAspect } : undefined}
          >
            {primaryImage ? (
              <>
                <img
                  {...backdropImg(primaryImage.image_url)}
                  loading={deferred ? 'lazy' : undefined}
                  onError={onImgError}
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 w-full h-full object-cover scale-110 blur-xl opacity-60 transition-opacity duration-300 group-hover:opacity-80"
                />
                <div className="relative w-full h-full">
                  <ImgWithSkeleton
                    src={primaryImage.image_url}
                    alt={name}
                    blurhash={primaryImage.blurhash}
                    sizes={CARD_SIZES}
                    loading={deferred ? 'lazy' : undefined}
                    className="w-full h-full object-contain transition-transform duration-500 ease-out group-hover:scale-105"
                  />
                </div>
              </>
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <svg className="w-20 h-20 text-foreground-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1}
                    d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                  />
                </svg>
              </div>
            )}

            {((ribbon === undefined ? bizDiscountPct > 0 || shownMrpDiscount > 0 || discountPct > 0 : !!ribbon) || badge || digital) && (
              <div className="absolute top-2 start-2 max-[389px]:left-1 flex flex-col items-start gap-1">
                {/* The owner's ribbon replaces the offer label. A business offer is the only automatic one; SALE only when no % pill says it already. */}
                {ribbon !== undefined ? (
                  ribbon && <div className={`${ribbonPillCls(ribbon)} ${BADGE}`}>{ribbon.text}</div>
                ) : bizDiscountPct > 0 ? (
                  <div className={`ui-badge bg-gradient-to-r from-rose-600 to-orange-700 text-white ${BADGE}`}>
                    {t('card.businessOffer')}
                  </div>
                ) : shownMrpDiscount > 0 ? (
                  <div className={`ui-badge bg-accent-500 dark:bg-accent-600 text-white ${BADGE}`}>
                    {t('product.price.off', { percent: shownMrpDiscount })}
                  </div>
                ) : (
                  discountPct > 0 && (
                    <div className={`ui-badge bg-gradient-to-r from-rose-600 to-orange-700 text-white ${BADGE}`}>
                      {t('card.sale')}
                    </div>
                  )
                )}
                {digital && (
                  <div className={`ui-badge bg-violet-600 text-white ${BADGE}`}>{t('card.digital')}</div>
                )}
                {badge && (
                  <div className={`ui-badge bg-primary-500 dark:bg-primary-600 text-white ${BADGE}`}>
                    {badge}
                  </div>
                )}
              </div>
            )}

            <div className="absolute bottom-2 start-2 flex flex-col gap-0.5">
              <ProductWarningBadges fragile={fragile} hazardous={hazardous} flammable={flammable} size="xs" />
            </div>
          </div>
          <div className="absolute top-2 end-2 z-10 flex items-center gap-3">
            {!isBusiness && (
              <button
                onClick={handleWishlist}
                disabled={wishlistLoading}
                aria-label={isInWishlist ? t('product.wishlist.remove') : t('product.wishlist.add')}
                className={`${CORNER_BTN} hover:text-red-500 hover:border-red-300 disabled:opacity-60`}
              >
                {wishlistIcon}
              </button>
            )}
            <button
              onClick={handleShare}
              aria-label={t('share.product')}
              className={`${CORNER_BTN} max-sm:hidden hover:text-accent-500 hover:border-accent-400`}
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z"
                />
              </svg>
            </button>
          </div>
          <div className="absolute bottom-2 end-2 z-10">
            <QuickAddButton
              productId={id}
              productName={name}
              slug={slug}
              hasVariants={hasVariants}
              inStock={inStock}
              imageUrl={primaryImage?.thumbnail_url || primaryImage?.image_url || null}
              brandName={brandName}
              categoryName={categoryName}
              displayPrice={shownPrice}
              pack={pack}
              mrp={mrp}
              discountPct={bizDiscountPct > 0 ? shownMrpDiscount : (discountPct ?? mrpDiscount)}
              priorPrice={isBusiness ? undefined : priorPrice}
              openSignal={quickAddSignal}
              isDigital={digital}
              portal={portal}
            />
          </div>
        </div>

        {/* Info */}
        <div className="p-2.5 sm:p-5 flex flex-col flex-grow">
          <h3 className="ui-heading font-semibold text-sm sm:text-base text-foreground mb-2 sm:mb-3 group-hover:text-accent-600 transition-colors line-clamp-2 min-h-[2.5rem] sm:min-h-[3rem]">
            {/* Stretched link: the whole card opens the product; the buttons sit above it. */}
            <Link
              href={productHref}
              prefetch={deferred ? false : undefined}
              onPointerEnter={deferred ? () => router.prefetch(productHref) : undefined}
              onFocus={deferred ? () => router.prefetch(productHref) : undefined}
              className="ui-card-link after:absolute after:inset-0 after:rounded-[20px] sm:after:rounded-lg after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-accent-500"
            >
              {name}
            </Link>
          </h3>
          <div className="text-xs text-foreground-muted mb-2 sm:mb-3 space-y-0.5">
            {brandName && (
              <div className="truncate">{t('card.brand', { name: brandName })}</div>
            )}
            {categoryName && <div className="truncate">{t('card.category', { name: categoryName })}</div>}
          </div>
          <div className="mt-auto">
            <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-2 mb-0.5 sm:mb-1">
              <span className="text-base sm:text-xl font-bold text-primary-600 dark:text-primary-400 leading-tight">
                {cardPrice(prices.money(Number(shownPrice)), { hasVariants, pack })}
              </span>
              {businessPrice ? (
                <span className="text-xs sm:text-sm text-foreground-muted line-through leading-tight">
                  {prices.money(Number(displayPrice))}
                </span>
              ) : mrp && mrp > Number(displayPrice) ? (
                <span className="text-xs sm:text-sm text-foreground-muted line-through leading-tight">
                  {prices.money(mrp)}
                </span>
              ) : null}
            </div>
            <PackNote pack={pack} className="mb-0.5" />
            {!isBusiness && announcesReduction(displayPrice, mrp, discountPct) && (
              <PriorPriceNote compact prior={priorPrice} className="mb-0.5" />
            )}
            {businessPrice && (
              <p className="text-[10px] text-accent-600 dark:text-accent-400 font-medium mb-0.5">{t('card.businessPrice')}</p>
            )}
            {gstEnabled && (
              <p className="text-[11px] sm:text-[10px] text-foreground-muted mb-2 sm:mb-3">{t('product.price.inclTaxes')}</p>
            )}
            <TaxNote plain digital={isDigital} className="text-[11px] sm:text-[10px] text-foreground-muted mb-2 sm:mb-3" />
            {/* Wraps: "Instant access" (digital) plus View Details overflow a narrow card on one line. */}
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 mt-1 sm:mt-0">
              <span className={`text-xs font-medium whitespace-nowrap ${inStock ? 'text-green-700 dark:text-green-400' : 'text-red-600'}`}>
                {digital ? t('card.instantAccess') : inStock ? t('product.stock.inStock') : t('product.stock.outOfStock')}
              </span>
              <span className="text-accent-500 group-hover:text-accent-600 font-semibold text-xs sm:text-sm whitespace-nowrap transition-all group-hover:translate-x-1 rtl:group-hover:-translate-x-1">
                {t('card.viewDetails')} <span aria-hidden="true" className="inline-block rtl:-scale-x-100">&#x2192;</span>
              </span>
            </div>
            {eddLabel && (
              <p className="text-[11px] sm:text-[10px] text-foreground-muted mt-0.5">
                {t.rich('product.delivery.deliverBy', {
                  date: eddLabel,
                  b: chunks => <span className="font-medium text-foreground">{chunks}</span>,
                })}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
