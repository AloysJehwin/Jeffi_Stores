'use client'

import { useEffect, useState, useRef } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import Link from '@/components/i18n/LocaleLink'
import { useAuth } from '@/contexts/AuthContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { applyDiscount, mrpDiscountPct } from '@/lib/catalog/pricing'
import { onImgError, responsiveImg } from '@/lib/shared/image-url'
import { MAX_RECENT_IDS, RECENT_KEY } from './recent-ids'
import { useShopperPrices } from './useShopperPrices'
import PriorPriceNote from '@/components/shared/PriorPrice'
import type { ShownPrior } from '@/lib/catalog/prior-price-shared'
import { ribbonPillCls } from '@/components/shared/ribbon-styles'
import type { Ribbon } from '@/lib/catalog/ribbon'
import type { SoldPack } from '@jeffi/api-contracts/src/sold-as'
import PackNote, { useCardPrice } from './PackNote'
import { TaxNote } from '@/components/shared/CheckoutTax'

interface RecentProduct {
  id: string
  name: string
  slug: string
  price: number
  hasVariants?: boolean
  pack?: SoldPack | null
  mrp?: number | null
  prior?: ShownPrior | null
  brand?: string | null
  inStock?: boolean
  digital?: boolean
  image: string | null
  categoryId?: string | null
  /** The owner's ribbon (ownerRibbon): replaces the offer labels; null hides them. */
  ribbon?: Ribbon | null
  /** Name and slug as seen in each language, so a list built in one language reads in another. */
  names?: Record<string, { name: string; slug: string }>
}

const STORAGE_KEY = RECENT_KEY
const MAX_ITEMS = MAX_RECENT_IDS

export function trackRecentlyViewed(product: RecentProduct, locale?: string) {
  try {
    const existing: RecentProduct[] = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
    const prior = existing.find(p => p.id === product.id)
    const filtered = existing.filter(p => p.id !== product.id)
    const names = locale ? { ...prior?.names, [locale]: { name: product.name, slug: product.slug } } : prior?.names
    const updated = [names ? { ...product, names } : product, ...filtered].slice(0, MAX_ITEMS)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated))
  } catch {}
}

