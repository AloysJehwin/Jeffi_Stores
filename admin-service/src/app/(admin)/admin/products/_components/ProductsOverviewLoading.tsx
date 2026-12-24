import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingSection, Sk } from '@/components/admin/kit/skeleton'
import { LoadingAttention, LoadingTableCard } from './loading-parts'

export type Issue = 'no_price' | 'no_image' | 'no_hsn' | 'no_gst' | 'no_cost' | 'no_description' | 'out_of_stock'

/** Catalogue health checks, also used by the loaded overview. HSN codes and GST rates matter only on India's invoices. */
export function useIssues(india = true): { id: Issue; label: string }[] {
  const t = useTranslations('admin.commerce')
  const all: { id: Issue; label: string }[] = [
    { id: 'no_price', label: t('products.issues.noPrice') },
    { id: 'no_image', label: t('products.issues.noImage') },
    { id: 'no_hsn', label: t('products.issues.noHsn') },
    { id: 'no_gst', label: t('products.issues.noGst') },
    { id: 'no_cost', label: t('products.issues.noCost') },
    { id: 'no_description', label: t('products.issues.noDescription') },
    { id: 'out_of_stock', label: t('products.issues.outOfStock') },
  ]
  return india ? all : all.filter(i => i.id !== 'no_hsn' && i.id !== 'no_gst')
}

/** The products overview body (below the period bar and filters) while its data loads. */
export default function ProductsOverviewLoading({ india = true }: { india?: boolean }) {
  const t = useTranslations('admin.commerce')
  const issues = useIssues(india)
  const product = t('products.columns.product')
  const units = t('products.overview.units')
  const sales = t('products.overview.sales')
  const vsPrev = t('products.overview.vsPrev')
  const margin = t('products.overview.margin')
  const views = t('products.overview.views')
  const orders = t('products.overview.orders')
  const viewToOrder = t('products.overview.viewToOrder')
  const from = t('products.overview.from')
  const to = t('products.overview.to')
  const change = t('products.overview.change')
  return (
    <div className="space-y-4">
      <LoadingKpis labels={[t('products.overview.productSales'), t('products.overview.unitsSold'), t('products.overview.productViews'), t('products.overview.grossMargin'), t('products.overview.catalogueComplete'), t('products.overview.repriced')]} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <LoadingAttention />
        <LoadingChart title={t('products.overview.productSales')} height="h-40" />
      </div>
      <LoadingSection title={t('products.overview.catalogueHealth')}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {issues.map(({ id, label }) => (
            <div key={id} className="min-w-0 space-y-2 rounded-lg border border-border-default bg-surface p-3">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-xs text-foreground-muted">{label}</p>
                <Sk className="h-5 w-8" />
              </div>
              <Sk className="h-3 w-16" />
            </div>
          ))}
        </div>
      </LoadingSection>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <LoadingTableCard title={t('products.overview.topSellers')} columns={[product, units, sales, vsPrev, margin]} numeric={[units, sales, vsPrev, margin]} section />
        <LoadingTableCard title={t('products.overview.mostViewed')} columns={[product, views, orders, viewToOrder]} numeric={[views, orders, viewToOrder]} section />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <LoadingTableCard title={t('products.overview.neverSold')} columns={[product, views, t('products.overview.listed')]} numeric={[views]} section />
        <LoadingTableCard title={t('products.overview.recentlyAdded')} columns={[product, t('products.columns.status'), t('products.overview.added')]} section />
      </div>
      <LoadingTableCard title={t('products.overview.priceChanges')} columns={[product, from, to, change, t('products.overview.source'), t('products.overview.when')]} numeric={[from, to, change]} section />
    </div>
  )
}
