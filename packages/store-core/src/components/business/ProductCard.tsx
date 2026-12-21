'use client'

import { useState, useCallback, useRef, useEffect } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate } from '@jeffi/i18n'
import ImgWithSkeleton from '@/components/ui/ImgWithSkeleton'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { applyDiscount, mrpDiscountPct } from '@/lib/catalog/pricing'
import { bp } from '@/lib/shared/business-path'
import { resolveEdd } from '@/lib/shipping/edd-cache'
import { digitalActive } from '@/lib/catalog/digital'
import ProductWarningBadges from '@/components/shared/ProductWarningBadges'
import QuickAddButton from '@/components/visitor/QuickAddButton'
import { QuickAddHeaderActions } from '@/components/visitor/QuickAddPicker'
import { ribbonPillCls } from '@/components/shared/ribbon-styles'
import type { Ribbon } from '@/lib/catalog/ribbon'

interface ProductCardProps {
  id: string
  name: string
  slug: string
  hasVariants: boolean
  displayPrice: number
  mrp: number | null
  mrpDiscount: number
  effectiveStock: number
  primaryImage?: { image_url: string; thumbnail_url?: string; blurhash?: string | null } | null
  brandName?: string | null
  categoryName?: string | null
  categoryId?: string | null
  extraDeliveryDays?: number
  handlingDays?: number
  fragile?: boolean | null
  hazardous?: boolean | null
  flammable?: boolean | null
  isDigital?: boolean
  /** The owner's ribbon (ownerRibbon): replaces the offer pill; null hides it; undefined keeps it. */
  ribbon?: Ribbon | null
}

