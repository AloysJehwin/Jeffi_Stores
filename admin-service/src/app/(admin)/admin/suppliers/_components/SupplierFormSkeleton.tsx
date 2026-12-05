import { useTranslations } from 'next-intl'
import { LoadingForm, PageLoading } from '@/components/admin/kit/skeleton'

/** The supplier form (new or edit) while it loads. */
export default function SupplierFormSkeleton({ title, description }: { title?: string; description: string }) {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading back={t('suppliers.page.title')} title={title} description={description}>
      <LoadingForm
        sections={[
          {
            title: t('suppliers.form.basicInfo'),
            fields: [t('suppliers.form.name'), 'GSTIN', t('suppliers.form.paymentTermsDays'), t('suppliers.form.contactName'), t('suppliers.form.phone'), t('suppliers.form.email'), t('suppliers.form.address'), t('suppliers.form.notes')],
            cols: 3,
          },
          {
            title: t('suppliers.form.bankDetails'),
            fields: [t('suppliers.form.ifscCode'), t('suppliers.form.bankName'), t('suppliers.form.accountNumber'), t('suppliers.form.upiId')],
            cols: 2,
          },
        ]}
      />
    </PageLoading>
  )
}
