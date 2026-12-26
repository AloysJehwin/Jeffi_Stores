import { recordId } from '@/lib/admin/record-id'
import { notFound } from 'next/navigation'
import ShareMenu from '@/components/admin/share/ShareMenu'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { getAppRegion, getStoreFormatters } from '@/lib/i18n/store-formatters'
import { moneyText } from '@/lib/orders/store-money'
import { ProductLink } from '@/components/admin/product-preview/ProductPreview'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { queryOne, queryMany } from '@/lib/shared/db'
import { VARIANT_MIN_PRICE_SQL } from '@/lib/queries/shared'
import { localizeForStaff, STAFF_PRODUCT_ROW } from '@/lib/i18n/content/staff'
import { STAFF_CATEGORY_NAME, STAFF_CATEGORY_ROW } from '@/lib/i18n/content/staff-lists'
import CopySku from '@/components/ui/CopySku'
import { ACTIVE_STATUS, Badge, Card, DetailHeader, EmptyState, EntityPage, Field, Fields, Kpi, StatusBadge } from '@/components/admin/kit'
import { ChangeLog } from '@/components/admin/change-log'
import { getAdminSession } from '@/lib/auth/admin-auth'
import { draftsForView } from '@/lib/admin/draft-branches'
import { categoryDrafts } from '@/lib/catalog/category-draft'
import EntityDrafts from '@/components/admin/drafts/EntityDrafts'
import { startCategoryDraft } from './actions'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import Ltr from '@/components/ui/Ltr'

export const dynamic = 'force-dynamic'

