import type { Metadata } from 'next'
import { getLocale, getTranslations } from 'next-intl/server'
import Link from '@/components/i18n/LocaleLink'
import { queryMany, queryOne } from '@/lib/shared/db'
import { getStoreIdentity } from '@/lib/catalog/site-controls'
import { storeAddressLine } from '@/lib/catalog/brand'
import { listBrandsWithCounts } from '@/lib/catalog/storefront-counts'
import { withStoreName } from '@/lib/catalog/listing-seo'
import { shopperStorefrontContent } from '@/lib/i18n/content/site-content'
import CategoryOffer, { type OfferCategory } from '@/components/visitor/CategoryOffer'
import { renderSitePage } from '@/components/visitor/site/SitePage'
import { CATEGORY_LINK, contentLocaleForRequest, localizeRows } from '@/lib/i18n/content/overlay'

const TOP_BRANDS = 12

const clip = (text: string, max = 160) => {
  const t = text.replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t
}

export async function generateMetadata(): Promise<Metadata> {
  const [identity, content, t] = await Promise.all([getStoreIdentity(), shopperStorefrontContent(), getTranslations('marketing.about')])
  const description = clip(content.aboutCopy || content.metaDescription || '')
  return { title: withStoreName(t('title', { store: identity.name }), identity.name), ...(description ? { description } : {}) }
}

