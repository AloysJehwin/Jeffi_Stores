import { useTranslations } from 'next-intl'
import { LoadingSection, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce.taxes')
  return (
    <PageLoading title={t('title')} description={t('description')} actions={2}>
      <LoadingSection title={t('charge')} lines={3} />
      <LoadingSection title={t('rates')} lines={4} />
    </PageLoading>
  )
}
