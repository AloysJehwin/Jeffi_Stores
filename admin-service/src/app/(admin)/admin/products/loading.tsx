import { useTranslations } from 'next-intl'
import { LoadingToolbar, PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingPeriodBar, LoadingTabBar } from './_components/loading-parts'
import ProductsOverviewLoading from './_components/ProductsOverviewLoading'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('products.page.title')} description={t('products.page.description')}>
      <LoadingTabBar tabs={[t('products.page.tabOverview'), t('products.page.title'), t('products.page.tabDrafts')]} actions={1} />
      <div className="space-y-4">
        <LoadingPeriodBar />
        <LoadingToolbar filters={1} />
        <ProductsOverviewLoading />
      </div>
    </PageLoading>
  )
}
