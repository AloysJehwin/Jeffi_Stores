import { getTranslations } from 'next-intl/server'
import { LoadingTabs, LoadingToolbar, PageLoading } from '@/components/admin/kit/skeleton'
import ProductsOverviewLoading from './_components/ProductsOverviewLoading'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'

export default async function Loading() {
  const t = await getTranslations('admin.commerce')
  const india = (await getStoreRegion().catch(() => INDIA_REGION)).isIndia
  return (
    <PageLoading title={t('products.page.title')} description={t('products.page.description')} actions={1}>
      <LoadingTabs tabs={[t('products.page.tabOverview'), t('products.page.title'), t('products.page.tabDrafts')]} period />
      <div className="space-y-4">
        <LoadingToolbar filters={1} />
        <ProductsOverviewLoading india={india} />
      </div>
    </PageLoading>
  )
}
