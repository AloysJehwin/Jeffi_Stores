import { useTranslations } from 'next-intl'
import { PageLoading } from '@/components/admin/kit/skeleton'
import SetupGuideLoading from './_components/SetupLoading'

export default function Loading() {
  const t = useTranslations('admin.core')
  return (
    <PageLoading title={t('setup.title')} description={t('setup.description')}>
      <SetupGuideLoading />
    </PageLoading>
  )
}
