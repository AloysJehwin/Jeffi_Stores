import { useTranslations } from 'next-intl'
import { LoadingSection, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce.shippingZones')
  return (
    <PageLoading title={t('title')} description={t('description')} actions={2}>
      <LoadingSection title={t('zoneNumber', { number: 1 })} lines={6} />
    </PageLoading>
  )
}
