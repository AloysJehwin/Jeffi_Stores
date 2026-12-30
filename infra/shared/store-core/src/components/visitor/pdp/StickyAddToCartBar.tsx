'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useUnitWord } from '@/components/shared/UnitLabel'
import ImgWithSkeleton from '@/components/ui/ImgWithSkeleton'
import PriorPriceNote from '@/components/shared/PriorPrice'
import type { ShownPrior } from '@/lib/catalog/prior-price-shared'
import { useCompare } from '@/contexts/CompareContext'
import { PDP_BUY_BUTTONS_ID, PDP_OPTIONS_ID, scrollToId, type StickyBarAction } from './pdp'
import { useShopperPrices } from '../useShopperPrices'

// The fixed site header is h-16 / lg:h-20; buy buttons tucked under it count as scrolled away.
const HEADER_OFFSET_PX = 80
// CompareBar sits fixed at bottom-0 and is this tall (plus the home-indicator inset) whenever 2+ products are queued to compare.
const ABOVE_COMPARE_BAR = 'bottom-[73px] mb-[env(safe-area-inset-bottom,0px)]'

interface StickyAddToCartBarProps {
  action: StickyBarAction
  name: string
  image?: string | null
  price: number
  mrp?: number | null
  /** Rule 4(13) prior price, shown with the struck MRP. */
  prior?: ShownPrior | null
  unitLabel?: string | null
  quantity: number
  adding: boolean
  onAdd: (origin?: HTMLElement | null) => void
  /** Digital products: the primary action is Buy Now, never Add to Cart. */
  buyNow?: boolean
}

/** Slim bottom bar that appears once the main Buy Now / Add to Cart buttons have scrolled away. */
export default function StickyAddToCartBar({
  action,
  name,
  image,
  price,
  mrp,
  prior,
  unitLabel,
  quantity,
  adding,
  onAdd,
  buyNow = false,
}: StickyAddToCartBarProps) {
  const [pastControls, setPastControls] = useState(false)
  const { compareList } = useCompare()
  const t = useTranslations('storefront.product')
  const prices = useShopperPrices()
  const priceText = (n: number) => prices.amount(n, amount => t('price.rupees', { amount }))
  const word = useUnitWord()

  useEffect(() => {
    const el = document.getElementById(PDP_BUY_BUTTONS_ID)
    if (!el || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      ([entry]) => {
        const visibleTop = entry.rootBounds?.top ?? HEADER_OFFSET_PX
        setPastControls(!entry.isIntersecting && entry.boundingClientRect.bottom <= visibleTop)
      },
      { rootMargin: `-${HEADER_OFFSET_PX}px 0px 0px 0px` }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  if (!action || !pastControls) return null

  const unit = unitLabel ? word(unitLabel) : null
  const showMrp = mrp != null && Number(mrp) > price
  const position = compareList.length >= 2 ? ABOVE_COMPARE_BAR : 'bottom-0 pb-[env(safe-area-inset-bottom)]'

  return (
    <div
      role="region"
      aria-label={buyNow ? t('sticky.quickBuy') : t('sticky.quickAdd')}
      data-bottom-bar="cart"
      className={`fixed inset-x-0 ${position} z-30 bg-surface-elevated border-t border-border-default shadow-[0_-8px_24px_-12px_rgba(0,0,0,0.25)] animate-slide-up motion-reduce:animate-none`}
    >
      <div className="container mx-auto px-4 py-2 flex items-center gap-3">
        <div className="w-11 h-11 shrink-0 rounded-md border border-border-default bg-surface-secondary overflow-hidden">
          {image && <ImgWithSkeleton src={image} alt="" className="w-full h-full object-contain" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground truncate">{name}</p>
          <p className="flex items-baseline gap-x-2 text-sm whitespace-nowrap overflow-hidden">
            <span className="font-bold text-primary-600 dark:text-primary-400">
              {priceText(price)}
            </span>
            {unit && <span className="text-xs text-foreground-secondary">/ {unit}</span>}
            {showMrp && (
              <span className="hidden sm:inline text-xs text-foreground-muted line-through">
                {priceText(Number(mrp))}
              </span>
            )}
            {quantity !== 1 && <span className="text-xs text-foreground-muted">{t('sticky.qty', { quantity })}</span>}
          </p>
          {showMrp && <PriorPriceNote compact prior={prior} className="hidden sm:block truncate" />}
        </div>
        {action === 'add' ? (
          <button
            type="button"
            onClick={e => onAdd(e.currentTarget)}
            disabled={adding}
            className="ui-btn shrink-0 inline-flex items-center gap-2 bg-primary-600 hover:bg-primary-700 text-white px-4 sm:px-6 py-2.5 max-md:py-2 min-h-[44px] max-md:min-h-control lg:min-h-0 rounded-lg text-sm font-semibold transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {adding && (
              <span
                className="animate-spin w-4 h-4 border-2 border-current border-t-transparent rounded-full"
                aria-hidden="true"
              />
            )}
            {buyNow
              ? adding
                ? t('actions.processing')
                : t('actions.buyNow')
              : adding
                ? t('actions.adding')
                : t('actions.addToCart')}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => scrollToId(PDP_OPTIONS_ID, 'center')}
            className="ui-btn shrink-0 min-h-[44px] max-md:min-h-control lg:min-h-0 bg-accent-500 hover:bg-accent-600 text-white px-4 sm:px-6 py-2.5 max-md:py-2 rounded-lg text-sm font-semibold transition-colors"
          >
            {t('actions.chooseOptions')}
          </button>
        )}
      </div>
    </div>
  )
}