interface Category {
  id: string
  name: string
  slug: string
  description: string | null
  image_url: string | null
  parent_category_id: string | null
  display_order: number
  is_active: boolean
  created_at: string
  sku_prefix: string | null
  google_product_category: string | null
  icon_name: string | null
  return_allowed: boolean | null
  return_window_days: number | null
  replacement_allowed: boolean | null
  replacement_window_days: number | null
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

interface SubRow {
  id: string
  name: string
  slug: string
  is_active: boolean
  display_order: number
}

export default async function CategoryViewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ back?: string }>
}) {
  const id = recordId((await params).id)
  const { back } = await searchParams
  const host = await getHost()
  const backUrl = back && back.startsWith('/admin/categories') ? back : '/admin/categories'

  const source = await queryOne<Category>('SELECT * FROM categories WHERE id = $1', [id])
  if (!source) notFound()
  const [category] = await localizeForStaff([source], STAFF_CATEGORY_ROW)

  const session = await getAdminSession()
  const me = session?.adminId ?? null
  const [drafts, sourceParent, sourceSubcategories, sourceProducts, counts] = await Promise.all([
    draftsForView(categoryDrafts, id, me),
    category.parent_category_id
      ? queryOne<{
          id: string
          name: string
          return_allowed: boolean | null
          return_window_days: number | null
          replacement_allowed: boolean | null
          replacement_window_days: number | null
        }>(
          'SELECT id, name, return_allowed, return_window_days, replacement_allowed, replacement_window_days FROM categories WHERE id = $1',
          [category.parent_category_id]
        )
      : Promise.resolve(null),
    queryMany<SubRow>(
      'SELECT id, name, slug, is_active, display_order FROM categories WHERE parent_category_id = $1 ORDER BY display_order, name',
      [id]
    ),
    queryMany<ProductRow>(
      `SELECT p.id, p.name, p.sku, p.is_active, p.base_price, p.has_variants, ${VARIANT_MIN_PRICE_SQL} AS variant_min_price
       FROM products p WHERE p.category_id = $1 ORDER BY p.name LIMIT 20`,
      [id]
    ),
    queryOne<{ total: string }>('SELECT COUNT(*)::text AS total FROM products WHERE category_id = $1', [id]),
  ])

  const [[parent = null], subcategories, products] = await Promise.all([
    localizeForStaff(sourceParent ? [sourceParent] : [], STAFF_CATEGORY_NAME),
    localizeForStaff(sourceSubcategories, STAFF_CATEGORY_NAME),
    localizeForStaff(sourceProducts, STAFF_PRODUCT_ROW),
  ])
  const myDraft = drafts.find(d => d.authorId === me)
  const totalProducts = parseInt(counts?.total || '0', 10)
  const isInherited = !!category.parent_category_id && category.return_allowed == null

  const effReturnAllowed = category.return_allowed ?? parent?.return_allowed ?? true
  const effReturnDays = category.return_window_days ?? parent?.return_window_days ?? 7
  const effReplaceAllowed = category.replacement_allowed ?? parent?.replacement_allowed ?? true
  const effReplaceDays = category.replacement_window_days ?? parent?.replacement_window_days ?? 7

  const t = await getTranslations('admin.commerce')
  const tc = await getTranslations('common')
  const [f, region] = await Promise.all([getStoreFormatters(), getAppRegion()])
  // India keeps its rupee figure; abroad a price keeps its cents.
  const price = (v: number) => (region.isIndia ? moneyText(v, region.currency, f.number(v)) : f.money(v))
  // A product with options keeps its prices on them: the lowest, as the products list shows it.
  const rowPrice = (p: ProductRow) => (p.has_variants ? t('products.abroad.fromPrice', { price: price(Number(p.variant_min_price)) }) : price(Number(p.base_price)))
  const created = f.date(new Date(category.created_at), { day: 'numeric', month: 'short', year: 'numeric' })
  const th = 'px-3 py-2.5 text-start font-medium'
  const statusChip = (active: boolean) => <StatusBadge status={String(active)} map={ACTIVE_STATUS} />

  return (
    <EntityPage
      header={
        <DetailHeader
          back={{ href: ap(backUrl, host), label: t('categories.title') }}
          title={category.name}
          status={
            <>
              <StatusBadge status={String(category.is_active)} map={{ true: { label: tc('status.active'), tone: 'green' }, false: { label: tc('status.inactive'), tone: 'red' } }} />
              <Badge tone="blue">{category.parent_category_id ? t('categories.view.subcategory') : t('categories.view.main')}</Badge>
              {drafts.length > 0 && <Badge tone="amber">{drafts.length === 1 ? t('categories.edit.draftPending') : t('categories.view.draftCount', { count: drafts.length })}</Badge>}
            </>
          }
          subtitle={category.description || undefined}
          identifiers={[{ label: t('categories.view.created'), value: created }]}
          actions={
            <>
            <ShareMenu record={{ kind: 'category', id: category.id }} title={category.name} />
            <RequireWrite scope="categories">
            <form action={startCategoryDraft.bind(null, id)}>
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
        <RequireWrite scope="categories">
          <EntityDrafts drafts={drafts} start={startCategoryDraft.bind(null, id)} back={backUrl} me={me} noun={t('categories.drafts.entity')} />
        </RequireWrite>
      )}
      kpis={
        <WidgetArea area="categories.detail.kpis">
          <Kpi label={t('categories.view.totalProducts')} value={f.number(totalProducts)} />
          <Kpi label={t('categories.labels.subcategories')} value={f.number(subcategories.length)} />
          <Kpi label={t('categories.view.displayOrder')} value={String(category.display_order)} />
        </WidgetArea>
      }
      main={
        <>
          {subcategories.length > 0 && (
            <Card title={t('categories.labels.subcategories')} hint={`${subcategories.length}`} flush>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-y border-border-default bg-surface-secondary/50 text-xs text-foreground-muted">
                      <th className={`${th} ps-4 sm:ps-5`}>{t('categories.view.name')}</th>
                      <th className={`${th} hidden sm:table-cell`}>{t('categories.labels.slug')}</th>
                      <th className={`${th} text-end`}>{t('categories.labels.order')}</th>
                      <th className={`${th} pe-4 sm:pe-5`}>{t('categories.labels.status')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {subcategories.map(s => (
                      <tr key={s.id} className="border-b border-border-default/60 last:border-0 hover:bg-surface-secondary/40">
                        <td className="py-2.5 ps-4 pe-3 sm:ps-5">
                          <Link href={ap(`/admin/categories/${s.id}`, host)} className="font-medium text-accent-500 hover:underline">
                            {s.name}
                          </Link>
                        </td>
                        <td className="hidden px-3 py-2.5 font-mono text-xs text-foreground-muted [overflow-wrap:anywhere] sm:table-cell"><Ltr>{s.slug}</Ltr></td>
                        <td className="px-3 py-2.5 text-end text-foreground-muted tabular-nums">{s.display_order}</td>
                        <td className="py-2.5 ps-3 pe-4 sm:pe-5">{statusChip(s.is_active)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          <Card
            title={t('categories.labels.products')}
            hint={totalProducts > 20 ? t('categories.view.showing', { total: totalProducts }) : t('categories.view.productCount', { count: totalProducts })}
            flush
          >
            {products.length === 0 ? (
              <EmptyState bare title={t('categories.view.noProducts')} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-y border-border-default bg-surface-secondary/50 text-xs text-foreground-muted">
                      <th className={`${th} ps-4 sm:ps-5`}>{t('categories.view.product')}</th>
                      {/* i18n-ignore */}
                      <th className={`${th} hidden sm:table-cell`}>SKU</th>
                      <th className={`${th} text-end`}>{t('categories.view.price')}</th>
                      <th className={`${th} pe-4 sm:pe-5`}>{t('categories.labels.status')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {products.map(p => (
                      <tr key={p.id} className="border-b border-border-default/60 last:border-0 hover:bg-surface-secondary/40">
                        <td className="py-2.5 ps-4 pe-3 sm:ps-5">
                          <ProductLink productId={p.id} className="font-medium text-accent-500 hover:underline">
                            {p.name}
                          </ProductLink>
                          {p.sku && <span className="mt-0.5 block font-mono text-xs text-foreground-muted [overflow-wrap:anywhere] sm:hidden"><Ltr>{p.sku}</Ltr></span>}
                        </td>
                        <td className="hidden whitespace-nowrap px-3 py-2.5 font-mono text-xs text-foreground-muted sm:table-cell">
                          <span className="inline-flex items-center gap-1">
                            {p.sku}
                            {p.sku && <CopySku sku={p.sku} />}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-end font-semibold tabular-nums text-foreground">{rowPrice(p)}</td>
                        <td className="py-2.5 ps-3 pe-4 sm:pe-5">{statusChip(p.is_active)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      }
      aside={
        <>
        <Card title={t('categories.view.details')}>
          <Fields cols={1}>
            <Field label={t('categories.labels.slug')} value={category.slug} mono copy={category.slug} />
            <Field
              label={t('categories.labels.parent')}
              value={
                parent ? (
                  <Link href={ap(`/admin/categories/${parent.id}`, host)} className="text-accent-500 hover:underline">
                    {parent.name}
                  </Link>
                ) : (
                  t('categories.view.topLevel')
                )
              }
            />
            <Field label={t('categories.view.skuPrefix')} value={category.sku_prefix || null} />
            <Field label={t('categories.view.googleCategory')} value={category.google_product_category || null} />
            <Field label={t('categories.view.icon')} value={category.icon_name || null} />
            <Field label={t('categories.view.policySource')} value={isInherited ? <Badge tone="blue">{parent?.name != null ? t('categories.policy.inheritedFromName', { name: parent.name }) : t('categories.policy.inheritedFromParent')}</Badge> : t('categories.view.overridden')} />
            <Field label={t('categories.policy.returns')} value={effReturnAllowed ? t('categories.policy.nDays', { days: effReturnDays }) : t('categories.policy.notAllowed')} />
            <Field label={t('categories.policy.replacement')} value={effReplaceAllowed ? t('categories.policy.nDays', { days: effReplaceDays }) : t('categories.policy.notAllowed')} />
          </Fields>
        </Card>
        <ChangeLog kind="category" id={id} variant="compact" />
        </>
      }
    />
  )
}
