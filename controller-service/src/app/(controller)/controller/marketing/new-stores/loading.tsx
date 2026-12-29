import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import { SPANS } from '@controller/lib/marketing/new-stores/model'
import NewStoresLoading from './_components/NewStoresLoading'

export default function Loading() {
  const t = useTranslations('controller.marketing.newStores')
  return (
    <PageLoading title={t('title')} description={t('description')} actions={1}>
      {/* i18n-keys: controller.marketing.newStores.spans.* */}
      <LoadingTabs tabs={SPANS.map(s => t(`spans.${s}`))} active={0} />
      <NewStoresLoading />
    </PageLoading>
  )
}
