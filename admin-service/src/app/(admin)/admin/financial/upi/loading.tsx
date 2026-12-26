import { getTranslations } from 'next-intl/server'
import { LoadingSection, LoadingTable, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'

export default async function Loading() {
  const t = await getTranslations('admin.commerce')
  // Outside India the page is the bank transfer queue alone: no UPI tab, no UTR.
  const india = (await getStoreRegion().catch(() => INDIA_REGION)).isIndia
  return (
    <PageLoading
      title={t('financial.confirmations.title')}
      description={india ? t('financial.confirmations.description') : t('financial.abroad.confirmationsDescription')}
      back={t('financial.title')}
    >
      {india && <Sk className="h-control w-56 rounded-lg" />}
      <LoadingSection title={t('financial.col.payments')}>
        <Sk className="mb-4 h-control w-48 rounded-lg" />
        <LoadingTable
          bare
          rows={10}
          columns={[t('financial.col.order'), t('financial.col.customer'), t('financial.col.amount'), ...(india ? [t('financial.col.utr')] : []), t('financial.upi.when'), t('financial.col.status'), '']}
          numeric={[t('financial.col.amount')]}
        />
      </LoadingSection>
    </PageLoading>
  )
}
