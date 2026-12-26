import { useTranslations } from 'next-intl'
import { LoadingSection, PageLoading } from '@/components/admin/kit/skeleton'
import { ENQUIRY_SOURCES } from '@/lib/enquiries/sources'

export default function Loading() {
  const t = useTranslations('admin.customers')
  return (
    <PageLoading title={t('enquiries.setup.title')} description={t('enquiries.setup.description')} back={t('enquiries.title')}>
      {ENQUIRY_SOURCES.map(s => (
        <LoadingSection key={s.id} title={s.name} lines={3} />
      ))}
      <LoadingSection title={t('enquiries.notify.title')} lines={2} />
    </PageLoading>
  )
}
