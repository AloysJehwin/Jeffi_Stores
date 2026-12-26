'use client'

import PriorPriceNote from '@/components/shared/PriorPrice'
import { rowPrior } from '@/lib/catalog/prior-price-shared'
import { useState, Fragment } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import Link from '@/components/i18n/LocaleLink'
import { useLocaleRouter, useLocalizedHref } from '@/components/i18n/LocaleRouting'
import ProductCard from './ProductCard'
import SortDropdown from './SortDropdown'
import { pickUnitPrice } from '@/lib/catalog/pricing'
import { bp } from '@/lib/shared/business-path'
import { round2 } from '@/lib/catalog/gst'
import { ServerPagedItems, type LoadPage, type PagedNode } from '@/components/admin/kit/infinite'
import { onImgError, responsiveImg } from '@/lib/shared/image-url'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
// Deep import: the package index pulls zod into the client bundle.
import { nextTableSort, tableSortState, type ProductTableColumn } from '@jeffi/api-contracts/src/product-sort'
import { ListingViewContext } from './listing/listing-view'
import { ownerRibbon, type RibbonFields } from '@/lib/catalog/ribbon'
import type { SoldPack } from '@jeffi/api-contracts/src/sold-as'
import { useCardPrice } from './PackNote'
import { useShopperPrices } from './useShopperPrices'

interface ProductItem extends RibbonFields {
  is_digital?: boolean
  id: string
  name: string
  slug: string
  base_price: number
  price_ex_gst: number | null
  mrp: number | null
  gst_percentage: number | null
  has_variants: boolean
  variant_min_price: number | null
  pack?: SoldPack
  variant_min_mrp: number | null
  variant_stock_total: number
  stock_status: string
  discount_pct: number
  is_featured: boolean
  extra_delivery_days: number
  handling_days: number
  fragile?: boolean | null
  hazardous?: boolean | null
  flammable?: boolean | null
  grade?: string | null
  material?: string | null
  finish?: string | null
  compliance_standard?: string | null
  product_images?: { image_url: string; thumbnail_url?: string; is_primary?: boolean }[]
  brands?: { id: string; name: string } | null
  categories?: { id: string; name: string; slug: string } | null
}

interface CategoryBanner {
  id: string
  name: string
  slug: string
  products: {
    id: string
    name: string
    slug: string
    has_variants: boolean
    base_price: number
    price_ex_gst: number | null
    variant_min_price: number | null
    pack?: SoldPack
    product_images?: { image_url: string; thumbnail_url?: string }[] | null
  }[]
}

interface Props {
  products: ProductItem[]
  gstEnabled: boolean
  categoryBanners?: CategoryBanner[]
  total?: number
  start?: number
  end?: number
  filterSlot?: React.ReactNode
  portal?: 'storefront' | 'business'
  // When provided, grid-view + non-grouped renders ServerPagedItems: later pages come from
  // loadPage (a server action) and are appended on scroll. Each item is a server-rendered node;
  // the page itself has already applied GST / discount maths.
  pagedItems?: PagedNode[]
  loadPage?: LoadPage<PagedNode>
  page?: number
  /** Where sort changes navigate (the listing's own path). */
  basePath?: string
  /** Overrides the product grid's column classes. */
  gridClassName?: string
  /** The control bar (filters slot, group, view mode, sort); off when a page places those itself. */
  controls?: boolean
}

const DEFAULT_GRID = 'grid grid-flow-row-dense grid-cols-2 md:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-6'
const CHIP_H = 'h-11 max-md:h-control lg:h-9'

type ViewMode = 'grid' | 'table'