// The built-in About page says only what the store's own data says: its about copy, what it stocks and where to reach
// it. No stock claims ("24/7 support", "years of experience") that the store has not made itself.
export default async function AboutPage({ searchParams }: { searchParams: Promise<{ preview?: string; layout?: string }> }) {
  // The store's Site Builder About page when it has one (or its preview); else the built-in one below.
  const site = await renderSitePage({ audience: 'store', page: 'about' }, await searchParams)
  if (site) return site
  const [t, ts, identity, content, address, sourceRows, totals, brandRows, contentLocale, locale] = await Promise.all([
    getTranslations('marketing.about'),
    getTranslations('marketing.support'),
    getStoreIdentity(),
    shopperStorefrontContent(),
    storeAddressLine(),
    queryMany<{
      id: string
      name: string
      slug: string | null
      icon_name: string | null
      parent_category_id: string | null
      display_order: number | null
    }>(
      `SELECT id, name, slug, icon_name, parent_category_id, display_order
         FROM categories WHERE is_active = true
        ORDER BY display_order ASC NULLS LAST, name ASC`
    ).catch(() => []),
    queryOne<{ products: number }>(`SELECT count(*)::int AS products FROM products WHERE is_active = true`).catch(() => null),
    listBrandsWithCounts().catch(() => []),
    contentLocaleForRequest(),
    getLocale(),
  ])
  // Names and link slugs in the visitor's language; the slug here is only a link.
  const rows = await localizeRows(sourceRows, contentLocale, CATEGORY_LINK)

  const subsByParent = new Map<string, Array<{ id: string; name: string; slug: string | null }>>()
  for (const r of rows) {
    if (r.parent_category_id) {
      const list = subsByParent.get(r.parent_category_id) ?? []
      list.push({ id: r.id, name: r.name, slug: r.slug })
      subsByParent.set(r.parent_category_id, list)
    }
  }
  const categories: OfferCategory[] = rows
    .filter(r => !r.parent_category_id)
    .map(r => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      icon_name: r.icon_name,
      subcategories: subsByParent.get(r.id) ?? [],
    }))
  const stocked = brandRows.filter(b => Number(b.product_count) > 0)
  const topBrands = [...stocked].sort((a, b) => Number(b.product_count) - Number(a.product_count)).slice(0, TOP_BRANDS)
  const count = (n: number) => n.toLocaleString(locale)
  const stats = [
    { label: t('stats.products'), value: totals?.products ?? 0 },
    { label: t('stats.categories'), value: rows.length },
    { label: t('stats.brands'), value: stocked.length },
  ].filter(s => s.value > 0)
  const story = content.aboutCopy?.trim()
  const tagline = content.metaTagline?.trim()
  const hours = content.businessHours?.trim()

  return (
    <div className="bg-surface">
      <div className="bg-surface-elevated border-b border-border-default">
        <div className="container mx-auto px-4 py-4 sm:py-6 lg:py-8">
          <h1 className="ui-heading text-3xl md:text-4xl font-bold text-secondary-500 dark:text-foreground mb-2">
            {t('title', { store: identity.name })}
          </h1>
          {tagline && <p className="text-foreground-secondary">{tagline}</p>}
        </div>
      </div>

      <div className="container mx-auto px-4 py-12 space-y-8">
        {story && (
          <section className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6 lg:p-8">
            <h2 className="ui-heading text-2xl font-bold text-foreground mb-4">{t('whoWeAre')}</h2>
            <p className="text-foreground-secondary leading-relaxed whitespace-pre-line max-w-3xl">{story}</p>
          </section>
        )}

        <section className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6 lg:p-8">
          <h2 className="ui-heading text-2xl font-bold text-foreground mb-4">{t('offer')}</h2>
          {stats.length > 0 && (
            <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
              {stats.map(s => (
                <div key={s.label} className="rounded-lg border border-border-default bg-surface p-4">
                  <dt className="text-sm text-foreground-secondary">{s.label}</dt>
                  <dd className="text-2xl font-bold text-foreground">{count(s.value)}</dd>
                </div>
              ))}
            </dl>
          )}
          <CategoryOffer categories={categories} />
          <div className="mt-8 text-center">
            <Link
              href="/categories"
              className="ui-btn inline-flex items-center gap-2 bg-accent-500 hover:bg-accent-600 text-white px-8 py-3 rounded-lg font-semibold transition-colors"
            >
              {t('viewCategories')}
            </Link>
          </div>
        </section>

        {topBrands.length > 0 && (
          <section className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6 lg:p-8">
            <h2 className="ui-heading text-2xl font-bold text-foreground mb-4">{t('brandsTitle')}</h2>
            <ul className="flex flex-wrap gap-2">
              {topBrands.map(b => (
                <li key={b.id}>
                  <Link
                    href={`/brands/${b.slug}`}
                    className="inline-flex items-center gap-2 rounded-full border border-border-default bg-surface px-3 py-1.5 text-sm text-foreground hover:border-accent-500 transition-colors"
                  >
                    {b.name}
                    <span className="text-foreground-muted">{count(Number(b.product_count))}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6 lg:p-8">
          <h2 className="ui-heading text-2xl font-bold text-foreground mb-4">{ts('contactUs')}</h2>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            {identity.email && (
              <div>
                <dt className="text-foreground-muted mb-1">{ts('email')}</dt>
                <dd>
                  <a href={`mailto:${identity.email}`} className="font-medium text-foreground hover:text-accent-500 break-all">
                    {identity.email}
                  </a>
                </dd>
              </div>
            )}
            {identity.phone && (
              <div>
                <dt className="text-foreground-muted mb-1">{ts('phone')}</dt>
                <dd>
                  <a href={`tel:${identity.phone}`} className="font-medium text-foreground hover:text-accent-500">
                    {identity.phone}
                  </a>
                </dd>
              </div>
            )}
            {address && (
              <div>
                <dt className="text-foreground-muted mb-1">{ts('address')}</dt>
                <dd className="font-medium text-foreground whitespace-pre-line">{address}</dd>
              </div>
            )}
            {hours && (
              <div>
                <dt className="text-foreground-muted mb-1">{ts('hours')}</dt>
                <dd className="font-medium text-foreground whitespace-pre-line">{hours}</dd>
              </div>
            )}
          </dl>
          <div className="mt-6 flex flex-col sm:flex-row gap-3">
            <Link
              href="/support"
              className="ui-btn inline-flex justify-center bg-accent-500 hover:bg-accent-600 text-white px-6 py-2.5 rounded-lg font-semibold transition-colors"
            >
              {t('contact')}
            </Link>
            <Link
              href="/legal"
              className="ui-btn inline-flex justify-center border border-border-default bg-surface text-foreground hover:border-accent-500 px-6 py-2.5 rounded-lg font-semibold transition-colors"
            >
              {ts('legalTitle')}
            </Link>
            <Link
              href="/products"
              className="ui-btn inline-flex justify-center border border-border-default bg-surface text-foreground hover:border-accent-500 px-6 py-2.5 rounded-lg font-semibold transition-colors"
            >
              {t('browse')}
            </Link>
          </div>
        </section>
      </div>
    </div>
  )
}
