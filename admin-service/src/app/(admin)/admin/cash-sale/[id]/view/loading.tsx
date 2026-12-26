'use client'

import { useTranslations } from 'next-intl'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { LoadingSection, LoadingSplit, LoadingTable, PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingFields } from '../../../products/_components/loading-parts'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  const numeric = [
    ...(india ? [t('cashSale.detail.gstPercent')] : []),
    t('cashSale.detail.qty'),
    t('cashSale.detail.unitPrice'),
    ...(india ? [t('cashSale.detail.taxable'), t('cashSale.detail.tax')] : []),
    t('cashSale.detail.total'),
  ]
  return (
    <PageLoading back={t('cashSale.detail.back')} actions={1}>
      <LoadingSplit
        main={
          <LoadingSection title={t('cashSale.detail.lineItems')}>
            <LoadingTable bare rows={4} columns={[t('cashSale.detail.item'), ...numeric]} numeric={numeric} />
          </LoadingSection>
        }
        aside={
          <>
            <LoadingSection title={t('cashSale.detail.saleDetails')}>
              <LoadingFields cols={1} labels={[t('cashSale.detail.invoiceNo'), t('cashSale.detail.saleNo'), t('cashSale.detail.date'), t('cashSale.detail.payment')]} />
            </LoadingSection>
            <LoadingSection title={t('cashSale.detail.customer')}>
              <LoadingFields cols={1} labels={[t('cashSale.detail.name')]} />
            </LoadingSection>
          </>
        }
      />
    </PageLoading>
  )
}
