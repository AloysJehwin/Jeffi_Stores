import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import { LoadingOverview, LoadingTableCard } from '../products/_components/loading-parts'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  const numeric = [t('categories.labels.products'), t('categories.overview.stock'), t('categories.overview.sales'), t('categories.overview.vsPrev'), t('categories.overview.margin')]
  return (
    <PageLoading title={t('categories.title')} description={t('categories.description')} actions={1}>
      <LoadingTabs tabs={[t('categories.tabs.overview'), t('categories.title'), t('categories.tabs.drafts')]} period tools={<Sk className="h-control w-control rounded-lg" />} />
      <LoadingOverview
        kpis={[t('categories.overview.activeGroups'), t('categories.overview.activeProducts'), t('categories.overview.stockValue'), t('categories.overview.sales'), t('categories.overview.empty'), t('categories.overview.unused')]}
        panel={<LoadingTableCard title={t('categories.overview.topBySales')} columns={[t('categories.labels.category'), ...numeric]} numeric={numeric} section />}
      />
    </PageLoading>
  )
}
