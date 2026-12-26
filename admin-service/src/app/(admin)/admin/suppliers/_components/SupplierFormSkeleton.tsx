'use client'

import { useTranslations } from 'next-intl'
import { LoadingForm, LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

/** The supplier form (new or edit) while it loads. */
export default function SupplierFormSkeleton({ title, description, tabs }: { title?: string; description: string; tabs?: string[] }) {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  return (
    <PageLoading back={t('suppliers.page.title')} title={title} description={description}>
      {tabs && <LoadingTabs tabs={tabs} />}
      <LoadingForm
        sections={[
          {
            title: t('suppliers.form.basicInfo'),
            fields: [t('suppliers.form.name'), india ? 'GSTIN' : t('suppliers.form.taxId'), t('suppliers.form.paymentTermsDays'), t('suppliers.form.contactName'), t('suppliers.form.phone'), t('suppliers.form.email'), t('suppliers.form.address'), t('suppliers.form.notes')],
            cols: 3,
          },
          {
            title: t('suppliers.form.bankDetails'),
            fields: india
              ? [t('suppliers.form.ifscCode'), t('suppliers.form.bankName'), t('suppliers.form.accountNumber'), t('suppliers.form.upiId')]
              : [t('suppliers.form.bic'), t('suppliers.form.bankName'), t('suppliers.form.accountNumber')],
            cols: 2,
          },
        ]}
      />
    </PageLoading>
  )
}
