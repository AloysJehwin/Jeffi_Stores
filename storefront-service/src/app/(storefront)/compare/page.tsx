import { notFound } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { formatMoney } from '@jeffi/i18n'
import Link from '@/components/i18n/LocaleLink'
import { localeRedirect } from '@/lib/i18n/redirect'
import { queryMany, queryOne } from '@/lib/shared/db'
import {
  VARIANT_MIN_PRICE_INCL_GST_SQL,
  VARIANT_MIN_PRICE_EX_GST_SQL,
  soldAsSql,
  VARIANT_MIN_MRP_SQL,
  VARIANT_STOCK_TOTAL_SQL,
  PRIOR_PRICE_SQL,
} from '@/lib/queries'
import { getFeatureFlags, getStoreIdentity } from '@/lib/catalog/site-controls'
import { pickUnitPrice } from '@/lib/catalog/pricing'
import { rowPrior } from '@/lib/catalog/prior-price-shared'
import PriorPriceNote from '@/components/shared/PriorPrice'
import PackNote, { CardPrice } from '@/components/visitor/PackNote'
import type { Metadata } from 'next'
import CompareChangeButton from '@/components/visitor/CompareChangeButton'
import CompareAddButton from '@/components/visitor/CompareAddButton'
import { round2 } from '@/lib/catalog/gst'
import { publicProducts } from '@/lib/catalog/public-product'
import { renderUtilityPage } from '@/components/visitor/site/code/parts/utility/site-page'
import { cardNodes, type CardNodes } from '@/components/visitor/site/code/parts/utility/cards'
import { contentLocaleForRequest } from '@/lib/i18n/content/overlay'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { localizeProductCards } from '@/lib/i18n/content/entities/catalog-read'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const [identity, t] = await Promise.all([getStoreIdentity(), getTranslations('storefront.compare.page')])
  return { title: t('metaTitle', { store: identity.name }) }
}

async function getProductsByIds(ids: string[], gstEnabled: boolean) {
  if (!ids.length) return []
  const placeholders = ids.map((_, i) => `$${i + 1}`).join(', ')
  const MIN_PRICE_SQL = gstEnabled ? VARIANT_MIN_PRICE_INCL_GST_SQL : VARIANT_MIN_PRICE_EX_GST_SQL
  return queryMany(
    `
    SELECT p.*,
      json_build_object('id', b.id, 'name', b.name) AS brands,
      json_build_object('id', c.id, 'name', c.name, 'slug', c.slug) AS categories,
      COALESCE(
        (SELECT json_agg(pi ORDER BY pi.display_order)
         FROM product_images pi WHERE pi.product_id = p.id),
        '[]'::json
      ) AS product_images,
      ${MIN_PRICE_SQL} AS variant_min_price,
      ${soldAsSql(gstEnabled)} AS sold_as,
      ${VARIANT_MIN_MRP_SQL} AS variant_min_mrp, ${PRIOR_PRICE_SQL} AS prior_price,
      ${VARIANT_STOCK_TOTAL_SQL} AS variant_stock_total
    FROM products p
    LEFT JOIN brands b ON p.brand_id = b.id
    LEFT JOIN categories c ON p.category_id = c.id
    WHERE p.id IN (${placeholders}) AND p.is_active = true
  `,
    ids
  ).then(publicProducts)
}

async function getDefaultCompareIds(seedId?: string): Promise<string[]> {
  // If a seed product is provided, get same-category products first
  if (seedId) {
    const seed = await queryOne<{ category_id: string }>(
      `SELECT category_id FROM products WHERE id = $1 AND is_active = true`,
      [seedId]
    )
    if (seed?.category_id) {
      const related = await queryMany<{ id: string }>(
        `SELECT p.id FROM products p
         WHERE p.is_active = true AND p.category_id = $1 AND p.id != $2
         ORDER BY p.created_at DESC LIMIT 3`,
        [seed.category_id, seedId]
      )
      const ids = [seedId, ...related.map((r: any) => r.id)]
      if (ids.length >= 2) return ids.slice(0, 4)
    }
  }
  // Fallback: most recently added active products
  const recent = await queryMany<{ id: string }>(
    `SELECT id FROM products WHERE is_active = true ORDER BY created_at DESC LIMIT 4`,
    []
  )
  return recent.map((r: any) => r.id)
}

