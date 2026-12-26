import { useTranslations } from 'next-intl'
import SupplierFormSkeleton from '../../_components/SupplierFormSkeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return <SupplierFormSkeleton description={t('suppliers.form.draftDescription')} tabs={[t('suppliers.edit.tabs.details'), t('suppliers.edit.tabs.products')]} />
}
