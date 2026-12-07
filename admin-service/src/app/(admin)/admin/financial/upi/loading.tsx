import { useTranslations } from 'next-intl'
import { LoadingSection, LoadingTable, PageLoading, Sk } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading
      title={t('financial.confirmations.title')}
      description={t('financial.confirmations.description')}
      back={t('financial.title')}
    >
      <Sk className="h-control w-56 rounded-lg" />
      <LoadingSection title={t('financial.col.payments')}>
        <Sk className="mb-4 h-control w-48 rounded-lg" />
        <LoadingTable
          bare
          rows={10}
          columns={[t('financial.col.order'), t('financial.col.customer'), t('financial.col.amount'), t('financial.col.utr'), t('financial.upi.when'), t('financial.col.status'), '']}
          numeric={[t('financial.col.amount')]}
        />
      </LoadingSection>
    </PageLoading>
  )
}
