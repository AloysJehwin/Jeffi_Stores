import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import Link from '@/components/i18n/LocaleLink'
import ProductCard from '@/components/visitor/ProductCard'
import SectionCarousel from '@/components/visitor/SectionCarousel'
import CategoryIcon from '@/components/visitor/CategoryIcon'
import { cardPropsFor } from '@/lib/catalog/product-card-props'
import type { FeedRow as FeedRowData } from '@/lib/catalog/home-feed'
import {
  FEED_CARD_ITEM,
  FEED_EYEBROW,
  FEED_HEAD,
  FEED_SECTION,
  FEED_TILE,
  FEED_TILE_COUNT,
  FEED_TILE_ITEM,
  FEED_TILE_MEDIA,
  FEED_TILE_NAME,
  FEED_TITLE,
  FEED_VIEW_ALL,
} from './feed-classes'
import { bandAmount } from '../../prices'

const path = (base: string, slug: string) => `${base}/${encodeURIComponent(slug)}`

function useHeading(row: FeedRowData, currency?: string | null): { eyebrow: string; title: string; href: string } {
  const t = useTranslations('storefront.home.feed')
  const locale = useLocale()
  switch (row.kind) {
    case 'category':
      return { eyebrow: t('category.eyebrow'), title: row.category?.name ?? '', href: row.category ? path('/categories', row.category.slug) : '' }
    case 'picks':
      return { eyebrow: t('picks.eyebrow'), title: t('picks.title', { category: row.category?.name ?? '' }), href: row.category ? path('/categories', row.category.slug) : '' }
    case 'price':
      return { eyebrow: t('price.eyebrow'), title: t('price.title', { price: bandAmount(row.band ?? 0, currency, locale) }), href: `/products?maxPrice=${row.band ?? ''}` }
    case 'because':
      return { eyebrow: t('because.eyebrow'), title: t('because.title', { name: row.seed?.name ?? '' }), href: row.seed ? path('/products', row.seed.slug) : '' }
    case 'recent':
      return { eyebrow: t('recent.eyebrow'), title: t('recent.title'), href: '' }
    case 'new':
      return { eyebrow: t('new.eyebrow'), title: t('new.title'), href: '/products?sort=created_at' }
    case 'deals':
      return { eyebrow: t('deals.eyebrow'), title: t('deals.title'), href: '/products?onSale=1' }
    case 'tiles':
      return { eyebrow: t('tiles.eyebrow'), title: t('tiles.title'), href: '/categories' }
    case 'brands':
      return { eyebrow: t('brands.eyebrow'), title: t('brands.title'), href: '/brands' }
    case 'rated':
      return { eyebrow: t('rated.eyebrow'), title: t('rated.title'), href: '/products' }
    default:
      return { eyebrow: t('best.eyebrow'), title: t('best.title'), href: '/products' }
  }
}

function Chevron() {
  return (
    <svg className="w-4 h-4 rtl:-scale-x-100" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
    </svg>
  )
}

/** One showcase row of the homepage feed: a product rail, category tiles or a brand strip; `currency` is the store's. */
export default function FeedRow({ row, index, gstEnabled, currency }: { row: FeedRowData; index: number; gstEnabled: boolean; currency?: string | null }) {
  const { eyebrow, title, href } = useHeading(row, currency)
  const tr = useTranslations('storefront.home')
  let items: ReactNode[] = []
  let itemClassName = FEED_TILE_ITEM
  if (row.shape === 'products') {
    itemClassName = FEED_CARD_ITEM
    items = cardPropsFor(row.products, gstEnabled).map(card => <ProductCard key={card.id} {...card} deferred />)
  } else if (row.shape === 'tiles') {
    items = row.categories.map(c => (
      <Link key={c.id} href={path('/categories', c.slug)} className={FEED_TILE}>
        <span className={`${FEED_TILE_MEDIA} rounded-xl`}>
          {c.image_url ? (
            <img src={c.image_url} alt="" loading="lazy" className="w-full h-full object-cover" />
          ) : (
            <CategoryIcon iconName={c.icon_name} categoryName={c.name} className="w-6 h-6 text-primary-600" />
          )}
        </span>
        <span className={FEED_TILE_NAME}>{c.name}</span>
      </Link>
    ))
  } else {
    items = row.brands.map(b => (
      <Link key={b.id} href={path('/brands', b.slug)} className={FEED_TILE}>
        <span className={`${FEED_TILE_MEDIA} rounded-full`}>
          {b.logo_url ? (
            <img src={b.logo_url} alt="" loading="lazy" className="w-full h-full object-contain p-1.5" />
          ) : (
            <span className="text-primary-600 text-sm font-black">{b.name.slice(0, 2).toUpperCase()}</span>
          )}
        </span>
        <span className={FEED_TILE_NAME}>{b.name}</span>
        <span className={FEED_TILE_COUNT}>{tr('brands.itemCount', { count: Number(b.product_count) })}</span>
      </Link>
    ))
  }
  return (
    <section className={FEED_SECTION[index % FEED_SECTION.length]} data-feed-row={row.kind}>
      <div className="container mx-auto px-4">
        <div className={FEED_HEAD}>
          <div className="min-w-0">
            <p className={FEED_EYEBROW}>{eyebrow}</p>
            <h2 className={`ui-heading ${FEED_TITLE}`}>{title}</h2>
          </div>
          {href && (
            <Link href={href} className={FEED_VIEW_ALL}>
              {tr('viewAll')}
              <Chevron />
            </Link>
          )}
        </div>
        <SectionCarousel ariaLabel={title} itemClassName={itemClassName}>
          {items}
        </SectionCarousel>
      </div>
    </section>
  )
}
