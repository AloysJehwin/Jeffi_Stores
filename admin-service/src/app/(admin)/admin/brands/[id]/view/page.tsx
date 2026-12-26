import { recordId } from '@/lib/admin/record-id'
import { notFound } from 'next/navigation'
import ShareMenu from '@/components/admin/share/ShareMenu'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { getAppRegion, getStoreFormatters } from '@/lib/i18n/store-formatters'
import { moneyText } from '@/lib/orders/store-money'
import { ProductLink } from '@/components/admin/product-preview/ProductPreview'
import CopySku from '@/components/ui/CopySku'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { queryOne, queryMany } from '@/lib/shared/db'
import { VARIANT_MIN_PRICE_SQL } from '@/lib/queries/shared'
import { Card, DetailHeader, EntityPage, Field, Fields, Kpi, StatusBadge, ACTIVE_STATUS, EmptyState, Badge } from '@/components/admin/kit'
import { ChangeLog } from '@/components/admin/change-log'
import { getAdminSession } from '@/lib/auth/admin-auth'
import { draftsForView } from '@/lib/admin/draft-branches'
import { brandDrafts } from '@/lib/catalog/brand-draft'
import EntityDrafts from '@/components/admin/drafts/EntityDrafts'
import { startBrandDraft } from './actions'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

export const dynamic = 'force-dynamic'

interface Brand {
  id: string
  name: string
  slug: string
  logo_url: string | null
  description: string | null
  website: string | null
  is_active: boolean
  created_at: string
  return_allowed: boolean
  return_window_days: number
  replacement_allowed: boolean
  replacement_window_days: number
}

interface ProductRow {
  id: string
  name: string
  sku: string
  is_active: boolean
  base_price: number
  has_variants: boolean
  variant_min_price: number | null
}

