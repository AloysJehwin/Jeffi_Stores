import { useTranslations } from 'next-intl'
import SupplierFormSkeleton from '../_components/SupplierFormSkeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return <SupplierFormSkeleton title={t('suppliers.form.newTitle')} description={t('suppliers.form.newDescription')} />
}
