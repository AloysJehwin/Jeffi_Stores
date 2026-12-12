import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading, Sk } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('admin.packing')
  return (
    <PageLoading title={t('title')} description={t('description')}>
      <LoadingTabs tabs={[t('tabs.bench'), t('tabs.dispatch'), t('tabs.hold')]} />
      <div className="grid gap-4 lg:grid-cols-[16rem_1fr_20rem]">
        <Sk className="h-64 rounded-xl" />
        <Sk className="h-96 rounded-xl" />
        <Sk className="h-64 rounded-xl" />
      </div>
    </PageLoading>
  )
}
