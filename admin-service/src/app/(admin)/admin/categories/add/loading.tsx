import { useTranslations } from 'next-intl'
import { PageLoading } from '@/components/admin/kit/skeleton'
import { CategoryFormLoading } from '../_components/CategoryFormLoading'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading back={t('categories.title')} title={t('categories.addNew')} description={t('categories.add.description')}>
      <CategoryFormLoading />
    </PageLoading>
  )
}
