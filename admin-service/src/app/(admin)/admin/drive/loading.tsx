import { useTranslations } from 'next-intl'
import { PageLoading } from '@/components/admin/kit/skeleton'
import DriveBrowserLoading from '@/components/admin/drive/DriveLoading'

export default function Loading() {
  const t = useTranslations('admin.core')
  return (
    <PageLoading title={t('drivePage.title')} description={t('drivePage.description')}>
      <DriveBrowserLoading />
    </PageLoading>
  )
}
