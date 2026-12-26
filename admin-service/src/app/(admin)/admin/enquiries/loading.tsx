import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingTable, LoadingToolbar, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('admin.customers')
  return (
    <PageLoading title={t('enquiries.title')} description={t('enquiries.description')}>
      <LoadingKpis labels={[t('enquiries.kpi.new'), t('enquiries.kpi.waiting'), t('enquiries.kpi.quoted'), t('enquiries.kpi.won')]} />
      <LoadingToolbar filters={2} />
      <LoadingTable columns={[t('enquiries.col.received'), t('enquiries.col.buyer'), t('enquiries.col.product'), t('enquiries.col.source'), t('enquiries.col.status'), t('enquiries.col.assigned'), '']} />
    </PageLoading>
  )
}