export default function RecentlyViewed({
  excludeId,
  basePath = '/products',
  title,
  limit = 6,
  minItems = 6,
  className = 'mt-10',
}: {
  excludeId?: string
  basePath?: string
  title?: string
  limit?: number
  minItems?: number
  className?: string
}) {
  const { user } = useAuth()
  const t = useTranslations('storefront')
  const locale = useLocale()
  const prices = useShopperPrices()
  const cardPrice = useCardPrice()
  // Abroad we don't know whether a store's prices include tax, so no tax note there.
  const india = useStoreConfig().region?.isIndia !== false
  const [products, setProducts] = useState<RecentProduct[]>([])
  const [quickView, setQuickView] = useState<RecentProduct | null>(null)
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressFired = useRef(false)

  useEffect(() => {
    try {
      const stored: RecentProduct[] = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
      setProducts(stored.filter(p => p.id !== excludeId).slice(0, limit).map(p => ({ ...p, ...p.names?.[locale] })))
    } catch {}
  }, [excludeId, limit, locale])

  useEffect(() => {
    if (!quickView) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [quickView])

  function startLongPress(e: React.TouchEvent, product: RecentProduct) {
    e.preventDefault()
    longPressFired.current = false
    longPressTimer.current = setTimeout(() => {
      longPressFired.current = true
      setQuickView(product)
    }, 450)
  }

  function cancelLongPress() {
    if (longPressTimer.current) clearTimeout(longPressTimer.current)
  }

  if (products.length === 0 || products.length < minItems) return null

  return (
    <>
      <div className={className}>
        <h2 className="ui-heading text-2xl font-bold text-foreground mb-6">{title ?? t('discovery.recentlyViewed')}</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
          {products.map(product => {
            const discountPct = product.categoryId ? (user?.businessDiscountMap?.[product.categoryId] ?? 0) : 0
            const businessPrice = discountPct > 0 ? applyDiscount(product.price, discountPct) : null
            const shownPrice = businessPrice ?? product.price
            const discount = product.mrp && product.mrp > shownPrice ? mrpDiscountPct(product.mrp, shownPrice) : 0

            return (
              <Link
                key={product.id}
                href={`${basePath}/${product.slug}`}
                className="group"
                onTouchStart={e => startLongPress(e, product)}
                onTouchEnd={cancelLongPress}
                onTouchMove={cancelLongPress}
                onContextMenu={e => e.preventDefault()}
                onClick={e => {
                  if (longPressFired.current) e.preventDefault()
                }}
              >
                <div
                  className="ui-card flex flex-col h-full bg-surface-elevated rounded-xl border border-border-default overflow-hidden hover:shadow-md hover:border-accent-300 transition-all duration-200"
                  onContextMenu={e => e.preventDefault()}
                  style={{ WebkitTouchCallout: 'none', userSelect: 'none' } as React.CSSProperties}
                >
                  <div className="relative aspect-square bg-surface overflow-hidden">
                    {product.image ? (
                      <img
                        {...responsiveImg(product.image, '(min-width: 768px) 200px, 40vw')}
                        onError={onImgError}
                        alt={product.name}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <svg
                          className="w-8 h-8 text-foreground-muted"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor" aria-hidden="true">
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={1}
                            d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                          />
                        </svg>
                      </div>
                    )}
                    {product.ribbon === undefined && discountPct > 0 && (
                      // theme-exempt: rotated corner ribbon, not a card
                      <div className="absolute top-5 end-[-28px] w-28 rotate-45 bg-gradient-to-r from-amber-500 to-rose-500 text-white text-[9px] font-bold text-center py-0.5 shadow-md pointer-events-none select-none z-10">
                        {t('card.businessOffer')}
                      </div>
                    )}
                    {product.ribbon === undefined && discount > 0 && discountPct <= 0 && (
                      <div className="ui-badge absolute top-1.5 start-1.5 bg-accent-500 text-white px-1.5 py-0.5 rounded-full text-xs font-bold leading-none shadow">
                        {t('product.price.off', { percent: discount })}
                      </div>
                    )}
                    {product.ribbon && (
                      <div className={`${ribbonPillCls(product.ribbon)} absolute top-1.5 start-1.5 px-1.5 py-0.5 rounded-full text-xs font-bold leading-none shadow`}>
                        {product.ribbon.text}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col flex-1 p-2 gap-0.5">
                    {product.brand && (
                      <span className="text-xs text-accent-600 dark:text-accent-400 font-medium uppercase tracking-wide truncate leading-none">
                        {product.brand}
                      </span>
                    )}
                    <p className="text-xs text-foreground font-medium line-clamp-2 group-hover:text-accent-600 transition-colors flex-1 leading-snug">
                      {product.name}
                    </p>
                    <div className="flex flex-wrap items-baseline gap-x-1 mt-0.5">
                      <span className="text-xs font-bold text-primary-600 dark:text-primary-400">
                        {cardPrice(prices.money(shownPrice), product)}
                      </span>
                      {businessPrice ? (
                        <span className="text-xs text-foreground-muted line-through leading-none">
                          {prices.plain(product.price)}
                        </span>
                      ) : product.mrp && product.mrp > product.price ? (
                        <span className="text-xs text-foreground-muted line-through leading-none">
                          {prices.plain(product.mrp)}
                        </span>
                      ) : null}
                    </div>
                    <PackNote pack={product.pack} />
                    {!businessPrice && !!product.mrp && product.mrp > product.price && <PriorPriceNote compact prior={product.prior} />}
                  </div>
                </div>
              </Link>
            )
          })}
        </div>
      </div>

      {/* Mobile long-press quick-view */}
      {quickView && (
        <div className="md:hidden fixed inset-0 z-50 flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-black/50"
            onTouchEnd={e => {
              e.preventDefault()
              setQuickView(null)
            }}
            onTouchMove={e => e.preventDefault()}
            onClick={() => setQuickView(null)}
          />
          <div className="ui-raised relative bg-surface-elevated rounded-t-2xl shadow-2xl p-5 pb-8 animate-slide-up">
            <div className="w-10 h-1 bg-border-default rounded-full mx-auto mb-4" />

            <div className="flex gap-4 mb-4">
              <div className="w-20 h-20 rounded-xl border border-border-default bg-surface-secondary flex-shrink-0 overflow-hidden">
                {quickView.image ? (
                  <img
                    {...responsiveImg(quickView.image, '80px')}
                    onError={onImgError}
                    alt={quickView.name}
                    className="w-full h-full object-contain p-1"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <svg
                      className="w-8 h-8 text-foreground-muted"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor" aria-hidden="true">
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
                <h3 className="ui-heading font-semibold text-base text-foreground leading-snug mb-1">{quickView.name}</h3>
                {quickView.brand && <p className="text-xs text-foreground-muted">{quickView.brand}</p>}
              </div>
            </div>

            <div className="flex items-center gap-3 mb-4">
              <span className="text-2xl font-bold text-primary-600 dark:text-primary-400">
                {cardPrice(prices.money(quickView.price), quickView)}
              </span>
              {quickView.mrp &&
                quickView.mrp > quickView.price &&
                (() => {
                  const d = Math.round(((quickView.mrp - quickView.price) / quickView.mrp) * 100)
                  return (
                    <>
                      <span className="text-sm text-foreground-muted line-through">
                        {prices.money(quickView.mrp)}
                      </span>
                      {d > 0 && (
                        <span className="ui-badge text-xs font-semibold bg-accent-500 text-white px-2 py-0.5 rounded-full">
                          {t('product.price.off', { percent: d })}
                        </span>
                      )}
                    </>
                  )
                })()}
            </div>
            <PackNote pack={quickView.pack} className="-mt-3 mb-4" />
            {!!quickView.mrp && quickView.mrp > quickView.price && <PriorPriceNote prior={quickView.prior} className="-mt-3 mb-4" />}

            {india && <p className="text-xs text-foreground-muted mb-5">{t('card.inclTaxesShort')}</p>}
            <TaxNote digital={quickView.digital} className="text-xs text-foreground-muted mb-5" />

            <Link
              href={`${basePath}/${quickView.slug}`}
              onClick={() => setQuickView(null)}
              className="ui-btn block w-full text-center bg-accent-500 hover:bg-accent-600 text-white font-semibold py-3 max-md:min-h-control rounded-xl transition-colors"
            >
              {t('discovery.viewFullDetails')}
            </Link>
          </div>
        </div>
      )}
    </>
  )
}