function resolve(product: ProductItem, gstEnabled: boolean) {
  const primaryImage = product.product_images?.find(i => i.is_primary) || product.product_images?.[0]
  const hasVariants = product.has_variants
  const displayPrice =
    hasVariants && product.variant_min_price
      ? Number(product.variant_min_price)
      : pickUnitPrice({ inclusive: product.base_price, exGst: product.price_ex_gst }, gstEnabled)
  const effectiveStock = hasVariants
    ? Number(product.variant_stock_total)
    : product.stock_status !== 'Out of Stock'
      ? 1
      : 0
  const rawMrp = hasVariants
    ? product.variant_min_mrp
      ? Number(product.variant_min_mrp)
      : null
    : product.mrp
      ? Number(product.mrp)
      : null
  const gstRate = Number(product.gst_percentage ?? 0)
  const mrp = !gstEnabled && rawMrp != null && gstRate > 0 ? round2(rawMrp / (1 + gstRate / 100)) : rawMrp
  const mrpDiscount = mrp && mrp > displayPrice ? Math.round(((mrp - displayPrice) / mrp) * 100) : 0
  const priorPrice = rowPrior(product, gstEnabled, Number(displayPrice))
  return { primaryImage, hasVariants, displayPrice: Number(displayPrice), effectiveStock, mrp, mrpDiscount, priorPrice }
}

function StockBadge({ effectiveStock, stockStatus }: { effectiveStock: number; stockStatus: string }) {
  const t = useTranslations('storefront.listing')
  if (effectiveStock === 0 || stockStatus === 'Out of Stock')
    return (
      <span className="ui-badge px-2 py-0.5 text-[11px] font-semibold rounded-full bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400">
        {t('outOfStock')}
      </span>
    )
  if (stockStatus === 'Low Stock')
    return (
      <span className="ui-badge px-2 py-0.5 text-[11px] font-semibold rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300">
        {t('lowStock')}
      </span>
    )
  return (
    <span className="ui-badge px-2 py-0.5 text-[11px] font-semibold rounded-full bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400">
      {t('inStock')}
    </span>
  )
}

