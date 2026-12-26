'use client'

import { useTranslations } from 'next-intl'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { LoadingFacts, LoadingSection, LoadingSplit, LoadingTable, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  // HSN and the GST rate are India's (a client skeleton, so it can read the region).
  const gst = useStoreIsIndia() ? ['HSN', 'GST%'] : []
  return (
    <PageLoading back={t('quotations.noun')} actions={3}>
      <LoadingSplit
        main={
          <>
            <LoadingSection title={t('quotations.detail.lineItems')}>
              <LoadingTable bare rows={4} columns={[t('quotations.detail.cols.item'), ...gst, t('quotations.detail.cols.unit'), t('quotations.detail.cols.qty'), t('quotations.form.rate'), t('quotations.detail.cols.disc'), t('quotations.detail.cols.amount')]} numeric={[...gst.slice(1), t('quotations.detail.cols.qty'), t('quotations.form.rate'), t('quotations.detail.cols.disc'), t('quotations.detail.cols.amount')]} />
            </LoadingSection>
            <LoadingSection title={t('quotations.detail.changeLog')} lines={3} />
          </>
        }
        aside={
          <>
            <LoadingSection title={t('quotations.detail.details')}>
              <LoadingFacts labels={[t('quotations.cols.quoteNo'), t('quotations.cols.date'), t('quotations.cols.status')]} />
            </LoadingSection>
            <LoadingSection title={t('quotations.cols.consignee')}>
              <LoadingFacts labels={[t('quotations.detail.name'), t('quotations.cols.phone'), t('quotations.detail.email'), t('quotations.form.address')]} />
            </LoadingSection>
          </>
        }
      />
    </PageLoading>
  )
}