function specRows(t: ReturnType<typeof useTranslations>): { id: string; label: string; key: (p: any) => string | null }[] {
  return [
    { id: 'brand', label: t('product.specs.labels.brand'), key: p => p.brands?.name ?? null },
    { id: 'category', label: t('compare.specs.category'), key: p => p.categories?.name ?? null },
    { id: 'material', label: t('product.specs.labels.material'), key: p => p.material ?? null },
    { id: 'finish', label: t('product.specs.labels.finish'), key: p => p.finish ?? null },
    { id: 'variantType', label: t('compare.specs.variantType'), key: p => p.variant_type ?? null },
    { id: 'subVariant', label: t('compare.specs.subVariant'), key: p => p.sub_variant_type ?? null },
    { id: 'condition', label: t('product.specs.labels.condition'), key: p => p.condition ?? null },
    { id: 'color', label: t('product.specs.labels.color'), key: p => p.color ?? null },
    { id: 'weight', label: t('compare.specs.weight'), key: p => (p.weight != null ? `${p.weight} ${p.weight_unit ?? 'kg'}` : null) },
    { id: 'netWeight', label: t('compare.specs.netWeight'), key: p => (p.net_weight_grams != null ? `${p.net_weight_grams} g` : null) },
    { id: 'volume', label: t('product.specs.labels.volume'), key: p => (p.volume_ml != null ? `${p.volume_ml} ml` : null) },
    {
      id: 'packageDims',
      label: t('compare.specs.packageDims'),
      key: p => {
        const parts = [p.length_cm, p.breadth_cm, p.height_cm].filter((v: any) => v != null)
        if (!parts.length) return null
        return parts.join(' × ') + ` ${p.length_unit ?? 'cm'}`
      },
    },
    { id: 'packageType', label: t('compare.specs.packageType'), key: p => p.package_type ?? null },
    { id: 'origin', label: t('compare.specs.origin'), key: p => p.country_of_origin ?? null },
    {
      id: 'warranty',
      label: t('product.specs.labels.warranty'),
      key: p => {
        if (p.warranty_months == null) return null
        const span = t('product.specs.months', { count: Number(p.warranty_months) })
        return p.warranty_type ? t('product.specs.withType', { span, type: p.warranty_type }) : span
      },
    },
    { id: 'compliance', label: t('product.specs.labels.compliance'), key: p => p.compliance_standard ?? null },
    { id: 'safetyRating', label: t('compare.specs.safetyRating'), key: p => p.safety_rating ?? null },
    { id: 'certifications', label: t('product.specs.labels.certifications'), key: p => (p.certifications as string[] | null)?.join(', ') || null },
    {
      id: 'hazards',
      label: t('compare.specs.hazards'),
      key: p =>
        [
          p.fragile && t('product.specs.flags.fragile'),
          p.hazardous && t('product.specs.flags.hazardous'),
          p.flammable && t('product.specs.flags.flammable'),
        ].filter(Boolean).join(', ') || null,
    },
    { id: 'hsnCode', label: t('compare.specs.hsnCode'), key: p => p.hsn_code ?? null },
    { id: 'gst', label: 'GST', key: p => (p.gst_percentage != null ? `${parseFloat(String(p.gst_percentage))}%` : null) },
    { id: 'mpn', label: 'MPN', key: p => p.mpn ?? null },
    { id: 'gtin', label: 'GTIN / EAN', key: p => p.gtin ?? null },
    { id: 'barcode', label: t('compare.specs.barcode'), key: p => p.barcode ?? null },
    { id: 'isbn', label: 'ISBN', key: p => p.isbn ?? null },
    { id: 'asin', label: 'ASIN', key: p => p.asin ?? null },
  ]
}

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<{ ids?: string; seed?: string; preview?: string; layout?: string }>
}) {
  const { ids: idsParam, seed, preview, layout } = await searchParams
  let ids = (idsParam ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .slice(0, 4)

  if (ids.length < 2) {
    const fallbackIds = await getDefaultCompareIds(seed || undefined)
    if (fallbackIds.length >= 2) {
      // A Site Builder preview keeps its token (and layout) through the redirect.
      const keep = preview ? `&preview=${encodeURIComponent(preview)}${layout ? `&layout=${encodeURIComponent(layout)}` : ''}` : ''
      await localeRedirect(`/compare?ids=${fallbackIds.join(',')}${keep}`)
    }
    // No products in DB at all
    const t = await getTranslations('storefront')
    return (
      <div className="bg-surface min-h-screen flex items-center justify-center">
        <div className="text-center space-y-3">
          <p className="text-foreground-muted">{t('compare.page.none')}</p>
          <Link href="/products" className="relative hit-44 text-accent-500 hover:underline text-sm">
            {t('listing.browseProducts')}
          </Link>
        </div>
      </div>
    )
  }

  const [{ gstEnabled }, region] = await Promise.all([getFeatureFlags(), getStoreRegion()])
  const rawProducts = await localizeProductCards(await getProductsByIds(ids, gstEnabled), await contentLocaleForRequest())
  // Preserve order from URL
  const products = ids.map(id => rawProducts.find((p: any) => p.id === id)).filter(Boolean) as any[]

  if (products.length < 2) notFound()

  const colCount = products.length

  // An AI-designed compare page places the table itself (<CompareTable />), its products drawn as the site's product
  // cards; a Site Builder compare page holds it in its `compare_main` block; otherwise it is the page.
  const view = { products, ids, gstEnabled, currency: region.currency, india: region.isIndia }
  const site = await renderUtilityPage({ audience: 'store', page: 'compare' }, { preview, layout }, {
    part: 'CompareTable',
    core: <CompareCards {...view} />,
    block: { compare_main: <CompareView {...view} /> },
  })
  return site ?? <CompareView {...view} />
}

type CompareProps = { products: any[]; ids: string[]; gstEnabled: boolean; currency: string; india: boolean }

/** The table with its products as the site's product cards (the store's ProductCard when it has none). */
async function CompareCards(props: CompareProps) {
  return <CompareView {...props} cards={await cardNodes(props.products, props.gstEnabled)} />
}

/** The comparison under its heading; with `cards` (an AI design, which writes the heading) the table alone. */
function CompareView({ products, ids, gstEnabled, currency, india, cards }: CompareProps & { cards?: CardNodes }) {
  const t = useTranslations('storefront')
  const locale = useLocale()
  const money = (amount: number) => formatMoney(amount, { currency, locale })
  return (
    <div className={cards ? 'bg-surface' : 'bg-surface min-h-screen'}>
      {/* Breadcrumb */}
      {!cards && (
      <div className="bg-surface-elevated border-b border-border-default">
        <div className="container mx-auto px-4 py-4">
          <nav className="flex flex-wrap items-center gap-2 text-sm">
            <Link href="/" className="text-foreground-muted hover:text-accent-500">
              {t('product.breadcrumb.home')}
            </Link>
            <span className="text-foreground-muted">/</span>
            <Link href="/products" className="text-foreground-muted hover:text-accent-500">
              {t('product.breadcrumb.products')}
            </Link>
            <span className="text-foreground-muted">/</span>
            <span className="text-foreground font-medium">{t('compare.page.crumb')}</span>
          </nav>
        </div>
      </div>
      )}

      <div className="container mx-auto px-4 py-6 sm:py-8">
        {cards?.styles}
        {(!cards || products.length < 4) && (
        <div className={`flex flex-wrap items-center gap-3 mb-6 ${cards ? 'justify-end' : 'justify-between'}`}>
          {!cards && <h1 className="ui-heading text-2xl font-bold text-foreground">{t('compare.page.title')}</h1>}
          {products.length < 4 && (
            <CompareAddButton currentIds={ids} categoryId={(products[0] as any)?.category_id ?? null} />
          )}
        </div>
        )}

        <div className="ui-card bg-surface-elevated rounded-xl border border-border-default shadow-sm overflow-x-auto">
          <table className="w-full min-w-[640px]">
            <thead>
              <tr className="border-b border-border-default">
                {/* Label column */}
                <th className="sticky start-0 z-[1] w-28 sm:w-44 p-3 sm:p-4 text-start text-xs font-semibold text-foreground-muted uppercase tracking-wide bg-surface-secondary" />
                {products.map((p: any, i: number) => {
                  const card = cards?.nodes[p.id]
                  if (card) {
                    const stocked = p.has_variants ? Number(p.variant_stock_total ?? 0) > 0 : p.stock_status !== 'Out of Stock'
                    return (
                      <th key={p.id} className="min-w-[160px] sm:min-w-[190px] p-4 text-start align-top">
                        <div className="space-y-2">
                          {card}
                          <span
                            className={`ui-badge inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full ${stocked ? 'bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400' : 'bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400'}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${stocked ? 'bg-green-500' : 'bg-red-500'}`} />
                            {stocked ? t('product.stock.inStock') : t('product.stock.outOfStock')}
                          </span>
                          <CompareChangeButton productId={p.id} currentIds={ids} categoryId={p.category_id} />
                        </div>
                      </th>
                    )
                  }
                  const img = p.product_images?.find((x: any) => x.is_primary) || p.product_images?.[0]
                  const price =
                    p.has_variants && p.variant_min_price
                      ? Number(p.variant_min_price)
                      : pickUnitPrice(
                          {
                            inclusive: Number(p.base_price),
                            exGst: p.price_ex_gst != null ? Number(p.price_ex_gst) : undefined,
                          },
                          gstEnabled
                        )
                  const rawMrp = p.mrp ? Number(p.mrp) : p.variant_min_mrp ? Number(p.variant_min_mrp) : null
                  const gstRate = Number(p.gst_percentage ?? 0)
                  const mrp =
                    !gstEnabled && rawMrp != null && gstRate > 0 ? round2(rawMrp / (1 + gstRate / 100)) : rawMrp
                  const inStock = p.has_variants
                    ? Number(p.variant_stock_total ?? 0) > 0
                    : p.stock_status !== 'Out of Stock'

                  return (
                    <th key={p.id} className="p-4 text-start align-top">
                      <div className="space-y-2">
                        {/* Image */}
                        <div className="w-full aspect-square max-w-[120px] mx-auto rounded-lg border border-border-default bg-surface-secondary overflow-hidden">
                          {img ? (
                            <img
                              src={img.thumbnail_url || img.image_url}
                              alt={p.name}
                              className="w-full h-full object-contain p-2"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center">
                              <svg
                                className="w-10 h-10 text-foreground-muted"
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
                        {/* Name */}
                        <Link
                          href={`/products/${p.slug}`}
                          className="block text-sm font-semibold text-foreground hover:text-accent-500 leading-snug line-clamp-2"
                        >
                          {p.name}
                        </Link>
                        {/* Price */}
                        <div>
                          <span className="text-base font-bold text-primary-600 dark:text-primary-400">
                            <CardPrice amount={price} hasVariants={p.has_variants} pack={p.pack} />
                          </span>
                          {mrp && mrp > price && (
                            <span className="ms-1.5 text-xs text-foreground-muted line-through">
                              {money(mrp)}
                            </span>
                          )}
                          <PackNote pack={p.pack} />
                          {mrp && mrp > price && <PriorPriceNote compact prior={rowPrior(p, gstEnabled, price)} className="mt-0.5 font-normal" />}
                        </div>
                        {/* Stock */}
                        <span
                          className={`ui-badge inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full ${inStock ? 'bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400' : 'bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400'}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${inStock ? 'bg-green-500' : 'bg-red-500'}`} />
                          {inStock ? t('product.stock.inStock') : t('product.stock.outOfStock')}
                        </span>
                        {/* Change button (client) */}
                        <CompareChangeButton productId={p.id} currentIds={ids} categoryId={p.category_id} />
                      </div>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {/* GST rates and HSN codes are Indian, so stores abroad leave those rows out. */}
              {specRows(t).filter(row => india || !['gst', 'hsnCode'].includes(row.id)).map(({ id, label, key }, rowIdx) => {
                const values = products.map((p: any) => key(p))
                if (values.every(v => v == null)) return null
                const base = values[0]
                const hasDiff = values.some(v => v !== base)

                return (
                  <tr
                    key={id}
                    className={`border-b border-border-default last:border-0 ${rowIdx % 2 === 0 ? 'bg-surface' : 'bg-surface-elevated'}`}
                  >
                    <td className="sticky start-0 z-[1] p-3 sm:p-4 text-xs font-semibold text-foreground-muted uppercase tracking-wide bg-surface-secondary align-top max-sm:break-words sm:whitespace-nowrap">
                      {label}
                    </td>
                    {products.map((p: any, colIdx: number) => {
                      const val = key(p)
                      const isDiff = hasDiff && colIdx > 0 && val !== base
                      return (
                        <td
                          key={p.id}
                          className={`p-4 text-sm text-foreground align-top ${isDiff ? 'bg-amber-50 dark:bg-amber-900/10' : ''}`}
                        >
                          {val != null ? <bdi>{val}</bdi> : <span className="text-foreground-muted">—</span>}
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        <div className="mt-6 text-center">
          <Link href="/products" className="relative hit-44 text-sm text-accent-500 hover:underline">
            {t('compare.page.back')}
          </Link>
        </div>
      </div>
    </div>
  )
}
