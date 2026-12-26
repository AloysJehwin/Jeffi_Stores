import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import { LoadingOverview, LoadingTableCard } from '../products/_components/loading-parts'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  const numeric = [t('categories.labels.products'), t('categories.overview.stock'), t('categories.overview.sales'), t('categories.overview.vsPrev'), t('categories.overview.margin')]
  return (
    <PageLoading title={t('brands.title')} description={t('brands.description')} actions={1}>
      <LoadingTabs tabs={[t('brands.tabs.overview'), t('brands.title'), t('brands.tabs.drafts')]} period tools={<Sk className="h-control w-control rounded-lg" />} />
      <LoadingOverview
        kpis={[t('brands.overview.activeGroups'), t('categories.overview.activeProducts'), t('categories.overview.stockValue'), t('categories.overview.sales'), t('categories.overview.empty'), t('categories.overview.unused')]}
        panel={<LoadingTableCard title={t('brands.overview.topBySales')} columns={[t('brands.labels.brand'), ...numeric]} numeric={numeric} section />}
      />
    </PageLoading>
  )
}