export default async function BrandViewPageDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ back?: string }>
}) {
  const id = recordId((await params).id)
  const { back } = await searchParams
  const host = await getHost()
  const backUrl = back && back.startsWith('/admin/brands') ? back : '/admin/brands'

  const brand = await queryOne<Brand>('SELECT * FROM brands WHERE id = $1', [id])
  if (!brand) notFound()

  const session = await getAdminSession()
  const me = session?.adminId ?? null
  const [drafts, products, counts] = await Promise.all([
    draftsForView(brandDrafts, id, me),
    queryMany<ProductRow>(
      `SELECT p.id, p.name, p.sku, p.is_active, p.base_price, p.has_variants, ${VARIANT_MIN_PRICE_SQL} AS variant_min_price
       FROM products p WHERE p.brand_id = $1 ORDER BY p.name LIMIT 20`,
      [id]
    ),
    queryOne<{ total: string; active: string }>(
      `SELECT COUNT(*)::text AS total,
        COUNT(*) FILTER (WHERE is_active)::text AS active
       FROM products WHERE brand_id = $1`,
      [id]
    ),
  ])

  const myDraft = drafts.find(d => d.authorId === me)
  const totalProducts = parseInt(counts?.total || '0', 10)
  const activeProducts = parseInt(counts?.active || '0', 10)
  const t = await getTranslations('admin.commerce')
  const tc = await getTranslations('common')
  const [f, region] = await Promise.all([getStoreFormatters(), getAppRegion()])
  // India keeps its rupee figure; abroad a price keeps its cents.
  const price = (v: number) => (region.isIndia ? moneyText(v, region.currency, f.number(v)) : f.money(v))
  // A product with options keeps its prices on them: the lowest, as the products list shows it.
  const rowPrice = (p: ProductRow) => (p.has_variants ? t('products.abroad.fromPrice', { price: price(Number(p.variant_min_price)) }) : price(Number(p.base_price)))
  const created = f.date(new Date(brand.created_at), { day: 'numeric', month: 'short', year: 'numeric' })

  return (
    <EntityPage
      header={
        <DetailHeader
          back={{ href: ap(backUrl, host), label: t('brands.title') }}
          media={
            brand.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={brand.logo_url} alt={brand.name} className="w-10 h-10 rounded-lg object-contain bg-surface-secondary flex-shrink-0" />
            ) : undefined
          }
          title={brand.name}
          status={
            <>
              <StatusBadge status={String(brand.is_active)} map={ACTIVE_STATUS} />
              {drafts.length > 0 && <Badge tone="amber">{drafts.length === 1 ? t('categories.edit.draftPending') : t('categories.view.draftCount', { count: drafts.length })}</Badge>}
            </>
          }
          subtitle={brand.description || undefined}
          identifiers={[{ label: t('categories.view.created'), value: created }]}
          actions={
            <>
            <ShareMenu record={{ kind: 'brand', id: brand.id }} title={brand.name} />
            <RequireWrite scope="brands">
            <form action={startBrandDraft.bind(null, id)}>
              <input type="hidden" name="_back" value={backUrl} />
              <button type="submit" className="control-md bg-accent-500 font-semibold text-white hover:bg-accent-600">
                {myDraft ? t('categories.view.editMyDraft') : tc('actions.edit')}
              </button>
            </form>
            </RequireWrite>
            </>
          }
        />
      }
      notices={drafts.length > 0 && (
        <RequireWrite scope="brands">
          <EntityDrafts drafts={drafts} start={startBrandDraft.bind(null, id)} back={backUrl} me={me} noun={t('brands.drafts.entity')} />
        </RequireWrite>
      )}
      kpis={
        <WidgetArea area="brands.detail.kpis">
          <Kpi label={t('categories.view.totalProducts')} value={f.number(totalProducts)} />
          <Kpi label={t('categories.overview.activeProducts')} value={f.number(activeProducts)} />
          <Kpi label={t('categories.view.created')} value={created} />
        </WidgetArea>
      }
      main={
        <Card
          title={t('categories.labels.products')}
          hint={totalProducts > 20 ? t('categories.view.showing', { total: totalProducts }) : t('categories.view.productCount', { count: totalProducts })}
          flush
        >
          {products.length === 0 ? (
            <EmptyState bare title={t('brands.view.noProducts')} />
          ) : (
            <>
              <ul className="md:hidden divide-y divide-border-default/60 border-y border-border-default">
                {products.map(p => (
                  <li key={p.id} className="px-4 py-3 flex items-start justify-between gap-3 sm:px-5">
                    <div className="min-w-0">
                      <ProductLink productId={p.id} title={p.name} className="block font-medium text-accent-500 hover:underline truncate">
                        {p.name}
                      </ProductLink>
                      <div className="mt-1 flex items-center gap-2 text-xs text-foreground-muted font-mono break-all">
                        {p.sku}
                        {p.sku && <CopySku sku={p.sku} />}
                      </div>
                    </div>
                    <div className="shrink-0 flex flex-col items-end gap-1">
                      <span className="font-semibold tabular-nums text-foreground text-sm">{rowPrice(p)}</span>
                      <StatusBadge status={String(p.is_active)} map={ACTIVE_STATUS} />
                    </div>
                  </li>
                ))}
              </ul>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-y border-border-default bg-surface-secondary/50 text-xs text-foreground-muted">
                      <th className="px-5 py-2.5 text-start font-medium">{t('categories.view.product')}</th>
                      {/* i18n-ignore */}
                      <th className="px-3 py-2.5 text-start font-medium">SKU</th>
                      <th className="px-3 py-2.5 text-end font-medium">{t('categories.view.price')}</th>
                      <th className="px-5 py-2.5 text-start font-medium">{t('brands.labels.status')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {products.map(p => (
                      <tr key={p.id} className="border-b border-border-default/60 last:border-0 hover:bg-surface-secondary/40">
                        <td className="px-5 py-2.5">
                          <ProductLink productId={p.id} className="font-medium text-accent-500 hover:underline">
                            {p.name}
                          </ProductLink>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs text-foreground-muted">
                          <span className="inline-flex items-center gap-1">
                            {p.sku}
                            {p.sku && <CopySku sku={p.sku} />}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-end font-semibold tabular-nums text-foreground">{rowPrice(p)}</td>
                        <td className="px-5 py-2.5">
                          <StatusBadge status={String(p.is_active)} map={ACTIVE_STATUS} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      }
      aside={
        <>
        <Card title={t('brands.view.details')}>
          <Fields cols={1}>
            <Field label={t('brands.labels.slug')} value={brand.slug} mono copy={brand.slug} />
            <Field
              label={t('brands.labels.website')}
              value={
                brand.website ? (
                  <a href={brand.website} target="_blank" rel="noopener noreferrer" className="text-accent-500 hover:underline break-all">
                    {brand.website.replace(/^https?:\/\//, '')}
                  </a>
                ) : null
              }
            />
            <Field label={t('brands.view.logo')} value={brand.logo_url ? t('brands.view.logoSet') : null} />
            <Field label={t('categories.policy.returns')} value={brand.return_allowed ? t('categories.policy.nDays', { days: brand.return_window_days }) : t('categories.policy.notAllowed')} />
            <Field label={t('categories.policy.replacement')} value={brand.replacement_allowed ? t('categories.policy.nDays', { days: brand.replacement_window_days }) : t('categories.policy.notAllowed')} />
          </Fields>
        </Card>
        <ChangeLog kind="brand" id={id} variant="compact" />
        </>
      }
    />
  )
}
