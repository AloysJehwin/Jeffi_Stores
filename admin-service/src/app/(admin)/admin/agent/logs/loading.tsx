import { useTranslations } from 'next-intl'
import { LoadingToolbar, PageLoading } from '@/components/admin/kit/skeleton'
import { LogRowsSkeleton } from '../_components/AgentLoadingParts'

export default function Loading() {
  const t = useTranslations('admin.customers')
  return (
    <PageLoading
      title={t('agent.logs.title')}
      description={t('agent.logs.description')}
      actions={1}
    >
      <LoadingToolbar filters={2} />
      <LogRowsSkeleton />
    </PageLoading>
  )
}