function CategoryBannerRow({
  banners,
  gstEnabled,
  slot = 0,
  productBase,
  categoryBase,
}: {
  banners: CategoryBanner[]
  gstEnabled: boolean
  slot?: number
  productBase: string
  categoryBase: string
}) {
  const t = useTranslations('storefront.listing')
  const prices = useShopperPrices()
  const cardPrice = useCardPrice()
  const visible = banners.slice(0, 4)
  if (visible.length === 0) return null
  // Each slot shows a different window of products per category (4 per slot)
  const WINDOW = 4
  return (
    <div className="col-span-full my-2">
      <div className="ui-card bg-surface-elevated rounded-2xl border border-border-default overflow-hidden p-3 sm:p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <p className="text-accent-500 text-[10px] font-black uppercase tracking-[0.2em] mb-0.5">{t('shopByCategory')}</p>
            <h3 className="ui-heading text-lg font-black text-foreground tracking-tight">{t('topCategories')}</h3>
          </div>
          <Link
            href={categoryBase}
            className="flex items-center gap-1 text-sm text-accent-500 hover:text-accent-400 font-semibold transition-colors"
          >
            {t('allCategoriesLink')}
            <svg className="w-4 h-4 rtl:-scale-x-100" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
          </Link>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 sm:gap-3">
          {visible.map(cat => (
            <div
              key={cat.id}
              className="ui-card bg-surface rounded-xl border border-border-default overflow-hidden hover:border-accent-500/40 hover:shadow-md transition-all duration-200"
            >
              <div className="px-3 pt-3 pb-2 flex items-center justify-between">
                <Link
                  href={`${categoryBase}/${cat.slug}`}
                  className="font-bold text-foreground hover:text-accent-500 transition-colors text-sm leading-tight truncate"
                >
                  {cat.name}
                </Link>
                <Link
                  href={`${categoryBase}/${cat.slug}`}
                  className="relative hit-44 text-xs text-accent-500 hover:text-accent-400 font-semibold whitespace-nowrap ms-2 shrink-0"
                >
                  {t('seeAll')}
                </Link>
              </div>
              <div className="grid grid-cols-2 gap-1 p-2 pt-0">
                {(() => {
                  const start = cat.products.length > WINDOW ? (slot * WINDOW) % (cat.products.length - WINDOW + 1) : 0
                  const sliced = cat.products.slice(start, start + WINDOW)
                  return sliced.length === WINDOW ? sliced : cat.products.slice(0, WINDOW)
                })().map(p => {
                  const img = p.product_images?.[0]
                  const price =
                    p.has_variants && p.variant_min_price
                      ? Number(p.variant_min_price)
                      : pickUnitPrice(
                          { inclusive: Number(p.base_price), exGst: p.price_ex_gst ?? undefined },
                          gstEnabled
                        )
                  return (
                    <Link
                      key={p.id}
                      href={`${productBase}/${p.slug}`}
                      className="ui-card group bg-surface-secondary rounded-lg p-2 flex flex-col gap-1 hover:bg-surface transition-colors"
                    >
                      <div className="aspect-square overflow-hidden rounded-md bg-surface flex items-center justify-center">
                        {img ? (
                          <img
                            {...responsiveImg(img.thumbnail_url || img.image_url, '(min-width: 768px) 120px, 25vw')}
                            onError={onImgError}
                            alt={p.name}
                            className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <div className="w-full h-full bg-border-default/20 rounded-md" />
                        )}
                      </div>
                      <p className="text-[11px] sm:text-xs font-medium text-foreground line-clamp-2 leading-tight">{p.name}</p>
                      <p className="text-[11px] sm:text-xs font-bold text-accent-500">{cardPrice(prices.plain(price), { hasVariants: p.has_variants, pack: p.pack })}</p>
                    </Link>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function TableRow({
  product,
  gstEnabled,
  stripe,
  productBase,
}: {
  product: ProductItem
  gstEnabled: boolean
  stripe: boolean
  productBase: string
}) {
  const localize = useLocalizedHref()
  const prices = useShopperPrices()
  const cardPrice = useCardPrice()
  const { hasVariants, displayPrice, effectiveStock, mrp, mrpDiscount, priorPrice } = resolve(product, gstEnabled)
  const img = product.product_images?.find(i => i.is_primary) || product.product_images?.[0]
  const specs = [product.grade, product.material, product.finish].filter(Boolean) as string[]

  return (
    <a
      href={localize(`${productBase}/${product.slug}`)}
      className={`flex items-center gap-3 px-4 py-3 hover:bg-accent-50 dark:hover:bg-accent-900/10 transition-colors border-b border-border-default last:border-0 group ${stripe ? 'bg-surface-secondary/30' : ''}`}
    >
      <div className="ui-media w-10 h-10 shrink-0 rounded-lg bg-surface-secondary border border-border-default overflow-hidden">
        {img ? (
          <img
            {...responsiveImg(img.thumbnail_url || img.image_url, '40px')}
            onError={onImgError}
            alt={product.name}
            className="w-full h-full object-contain p-1"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <svg className="w-4 h-4 text-foreground-muted/30" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
              />
            </svg>
          </div>
        )}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-foreground truncate group-hover:text-accent-600 dark:group-hover:text-accent-400 transition-colors">
          {product.name}
        </p>
        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
          {product.brands?.name && <span className="text-[10px] text-foreground-muted">{product.brands.name}</span>}
          {specs.map(s => (
            <span
              key={s}
              className="ui-badge text-[10px] px-1.5 py-0.5 bg-surface-secondary rounded text-foreground-muted border border-border-default"
            >
              {s}
            </span>
          ))}
        </div>
      </div>
      <div className="shrink-0 text-end min-w-[80px]">
        <span className="text-sm font-bold text-foreground">
          {cardPrice(prices.money(displayPrice), { hasVariants, pack: product.pack })}
        </span>
        {mrp && mrp > displayPrice && (
          <div className="text-[10px] text-foreground-muted line-through">
            {prices.money(mrp)}
          </div>
        )}
        {((mrp && mrp > displayPrice) || Number(product.discount_pct ?? 0) > 0) && <PriorPriceNote compact prior={priorPrice} />}
      </div>
      <div className="shrink-0 w-10 text-center">
        {mrpDiscount > 0 && (
          <span className="text-xs font-semibold text-accent-600 dark:text-accent-400">-{mrpDiscount}%</span>
        )}
      </div>
      <div className="shrink-0">
        <StockBadge effectiveStock={effectiveStock} stockStatus={product.stock_status} />
      </div>
      <svg
        className="w-3.5 h-3.5 text-foreground-muted shrink-0 group-hover:text-accent-500 transition-colors rtl:-scale-x-100"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
      </svg>
    </a>
  )
}

// How often to inject a category banner row (every N cards). A multiple of both grid widths (2 and 3)
// so the rows between full-width inserts are always complete.
const BANNER_EVERY = 12

export default function ProductGrid({
  products,
  gstEnabled,
  categoryBanners = [],
  filterSlot,
  portal = 'storefront',
  pagedItems,
  loadPage,
  page,
  total,
  basePath = '/products',
  gridClassName = DEFAULT_GRID,
  controls = true,
}: Props) {
  const [viewMode, setViewMode] = useState<ViewMode>('grid')
  const router = useLocaleRouter()
  const searchParams = useSearchParams()
  const t = useTranslations('storefront.listing')
  const isBusiness = portal === 'business'
  const productBase = isBusiness ? bp('/business/products') : '/products'
  const categoryBase = isBusiness ? bp('/business/categories') : '/categories'

  // grouped = server sorted by category (sort=category param)
  const grouped = searchParams.get('sort') === 'category'

  function toggleGrouped() {
    const params = new URLSearchParams(searchParams.toString())
    if (grouped) params.delete('sort')
    else params.set('sort', 'category')
    params.delete('dir')
    params.delete('order')
    params.delete('page')
    router.push(`?${params.toString()}`)
  }

  // Table view: column titles are the sort (natural → flipped → cleared), not the dropdown.
  const sortParam = searchParams.get('sort')
  const dirParam = searchParams.get('dir') ?? searchParams.get('order')
  function sortByColumn(key: ProductTableColumn['key']) {
    const next = nextTableSort(key, sortParam, dirParam)
    const params = new URLSearchParams(searchParams.toString())
    for (const k of ['sort', 'dir', 'order', 'page']) params.delete(k)
    if (next.sort) params.set('sort', next.sort)
    if (next.dir) params.set('dir', next.dir)
    const qs = params.toString()
    router.replace(basePath + (qs ? `?${qs}` : ''), { scroll: false })
  }
  // i18n-keys: storefront.listing.table.*
  const columnHead = (key: ProductTableColumn['key']) => {
    const state = tableSortState(key, sortParam, dirParam)
    const Arrow = state === 'asc' ? ArrowUp : state === 'desc' ? ArrowDown : ArrowUpDown
    return (
      <button
        type="button"
        onClick={() => sortByColumn(key)}
        aria-sort={state === 'asc' ? 'ascending' : state === 'desc' ? 'descending' : 'none'}
        className={`inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider transition-colors ${state ? 'text-accent-600 dark:text-accent-400' : 'text-foreground-muted hover:text-foreground'}`}
      >
        {t(`table.${key}`)}
        <Arrow className={`w-3 h-3 ${state ? '' : 'opacity-30'}`} />
      </button>
    )
  }

  // Group the already-sorted products by category name for section headers
  const groups: { name: string; slug: string; items: ProductItem[] }[] = grouped
    ? (() => {
        const map = new Map<string, { slug: string; items: ProductItem[] }>()
        for (const p of products) {
          const key = p.categories?.name ?? t('otherGroup')
          if (!map.has(key)) map.set(key, { slug: p.categories?.slug ?? '', items: [] })
          map.get(key)!.items.push(p)
        }
        return Array.from(map.entries()).map(([name, { slug, items }]) => ({ name, slug, items }))
      })()
    : [{ name: '', slug: '', items: products }]

  // A store with a site card: the grouped view shows the cards the server drew for this page, not ProductCard.
  const siteCards = pagedItems?.some(i => (i as PagedNode & { card?: boolean }).card)
    ? new Map(pagedItems.filter(i => (i as PagedNode & { card?: boolean }).card).map(i => [i.key, i.node]))
    : null

  return (
    <ListingViewContext.Provider value={viewMode}>
    <div>
      {/* Single control bar: filters · group · view mode · sort. Sticks under the header on phones and tablets. */}
      {controls && <div className="sticky top-[calc(4rem+env(safe-area-inset-top,0px))] z-20 -mx-4 px-4 py-2 mb-4 bg-surface border-b border-border-default flex items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:static lg:mx-0 lg:px-0 lg:py-0 lg:mb-6 lg:bg-transparent lg:border-0 lg:overflow-visible lg:flex-wrap">
        {filterSlot}
        <button
          type="button"
          onClick={toggleGrouped}
          aria-pressed={grouped}
          className={`ui-btn shrink-0 flex items-center gap-1.5 px-3 ${CHIP_H} rounded-lg text-xs font-medium border transition-colors ${grouped ? 'border-accent-500 bg-accent-50 dark:bg-accent-900/20 text-accent-700 dark:text-accent-400' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}
        >
          <svg
            viewBox="0 0 16 16"
            className="w-3.5 h-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinejoin="round" aria-hidden="true">
            <rect x="1" y="1" width="6" height="6" rx="1" />
            <rect x="9" y="1" width="6" height="6" rx="1" />
            <rect x="1" y="9" width="6" height="6" rx="1" />
            <rect x="9" y="9" width="6" height="6" rx="1" />
          </svg>
          <span className="sm:hidden">{t('group')}</span>
          <span className="hidden sm:inline">{t('groupByCategory')}</span>
        </button>
        <div role="group" aria-label={t('viewAs')} className={`ui-btn shrink-0 flex items-center ${CHIP_H} border border-border-default rounded-lg overflow-hidden max-md:gap-0.5 max-md:p-[3px]`}>
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            title={t('gridView')}
            aria-label={t('gridView')}
            aria-pressed={viewMode === 'grid'}
            className={`px-3 lg:px-2.5 h-full max-md:rounded-md transition-colors ${viewMode === 'grid' ? 'bg-accent-50 dark:bg-accent-900/20' : 'hover:bg-surface-secondary'}`}
          >
            <svg
              viewBox="0 0 16 16"
              className={`w-4 h-4 ${viewMode === 'grid' ? 'text-accent-500' : 'text-foreground-muted'}`}
              fill="currentColor" aria-hidden="true">
              <rect x="1" y="1" width="6" height="6" rx="1" />
              <rect x="9" y="1" width="6" height="6" rx="1" />
              <rect x="1" y="9" width="6" height="6" rx="1" />
              <rect x="9" y="9" width="6" height="6" rx="1" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            title={t('tableView')}
            aria-label={t('tableView')}
            aria-pressed={viewMode === 'table'}
            className={`px-3 lg:px-2.5 h-full border-s border-border-default max-md:rounded-md max-md:border-s-0 transition-colors ${viewMode === 'table' ? 'bg-accent-50 dark:bg-accent-900/20' : 'hover:bg-surface-secondary'}`}
          >
            <svg
              viewBox="0 0 16 16"
              className={`w-4 h-4 ${viewMode === 'table' ? 'text-accent-500' : 'text-foreground-muted'}`}
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8} aria-hidden="true">
              <path d="M1 4h14M1 8h14M1 12h14M5 2v12M11 2v12" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        {viewMode === 'grid' && (
          <div className="hidden lg:flex ms-auto">
            <SortDropdown basePath={basePath} />
          </div>
        )}
      </div>}

      {viewMode === 'table' ? (
        <div className="ui-card bg-surface-elevated border border-border-default rounded-xl overflow-hidden">
          <div className="flex items-center gap-3 px-4 py-2.5 bg-surface-secondary border-b border-border-default">
            <div className="w-10 shrink-0" />
            <div className="flex-1">{columnHead('name')}</div>
            <div className="shrink-0 min-w-[80px] flex justify-end">{columnHead('price')}</div>
            <div className="shrink-0 w-10 flex justify-center">{columnHead('discount')}</div>
            <div className="shrink-0">{columnHead('stock')}</div>
            <div className="shrink-0 w-3.5" />
          </div>
          {products.map((product, idx) => (
            <TableRow
              key={product.id}
              product={product}
              gstEnabled={gstEnabled}
              stripe={idx % 2 !== 0}
              productBase={productBase}
            />
          ))}
        </div>
      ) : pagedItems && !grouped && page != null && total != null ? (
        // Infinite-scroll grid: items are pre-rendered server-side; pages 2..N accumulate.
        // Table view and the grouped view fall back to the current-page products[] above.
        <ServerPagedItems
          items={pagedItems}
          loadPage={loadPage}
          page={page}
          total={total}
          noun={t('productsNoun')}
          wrap="div"
          wrapClassName={gridClassName}
        />
      ) : (
        <div className="space-y-8">
          {groups.map((group, gi) => (
            <div key={group.name || gi}>
              {/* Category section header */}
              {grouped && group.name && (
                <div className="flex items-center gap-3 mb-4">
                  <Link
                    href={group.slug ? `${categoryBase}/${group.slug}` : productBase}
                    className="text-sm font-bold text-foreground hover:text-accent-500 transition-colors whitespace-nowrap"
                  >
                    {group.name}
                  </Link>
                  <div className="flex-1 h-px bg-border-default" />
                  <span className="text-xs text-foreground-muted whitespace-nowrap">{t('groupCount', { count: group.items.length })}</span>
                </div>
              )}
              {/* Grid with category banner rows injected every BANNER_EVERY products */}
              <div className={gridClassName}>
                {group.items.map((product, idx) => {
                  const { primaryImage, hasVariants, displayPrice, effectiveStock, mrp, mrpDiscount, priorPrice } = resolve(
                    product,
                    gstEnabled
                  )
                  const specs = [product.grade, product.material, product.finish, product.compliance_standard].filter(
                    Boolean
                  ) as string[]
                  const showBanner = !grouped && idx > 0 && idx % BANNER_EVERY === 0 && categoryBanners.length > 0
                  const bannerSlot = Math.floor(idx / BANNER_EVERY)
                  // Rotate which 4 categories we show in each banner row
                  const bannerStart = (bannerSlot * 2) % Math.max(categoryBanners.length, 1)
                  const rotatedBanners = [
                    ...categoryBanners.slice(bannerStart),
                    ...categoryBanners.slice(0, bannerStart),
                  ].slice(0, 4)
                  const drawn = siteCards?.get(String(product.id))
                  if (drawn) return <Fragment key={product.id}>{drawn}</Fragment>

                  return (
                    <Fragment key={product.id}>
                      {showBanner && rotatedBanners.length > 0 && (
                        <CategoryBannerRow
                          banners={rotatedBanners}
                          gstEnabled={gstEnabled}
                          slot={bannerSlot}
                          productBase={productBase}
                          categoryBase={categoryBase}
                        />
                      )}
                      <div className="relative group">
                        <ProductCard
                          id={product.id}
                          name={product.name}
                          slug={product.slug}
                          hasVariants={hasVariants}
                          displayPrice={displayPrice}
                          pack={product.pack}
                          mrp={mrp}
                          mrpDiscount={mrpDiscount}
                          priorPrice={priorPrice}
                          effectiveStock={effectiveStock}
                          isDigital={!!product.is_digital}
                          primaryImage={primaryImage}
                          brandName={product.brands?.name ?? null}
                          categoryName={product.categories?.name ?? null}
                          categoryId={product.categories?.id ?? null}
                          discountPct={Number(product.discount_pct ?? 0)}
                          extraDeliveryDays={Number(product.extra_delivery_days ?? 0)}
                          handlingDays={Number(product.handling_days ?? 2)}
                          fragile={product.fragile}
                          hazardous={product.hazardous}
                          flammable={product.flammable}
                          portal={portal}
                          ribbon={ownerRibbon(product)}
                        />
                        {specs.length > 0 && (
                          <div className="absolute bottom-0 start-0 end-0 pointer-events-none overflow-hidden rounded-b-lg">
                            <div className="translate-y-full group-hover:translate-y-0 transition-transform duration-200 bg-foreground dark:bg-surface-elevated px-3 py-2.5">
                              <div className="flex flex-wrap gap-x-3 gap-y-1">
                                {specs.map(s => (
                                  <span key={s} className="text-[11px] text-white dark:text-foreground">
                                    {s}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </Fragment>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
    </ListingViewContext.Provider>
  )
}
