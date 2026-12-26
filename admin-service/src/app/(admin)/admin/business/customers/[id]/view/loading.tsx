'use client'

import { useTranslations } from 'next-intl'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { LoadingKpis, LoadingSection, LoadingSplit, PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingFields } from '../../../../products/_components/loading-parts'

export default function Loading() {
  const t = useTranslations('admin.customers')
  // Abroad a buyer's tax ID is not a GST number (a client skeleton, so it can read the region).
  const taxLabel = useStoreIsIndia() ? t('business.gstNumber') : t('business.abroad.taxId')
  return (
    <PageLoading back={t('business.customers.title')}>
      <LoadingKpis labels={[taxLabel, t('business.col.industry'), t('business.col.contact'), t('business.customers.detail.discountsSet')]} />
      <LoadingSplit
        main={
          <>
            <LoadingSection title={t('business.customers.detail.profile')}>
              <LoadingFields labels={[t('business.customers.detail.companyName'), taxLabel, t('business.col.industry'), t('business.col.phone'), t('business.col.email'), t('business.customers.detail.contactPerson'), t('business.customers.detail.businessAddress')]} />
            </LoadingSection>
            <LoadingSection title={t('business.customers.detail.categoryDiscounts')} lines={3} />
          </>
        }
        aside={
          <>
            <LoadingSection title={t('business.customers.detail.approval')} lines={2} />
            <LoadingSection title={t('business.recentChanges')} lines={3} />
          </>
        }
      />
    </PageLoading>
  )
}
