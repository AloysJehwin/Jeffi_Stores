import { useTranslations } from 'next-intl'
import { PageLoading } from '@/components/admin/kit/skeleton'
import ReviewFormFormLoading from '../_components/ReviewFormFormLoading'

export default function Loading() {
  const t = useTranslations('admin.customers')
  return (
    <PageLoading back={t('reviewForms.title')} title={t('reviewForms.add.title')} description={t('reviewForms.add.description')}>
      <ReviewFormFormLoading />
    </PageLoading>
  )
}
