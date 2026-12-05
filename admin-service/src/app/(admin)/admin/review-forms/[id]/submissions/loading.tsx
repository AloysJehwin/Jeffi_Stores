import { useTranslations } from 'next-intl'
import { PageLoading } from '@/components/admin/kit/skeleton'
import { SubmissionCardsLoading, SubmissionFilterLoading } from './SubmissionsLoading'

export default function Loading() {
  const t = useTranslations('admin.customers')
  return (
    <PageLoading back={t('reviewForms.title')}>
      <SubmissionFilterLoading />
      <SubmissionCardsLoading />
    </PageLoading>
  )
}
