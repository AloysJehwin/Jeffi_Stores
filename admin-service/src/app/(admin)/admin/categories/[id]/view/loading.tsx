import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingTable, PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingCard, LoadingEntitySplit, LoadingFields, LoadingRecentChanges } from '../../../products/_components/loading-parts'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  const price = t('categories.view.price')
  return (
    <PageLoading back={t('categories.title')} actions={1}>
      <LoadingKpis labels={[t('categories.view.totalProducts'), t('categories.labels.subcategories'), t('categories.view.displayOrder')]} />
      <LoadingEntitySplit
        main={
          <div className="min-w-0 rounded-xl border border-border-default bg-surface-elevated">
            <h2 className="px-4 pb-3 pt-4 text-sm font-semibold uppercase tracking-wide text-foreground sm:px-5">{t('categories.labels.products')}</h2>
            <LoadingTable columns={[t('categories.view.product'), 'SKU', price, t('categories.labels.status')]} numeric={[price]} bare />
          </div>
        }
        aside={
          <>
            <LoadingCard title={t('categories.view.details')}>
              <LoadingFields
                cols={1}
                labels={[t('categories.labels.slug'), t('categories.labels.parent'), t('categories.view.skuPrefix'), t('categories.view.googleCategory'), t('categories.view.icon'), t('categories.view.policySource'), t('categories.policy.returns'), t('categories.policy.replacement')]}
              />
            </LoadingCard>
            <LoadingRecentChanges />
          </>
        }
      />
    </PageLoading>
  )
}
