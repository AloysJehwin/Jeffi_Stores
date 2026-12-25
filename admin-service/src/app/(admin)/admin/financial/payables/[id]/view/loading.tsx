'use client'

import { useTranslations } from 'next-intl'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { LoadingKpis, LoadingSection, LoadingSplit, LoadingTable, PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingFields } from '../../../../products/_components/loading-parts'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  return (
    <PageLoading back={t('financial.title')}>
      <LoadingKpis labels={[t('financial.detail.total'), t('financial.col.paid'), t('financial.detail.remaining')]} />
      <LoadingSplit
        main={
          <LoadingSection title={t('financial.detail.history')}>
            <LoadingTable
              bare
              rows={4}
              columns={[t('financial.col.date'), t('financial.col.method'), t('financial.col.amount'), t('financial.payModal.referenceUtr'), t('financial.detail.payoutId'), t('financial.col.status')]}
              numeric={[t('financial.col.amount')]}
            />
          </LoadingSection>
        }
        aside={
          <>
            <LoadingSection title={t('financial.detail.billDetails')}>
              <LoadingFields cols={1} labels={[t('financial.col.supplier'), india ? 'GSTIN' : t('financial.abroad.taxId'), t('financial.detail.billDate'), t('financial.detail.dueDate')]} />
            </LoadingSection>
            <LoadingSection title={t('financial.detail.amounts')}>
              <LoadingFields cols={1} labels={[t('financial.detail.baseAmount'), t('financial.detail.tax'), t('financial.detail.total'), t('financial.col.paid')]} />
            </LoadingSection>
          </>
        }
      />
    </PageLoading>
  )
}
