import { useLocale, useTimeZone, useTranslations } from 'next-intl'
import { priorDate } from '@/lib/site/data/format'
import { Heart, Star } from 'lucide-react'
import { IndiaOnly } from '@/components/visitor/ByRegion'
import { CardIcon, QUICK_ADD_CLASS, WISHLIST_CLASS, aboveLink, cardWord, iconRow, type CardIconName } from './shared'

// The card parts drawn on the server: the price, discount, stock and rating marks (plain text the AI styles with
// className, safe inside a link), and the inert look-alikes of the card's buttons for the studio preview.

/** The fields the marks read; anything else in the value is ignored. */
export interface MarkProduct {
  price?: { formatted?: unknown } | null
  /** What the pack holds that the price is for, where only packs are sold. */
  packNote?: unknown
  mrp?: { formatted?: unknown } | null
  discountPct?: unknown
  /** The owner's ribbon: { text } for their own, null for none, absent for automatic. */
  ribbon?: unknown
  prior?: { formatted?: unknown; since?: unknown; note?: unknown } | null
  inStock?: unknown
  rating?: unknown
  reviewCount?: unknown
  hasVariants?: unknown
}

const text = (v: unknown) => (typeof v === 'string' ? v : '')

/** The prior price (rule 4(13)) on its own line, short, with the whole sentence as its title. Set only when on sale. */
function PriorMark({ prior, className }: { prior: MarkProduct['prior']; className?: string }) {
  const t = useTranslations('common.priorPrice')
  const locale = useLocale()
  // next-intl carries the store's zone (the request config), the same one the note's sentence is dated in.
  const timeZone = useTimeZone()
  const price = text(prior?.formatted)
  if (!price) return null
  const since = text(prior?.since)
  const date = since ? priorDate(since, locale, timeZone) : ''
  return (
    <span className={className || 'block basis-full text-[11px] font-normal leading-tight opacity-70'} title={text(prior?.note) || undefined} data-prior-price>
      {date ? t('shortSince', { date, price }) : t('short', { price })}
    </span>
  )
}

export function PriceTagMark({ product: p, mrp = true, discount = false, from = true, className }: { product: MarkProduct; mrp?: boolean; discount?: boolean; from?: boolean; className?: string }) {
  const t = useTranslations('storefront.siteProduct.card')
  const price = text(p.price?.formatted)
  if (!price) return null
  const was = mrp ? text(p.mrp?.formatted) : ''
  const pct = Number(p.discountPct) || 0
  return (
    <span className={className || 'inline-flex flex-wrap items-baseline gap-x-2 font-semibold text-foreground'}>
      <span>{from && p.hasVariants ? t('fromPrice', { price }) : price}</span>
      {was && (
        <>
          {' '}
          <s className="text-[0.85em] font-normal opacity-60">
            <IndiaOnly><span className="sr-only">MRP </span></IndiaOnly>
            {was}
          </s>
        </>
      )}
      {discount && pct > 0 && (
        <>
          {' '}
          <span className="text-[0.85em]">{t('percentOff', { percent: pct })}</span>
        </>
      )}
      {text(p.packNote) && <span className="block basis-full text-[11px] font-normal leading-tight opacity-70" data-pack>{text(p.packNote)}</span>}
      {p.prior && <PriorMark prior={p.prior} />}
    </span>
  )
}

export function DiscountBadgeMark({ product: p, format = 'percent', prior = false, className }: { product: MarkProduct; format?: 'percent' | 'minus' | 'sale'; prior?: boolean; className?: string }) {
  const t = useTranslations('storefront.siteProduct.card')
  if (p.ribbon === null) return null
  const own = p.ribbon && typeof p.ribbon === 'object' ? text((p.ribbon as { text?: unknown }).text) : ''
  const pct = Number(p.discountPct) || 0
  if (!own && pct <= 0) return null
  return (
    <span className={className || `ui-badge inline-flex items-center rounded-full bg-accent-500 px-2 py-0.5 text-xs font-semibold text-white${prior ? ' flex-wrap' : ''}`}>
      {own || (format === 'sale' ? t('sale') : format === 'minus' ? `−${pct}%` : t('percentOff', { percent: pct }))}
      {prior && p.prior && <PriorMark prior={p.prior} />}
    </span>
  )
}

export function StockBadgeMark({
  product: p,
  always = false,
  soldOut = 'Sold out',
  inStockText = 'In stock',
  className,
}: {
  product: MarkProduct
  always?: boolean
  soldOut?: string
  inStockText?: string
  className?: string
}) {
  const t = useTranslations('storefront.siteProduct.card')
  const inStock = p.inStock !== false
  if (inStock && !always) return null
  return <span className={className || (inStock ? 'text-xs font-medium text-green-700 dark:text-green-400' : 'text-xs font-medium text-red-600')}>{cardWord(inStock ? inStockText : soldOut, t)}</span>
}

export function RatingStarsMark({ product: p, count = true, className }: { product: MarkProduct; count?: boolean; className?: string }) {
  const t = useTranslations('storefront.siteProduct.card')
  const rating = Number(p.rating)
  if (!(rating > 0)) return null
  const n = Math.max(0, Math.floor(Number(p.reviewCount) || 0))
  const full = Math.round(Math.min(5, rating))
  return (
    <span
      role="img"
      aria-label={n ? t('ratedFrom', { rating: rating.toFixed(1), count: n }) : t('rated', { rating: rating.toFixed(1) })}
      className={className || 'inline-flex items-center gap-1 text-sm text-accent-600'}
    >
      <span aria-hidden className="inline-flex">
        {Array.from({ length: 5 }, (_, i) => (
          <Star key={i} className={`h-[1em] w-[1em] ${i < full ? 'fill-current' : 'opacity-30'}`} />
        ))}
      </span>
      {count && n > 0 && <span aria-hidden className="opacity-70">({n})</span>}
    </span>
  )
}

/** QuickAdd in the studio preview: how it looks, without a cart behind it. */
export function QuickAddMark({ text: label, icon, className }: { text: string; icon: CardIconName; className?: string }) {
  return (
    <span role="presentation" className={aboveLink(iconRow(className || QUICK_ADD_CLASS))}>
      <CardIcon name={icon} />
      {label && <span>{label}</span>}
    </span>
  )
}

/** WishlistToggle in the studio preview. */
export function WishlistMark({ label, className }: { label?: string; className?: string }) {
  return (
    <span role="presentation" className={aboveLink(iconRow(className || WISHLIST_CLASS))}>
      <Heart aria-hidden className="h-[1.1em] w-[1.1em] shrink-0" strokeWidth={2} />
      {label && <span>{label}</span>}
    </span>
  )
}
