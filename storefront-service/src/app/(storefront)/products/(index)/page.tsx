import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import Link from '@/components/i18n/LocaleLink'
import { listingMetadata } from '@/lib/catalog/listing-seo'
import { isTrackingParam } from '@/lib/edge/tracking-params'
import MobileFilterSheet from '@/components/visitor/MobileFilterSheet'
import FilterSidebar from '@/components/visitor/FilterSidebar'
import { LISTING_PAGE_SIZE, buildListingModel, getListingProducts } from '@/lib/catalog/listing-model'
import { renderPartsPage } from '@/components/visitor/site/code/parts/product/site-page'
import ListingPageParts from '@/components/visitor/site/code/parts/listing/ListingPageParts'
import { previewRows } from '@/lib/site/preview'
import { EAGER_CARDS, productPageItems } from '@/components/visitor/listing/listing-sections'
import ProductGrid from '@/components/visitor/ProductGrid'
import CompareStripLazy from '@/components/visitor/CompareStripLazy'
import SearchInsightBanner from '@/components/storefront-ai/SearchInsightBanner'
import RecentlyViewed from '@/components/visitor/RecentlyViewed'

// Each group is counted without its own filter so sibling brands/categories stay selectable.
function buildPageUrl(searchParams: Record<string, string | undefined>, page: number) {
  const params = new URLSearchParams()
  if (searchParams.category) params.set('category', searchParams.category)
  if (searchParams.brand) params.set('brand', searchParams.brand)
  if (searchParams.offer) params.set('offer', searchParams.offer)
  if (searchParams.search) params.set('search', searchParams.search)
  if (searchParams.sort) params.set('sort', searchParams.sort)
  if (searchParams.dir) params.set('dir', searchParams.dir)
  if (searchParams.order) params.set('order', searchParams.order)
  if (searchParams.minPrice) params.set('minPrice', searchParams.minPrice)
  if (searchParams.maxPrice) params.set('maxPrice', searchParams.maxPrice)
  if (searchParams.inStock) params.set('inStock', searchParams.inStock)
  if (searchParams.onSale) params.set('onSale', searchParams.onSale)
  if (searchParams.color) params.set('color', searchParams.color)
  if (searchParams.grade) params.set('grade', searchParams.grade)
  if (searchParams.material) params.set('material', searchParams.material)
  if (searchParams.finish) params.set('finish', searchParams.finish)
  if (searchParams.compliance) params.set('compliance', searchParams.compliance)
  if (searchParams.origin) params.set('origin', searchParams.origin)
  if (searchParams.minRating) params.set('minRating', searchParams.minRating)
  if (searchParams.variantType) params.set('variantType', searchParams.variantType)
  if (searchParams.variantValue) params.set('variantValue', searchParams.variantValue)
  if (searchParams.specKey) params.set('specKey', searchParams.specKey)
  if (searchParams.specValue) params.set('specValue', searchParams.specValue)
  if (page > 1) params.set('page', String(page))
  const qs = params.toString()
  return `/products${qs ? `?${qs}` : ''}`
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | undefined }>
}): Promise<Metadata> {
  const sp = await searchParams
  const search = sp.search?.trim()
  const page = Number(sp.page) > 1 ? Number(sp.page) : 1
  const filtered = Object.entries(sp).some(([k, v]) => !!v && !['page', 'sort', 'dir', 'order', 'layout'].includes(k) && !isTrackingParam(k))
  const t = await getTranslations('storefront.listing')
  // Filter and search combinations collapse onto /products; result pages stay out of the index.
  return listingMetadata({
    title: search ? t('meta.resultsTitle', { search }) : t('allProducts'),
    fallbackDescription: search ? t('meta.resultsDescription', { search }) : t('meta.description'),
    path: !filtered && page > 1 ? `/products?page=${page}` : '/products',
    noindex: !!search,
  })
}

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | undefined }>
}) {
  const resolvedSearchParams = await searchParams
  const t = await getTranslations('storefront.listing')
  const {
    products,
    total,
    page,
    start,
    end,
    gstEnabled,
    categories,
    brands,
    categoryBanners,
    facets,
    filterOffers,
  } = await buildListingModel(resolvedSearchParams)

  // Server-renders this page's product cards; later pages come from loadPage, appended on scroll
  // without touching the URL.
  // A Site Builder preview renders the draft's between-products sections on this first page.
  const { surface, draft } = await previewRows(resolvedSearchParams.preview, resolvedSearchParams.layout)
  const pagedItems = await productPageItems(products as any[], gstEnabled, { page: 'products', surface, pageNum: page, pageSize: LISTING_PAGE_SIZE, total, draft }, EAGER_CARDS)
  async function loadPage(p: number) {
    'use server'
    const next = await getListingProducts({ ...resolvedSearchParams, page: String(p) })
    const rows = await productPageItems(next.products as any[], next.gstEnabled, { page: 'products', surface, pageNum: p, pageSize: LISTING_PAGE_SIZE, total: next.total })
    return { rows, total: next.total }
  }

  const allCats = categories as any[]
  const mainCats = allCats.filter((c: any) => !c.parent_category_id)
  const subCats = allCats.filter((c: any) => c.parent_category_id)

  // The listing itself. With a Site Builder layout it is the page's `listing_main` block, with the store's blocks
  // above and below it; otherwise it is the page.
  const main = (
        <div className="container mx-auto px-4">
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 sm:gap-6 lg:gap-8">
            {/* Sidebar Filters — desktop only */}
            <aside className="hidden lg:block lg:col-span-1 py-6 sticky top-0 self-start max-h-screen overflow-y-auto">
              <FilterSidebar facets={facets} categories={allCats} offers={filterOffers} />
            </aside>

            {/* Products area */}
            <div className="lg:col-span-3 py-6">
              {/* Page heading */}
              <div className="mb-4">
                <h1 className="text-2xl md:text-3xl font-bold text-secondary-500 dark:text-foreground">{t('allProducts')}</h1>
              </div>
              {/* Compare strip */}
              <CompareStripLazy />

              {/* Profile-based insight banner */}
              <SearchInsightBanner
                activeBrands={(brands as any[])
                  .filter(
                    (b: any) =>
                      resolvedSearchParams.brand?.split(',').includes(String(b.id)) ||
                      resolvedSearchParams.brand?.split(',').includes(b.slug)
                  )
                  .map((b: any) => b.name)}
                activeCategories={(categories as any[])
                  .filter(
                    (c: any) =>
                      resolvedSearchParams.category?.split(',').includes(String(c.id)) ||
                      resolvedSearchParams.category?.split(',').includes(c.slug)
                  )
                  .map((c: any) => c.name)}
                resultCount={total}
              />

              {/* Products Grid */}
              {products.length > 0 ? (
                <ProductGrid
                  products={products as any[]}
                  gstEnabled={gstEnabled}
                  categoryBanners={categoryBanners as any[]}
                  total={total}
                  start={start}
                  end={end}
                  filterSlot={
                    <MobileFilterSheet
                      key="mobile-filters"
                      categories={allCats}
                      brands={brands as any[]}
                      facets={facets}
                      offers={filterOffers}
                    />
                  }
                  pagedItems={pagedItems}
                  loadPage={loadPage}
                  page={page}
                />
              ) : (
                <>
                  {/* Phones keep the filter sheet so a dead-end filter can be undone. */}
                  <div className="flex gap-2 mb-4 lg:hidden">
                    <MobileFilterSheet
                      categories={allCats}
                      brands={brands as any[]}
                      facets={facets}
                      offers={filterOffers}
                    />
                  </div>
                  <div className="bg-surface-elevated rounded-lg shadow-sm border border-border-default p-6 sm:p-12 text-center">
                    <svg
                      className="mx-auto h-24 w-24 text-foreground-muted mb-4"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={1}
                        d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4"
                      />
                    </svg>
                    <h3 className="text-xl font-semibold text-foreground mb-2">{t('noProductsFound')}</h3>
                    <p className="text-foreground-secondary mb-6">
                      {t('noProductsMatch')}
                    </p>
                    <Link
                      href="/products"
                      className="inline-block bg-accent-500 hover:bg-accent-600 text-white px-6 py-3 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-h-control max-md:py-1.5 rounded-lg font-semibold transition-colors"
                    >
                      {t('viewAllProducts')}
                    </Link>
                  </div>
                </>
              )}

              <RecentlyViewed title={t('recentlyViewed')} minItems={2} limit={6} />
            </div>
          </div>
        </div>
  )
  // A search uses the search-results layout when the store has one, else the products layout. An AI layout that
  // places ProductResults works from the listing parts alone; otherwise the listing renders as its core block.
  const params = { preview: resolvedSearchParams.preview, layout: resolvedSearchParams.layout }
  const searching = !!resolvedSearchParams.search?.trim()
  const searchPage = searching ? await renderPartsPage({ audience: 'store', page: 'search' }, params, 'search_main', main, ['ProductResults']) : null
  const { site, code, parts } = searchPage?.site ? searchPage : await renderPartsPage({ audience: 'store', page: 'products' }, params, 'listing_main', main, ['ProductResults'])

  return (
    <div className="bg-surface min-h-screen">
      <ListingPageParts
        data={{
          kind: searching ? 'search' : 'products',
          basePath: '/products',
          portal: 'storefront',
          productBase: '/products',
          products: products as any[],
          gstEnabled,
          total,
          page,
          pageSize: LISTING_PAGE_SIZE,
          pagedItems,
          loadPage,
          sections: { page: 'products', surface, pageNum: page, pageSize: LISTING_PAGE_SIZE, total, draft },
          categoryBanners: categoryBanners as any[],
          // Only AI code sections' Filters read these (the built-in listing passes its own).
          filters: code ? { facets, categories: allCats, brands: brands as any[], offers: filterOffers } : null,
          sortMenu: parts?.has('SortMenu'),
          grid: 'grid grid-flow-row-dense grid-cols-2 md:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-6',
          // What SearchQuery shows.
          search: searching ? { term: resolvedSearchParams.search!.trim().slice(0, 100), total } : null,
        }}
      >
        {site ?? main}
      </ListingPageParts>
    </div>
  )
}
