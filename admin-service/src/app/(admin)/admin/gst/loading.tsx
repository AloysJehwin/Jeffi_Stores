import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import { GstKpisSkeleton, GstTabSkeleton } from './_components/GstSkeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('gst.title')} description={t('gst.description')} actions={2}>
      <LoadingTabs tabs={['GSTR-1', 'GSTR-3B', t('gst.tabs.irn'), t('gst.tabs.itc')]} period />
      <GstKpisSkeleton />
      <GstTabSkeleton tab="gstr1" />
    </PageLoading>
  )
}
