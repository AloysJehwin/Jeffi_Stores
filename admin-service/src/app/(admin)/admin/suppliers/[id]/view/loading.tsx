'use client'

import { useTranslations } from 'next-intl'
import { LoadingFacts, LoadingSection, LoadingTable, LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  const columns = [
    t('suppliers.detail.cols.po'),
    t('suppliers.detail.cols.date'),
    t('suppliers.detail.cols.expected'),
    t('suppliers.detail.cols.status'),
    t('suppliers.detail.cols.amount'),
  ]
  return (
    <PageLoading back={t('suppliers.page.title')} actions={2}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
        <LoadingSection title={t('suppliers.detail.contact')}>
          <LoadingFacts labels={[t('suppliers.detail.contact'), t('suppliers.detail.phone'), t('suppliers.detail.email'), t('suppliers.detail.address')]} />
        </LoadingSection>
        <LoadingSection title={india ? t('suppliers.detail.gstPayment') : t('suppliers.detail.taxPayment')}>
          <LoadingFacts
            labels={
              india
                ? ['GSTIN', t('suppliers.detail.paymentTerms'), t('suppliers.detail.bank'), t('suppliers.detail.account'), 'IFSC', 'UPI']
                : [t('suppliers.form.taxId'), t('suppliers.detail.paymentTerms'), t('suppliers.detail.bank'), t('suppliers.detail.account'), t('suppliers.form.bic')]
            }
          />
        </LoadingSection>
        <LoadingSection title={t('suppliers.detail.summary')}>
          <LoadingFacts labels={[t('suppliers.detail.totalPos'), t('suppliers.detail.poValue'), t('suppliers.detail.totalBills'), t('suppliers.detail.billsValue')]} />
        </LoadingSection>
      </div>
      <div className="space-y-4">
        <LoadingTabs tabs={[t('suppliers.detail.tabs.pos'), t('suppliers.detail.tabs.bills'), t('suppliers.detail.tabs.products'), t('suppliers.detail.tabs.changes')]} />
        <LoadingTable columns={columns} numeric={[columns[4]]} rows={6} />
      </div>
    </PageLoading>
  )
}
