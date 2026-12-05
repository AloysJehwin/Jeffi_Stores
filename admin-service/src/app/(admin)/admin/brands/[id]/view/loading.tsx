import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingTable, PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingCard, LoadingEntitySplit, LoadingFields, LoadingRecentChanges } from '../../../products/_components/loading-parts'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  const price = t('categories.view.price')
  return (
    <PageLoading back={t('brands.title')} actions={1}>
      <LoadingKpis labels={[t('categories.view.totalProducts'), t('categories.overview.activeProducts'), t('categories.view.created')]} />
      <LoadingEntitySplit
        main={
          <div className="min-w-0 rounded-xl border border-border-default bg-surface-elevated">
            <h2 className="px-4 pb-3 pt-4 text-sm font-semibold uppercase tracking-wide text-foreground sm:px-5">{t('categories.labels.products')}</h2>
            <LoadingTable columns={[t('categories.view.product'), 'SKU', price, t('brands.labels.status')]} numeric={[price]} bare />
          </div>
        }
        aside={
          <>
            <LoadingCard title={t('brands.view.details')}>
              <LoadingFields cols={1} labels={[t('brands.labels.slug'), t('brands.labels.website'), t('brands.view.logo'), t('categories.policy.returns'), t('categories.policy.replacement')]} />
            </LoadingCard>
            <LoadingRecentChanges />
          </>
        }
      />
    </PageLoading>
  )
}