export default function ProductCard({
  id,
  name,
  slug,
  hasVariants,
  displayPrice,
  mrp,
  mrpDiscount,
  effectiveStock,
  primaryImage,
  brandName,
  categoryName,
  categoryId,
  extraDeliveryDays = 0,
  handlingDays = 2,
  fragile,
  hazardous,
  flammable,
  isDigital = false,
  ribbon,
}: ProductCardProps) {
  const t = useTranslations('ui.productCard')
  const locale = useLocale()
  const { user } = useAuth()
  const { gstEnabled, digitalProductsEnabled } = useStoreConfig().flags
  const digital = digitalActive(digitalProductsEnabled, isDigital)
  const inStock = digital || effectiveStock > 0

  // Apply per-category business discount off the selling price, show combined % off MRP
  const discountPct = categoryId ? (user?.businessDiscountMap?.[categoryId] ?? 0) : 0
  const businessPrice = discountPct > 0 ? applyDiscount(displayPrice, discountPct) : null
  const shownPrice = businessPrice ?? displayPrice
  const shownDiscount = businessPrice && mrp && mrp > 0 ? mrpDiscountPct(mrp, businessPrice) : mrpDiscount
  const { showToast } = useToast()
  const [showQuickView, setShowQuickView] = useState(false)
  const [edd, setEdd] = useState<string | null>(null)

  useEffect(() => {
    if (digital) return
    resolveEdd(!!user, handlingDays, extraDeliveryDays, 'business').then(v => {
      if (v) setEdd(v)
    })
  }, [digital, user, handlingDays, extraDeliveryDays])

  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressFired = useRef(false)

  useEffect(() => {
    if (!showQuickView) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [showQuickView])

  function startLongPress(e: React.TouchEvent) {
    e.preventDefault()
    longPressFired.current = false
    longPressTimer.current = setTimeout(() => {
      longPressFired.current = true
      setShowQuickView(true)
    }, 450)
  }

  function cancelLongPress() {
    if (longPressTimer.current) clearTimeout(longPressTimer.current)
  }

  const handleShare = useCallback(
    async (e: React.MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const url = `${window.location.origin}${bp(`/business/products/${slug}`)}`
      const shareData = { title: name, text: t('shareText', { name }), url }
      if (navigator.share) {
        try {
          await navigator.share(shareData)
        } catch {}
      } else {
        await navigator.clipboard.writeText(url)
        showToast(t('linkCopied'), 'success')
      }
    },
    [slug, name]
  )

  const price = `₹${Number(shownPrice).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const priceText = hasVariants ? t('fromPrice', { price }) : price
  const stockText = digital ? t('instantAccess') : inStock ? t('inStock') : t('outOfStock')

  return (
    <>
      <Link
        href={bp(`/business/products/${slug}`)}
        className="group"
        onTouchStart={e => startLongPress(e)}
        onTouchEnd={cancelLongPress}
        onTouchMove={cancelLongPress}
        onContextMenu={e => e.preventDefault()}
        onClick={e => {
          if (longPressFired.current) e.preventDefault()
        }}
      >
        <div
          className="ui-card relative bg-surface-elevated rounded-lg shadow-sm border border-border-default overflow-hidden transition-all duration-300 ease-out hover:shadow-xl hover:-translate-y-1 hover:border-accent-300 dark:hover:border-accent-500 h-full flex flex-col"
          onContextMenu={e => e.preventDefault()}
          style={{ WebkitTouchCallout: 'none', userSelect: 'none' } as React.CSSProperties}
        >
          {/* Image wrapper */}
          <div className="relative mx-3 mt-3">
            <div className="ui-media relative w-full aspect-[5/3] max-sm:min-h-24 border-2 border-border-default overflow-hidden rounded-lg">
              {primaryImage ? (
                <>
                  <img
                    src={primaryImage.image_url}
                    alt=""
                    aria-hidden="true"
                    className="absolute inset-0 w-full h-full object-cover scale-110 blur-xl opacity-60 transition-opacity duration-300 group-hover:opacity-80"
                  />
                  <div className="relative w-full h-full">
                    <ImgWithSkeleton
                      src={primaryImage.image_url}
                      alt={name}
                      blurhash={primaryImage.blurhash}
                      className="w-full h-full object-contain transition-transform duration-500 ease-out group-hover:scale-105"
                    />
                  </div>
                </>
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <svg
                    className="w-20 h-20 text-foreground-muted"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1}
                      d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                    />
                  </svg>
                </div>
              )}
              {/* The corners on the right are the buttons'; offer and digital labels stack on the left. */}
              {((ribbon === undefined ? discountPct > 0 || shownDiscount > 0 : !!ribbon) || digital) && (
                <div className="absolute top-2 left-2 flex flex-col items-start gap-1">
                  {ribbon !== undefined ? (
                    ribbon && <div className={`${ribbonPillCls(ribbon)} px-2 py-0.5 rounded-full text-xs font-semibold`}>{ribbon.text}</div>
                  ) : discountPct > 0 ? (
                    <div className="ui-badge bg-gradient-to-r from-rose-500 to-orange-500 text-white px-2 py-0.5 rounded-full text-xs font-semibold">
                      {t('businessOffer')}
                    </div>
                  ) : (
                    shownDiscount > 0 && (
                      <div className="ui-badge bg-accent-500 dark:bg-accent-600 text-white px-2 py-0.5 rounded-full text-xs font-semibold">
                        {t('percentOff', { percent: shownDiscount })}
                      </div>
                    )
                  )}
                  {digital && (
                    <div className="ui-badge bg-violet-600 text-white px-2 py-0.5 rounded-full text-xs font-semibold">{t('digital')}</div>
                  )}
                </div>
              )}

              <div className="absolute bottom-2 left-2 flex flex-col gap-0.5">
                <ProductWarningBadges fragile={fragile} hazardous={hazardous} flammable={flammable} size="xs" />
              </div>
            </div>
            <div className="absolute top-2 right-2 max-sm:hidden">
              <button
                onClick={handleShare}
                aria-label={t('share')}
                className="ui-btn hit-44 relative w-8 h-8 rounded-full bg-surface-elevated border border-border-default shadow-sm flex items-center justify-center text-foreground-muted hover:text-accent-500 hover:border-accent-400 transition-all hover:scale-110 active:scale-95"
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
            <div className="absolute bottom-2 right-2">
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
                mrp={mrp}
                discountPct={shownDiscount}
                isDigital={digital}
                portal="business"
              />
            </div>
          </div>

          {/* Info */}
          <div className="p-2.5 sm:p-5 flex flex-col flex-grow">
            <h3 className="ui-heading font-semibold text-sm sm:text-base text-foreground mb-2 sm:mb-3 group-hover:text-accent-600 transition-colors line-clamp-2 min-h-[2.5rem] sm:min-h-[3rem]">
              {name}
            </h3>
            <div className="text-xs text-foreground-muted mb-2 sm:mb-3 space-y-0.5">
              {brandName && <div className="truncate">{t('brand', { name: brandName })}</div>}
              {categoryName && <div className="truncate">{t('category', { name: categoryName })}</div>}
            </div>
            <div className="mt-auto">
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-2 mb-0.5 sm:mb-1">
                <span className="text-base sm:text-xl font-bold text-primary-600 dark:text-primary-400 leading-tight">
                  {priceText}
                </span>
                {businessPrice ? (
                  <span className="text-xs sm:text-sm text-foreground-muted line-through leading-tight">
                    &#x20B9;
                    {Number(displayPrice).toLocaleString('en-IN', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                ) : mrp && mrp > Number(displayPrice) ? (
                  <span className="text-xs sm:text-sm text-foreground-muted line-through leading-tight">
                    &#x20B9;{mrp.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                ) : null}
              </div>
              {businessPrice && (
                <p className="text-[10px] text-accent-600 dark:text-accent-400 font-medium mb-0.5">
                  {t('yourPrice')}
                </p>
              )}
              {gstEnabled && <p className="text-[10px] text-foreground-muted mb-2 sm:mb-3">{t('inclusiveTaxes')}</p>}
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                <span
                  className={`text-xs font-medium whitespace-nowrap ${inStock ? 'text-green-600' : 'text-red-600'}`}
                >
                  {stockText}
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-accent-500 group-hover:text-accent-600 font-semibold text-xs sm:text-sm whitespace-nowrap transition-all group-hover:translate-x-1">
                    {t('viewDetails')} &#x2192;
                  </span>
                </div>
              </div>
              {edd && !digital && inStock && (
                <p className="text-[10px] text-foreground-muted mt-0.5">
                  {t.rich('deliverBy', {
                    date: formatDate(`${edd}T00:00:00Z`, locale, { day: 'numeric', month: 'short' }, 'UTC'),
                    b: chunks => <span className="font-medium text-foreground">{chunks}</span>,
                  })}
                </p>
              )}
            </div>
          </div>
        </div>
      </Link>

      {/* Mobile quick-view bottom sheet — long-press only, hidden on md+ */}
      {showQuickView && (
        <div className="md:hidden fixed inset-0 z-50 flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-black/50"
            onTouchEnd={e => {
              e.preventDefault()
              setShowQuickView(false)
            }}
            onTouchMove={e => e.preventDefault()}
            onClick={() => setShowQuickView(false)}
          />
          <div className="ui-raised relative bg-surface-elevated rounded-t-2xl shadow-2xl p-5 pb-8 animate-slide-up">
            <div className="w-10 h-1 bg-border-default rounded-full mx-auto mb-4" />

            <div className="flex gap-4 mb-4">
              <div className="w-20 h-20 rounded-xl border border-border-default bg-surface-secondary flex-shrink-0 overflow-hidden">
                {primaryImage ? (
                  <img src={primaryImage.image_url} alt={name} className="w-full h-full object-contain p-1" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <svg
                      className="w-8 h-8 text-foreground-muted"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={1}
                        d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                      />
                    </svg>
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="ui-heading font-semibold text-base text-foreground leading-snug mb-1">{name}</h3>
                {brandName && <p className="text-xs text-foreground-muted">{brandName}</p>}
                {categoryName && <p className="text-xs text-foreground-muted">{categoryName}</p>}
              </div>
              <QuickAddHeaderActions
                productId={id}
                productName={name}
                slug={slug}
                href={bp(`/business/products/${slug}`)}
                showWishlist={false}
                onClose={() => setShowQuickView(false)}
                onStop={e => e.stopPropagation()}
              />
            </div>

            <div className="flex items-center gap-3 mb-4">
              <span className="text-2xl font-bold text-primary-600 dark:text-primary-400">
                {priceText}
              </span>
              {businessPrice ? (
                <>
                  <span className="text-sm text-foreground-muted line-through">
                    &#x20B9;
                    {Number(displayPrice).toLocaleString('en-IN', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                  <span className="ui-badge text-xs font-semibold bg-accent-500 text-white px-2 py-0.5 rounded-full">
                    {t('percentOff', { percent: shownDiscount })}
                  </span>
                </>
              ) : mrp && mrp > Number(displayPrice) ? (
                <>
                  <span className="text-sm text-foreground-muted line-through">
                    &#x20B9;{mrp.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                  <span className="ui-badge text-xs font-semibold bg-accent-500 text-white px-2 py-0.5 rounded-full">
                    {t('percentOff', { percent: mrpDiscount })}
                  </span>
                </>
              ) : null}
            </div>

            <div className="flex items-center gap-2 mb-5">
              <span
                className={`ui-badge inline-flex items-center gap-1.5 text-sm font-medium px-3 py-1 rounded-full ${
                  inStock
                    ? 'bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400'
                    : 'bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${inStock ? 'bg-green-500' : 'bg-red-500'}`} />
                {stockText}
              </span>
              <span className="text-xs text-foreground-muted">{gstEnabled ? t('inclTaxes') : t('taxFree')}</span>
            </div>

            <Link
              href={bp(`/business/products/${slug}`)}
              onClick={() => setShowQuickView(false)}
              className="ui-btn block w-full text-center bg-accent-500 hover:bg-accent-600 text-white font-semibold py-3 rounded-xl transition-colors"
            >
              {t('viewFull')}
            </Link>
          </div>
        </div>
      )}
    </>
  )
}
