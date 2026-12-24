import { getTranslations } from 'next-intl/server'
import { LoadingToolbar, PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingTabBar } from './_components/loading-parts'
import ProductsOverviewLoading from './_components/ProductsOverviewLoading'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'

export default async function Loading() {
  const t = await getTranslations('admin.commerce')
  const india = (await getStoreRegion().catch(() => INDIA_REGION)).isIndia
  return (
    <PageLoading title={t('products.page.title')} description={t('products.page.description')}>
      <LoadingTabBar tabs={[t('products.page.tabOverview'), t('products.page.title'), t('products.page.tabDrafts')]} actions={1} />
      <div className="space-y-4">
        <LoadingToolbar filters={1} />
        <ProductsOverviewLoading india={india} />
      </div>
    </PageLoading>
  )
}
