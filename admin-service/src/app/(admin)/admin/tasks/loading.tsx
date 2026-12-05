import { useTranslations } from 'next-intl'
import { LoadingTabs, LoadingToolbar, PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingPeriodBar } from '../products/_components/loading-parts'
import { TasksOverviewSkeleton } from './TasksLoadingParts'

export default function Loading() {
  const t = useTranslations('admin.customers')
  return (
    <PageLoading title={t('tasks.title')} description={t('tasks.description')}>
      <div className="space-y-4">
        <LoadingTabs tabs={[t('tasks.tabs.overview'), t('tasks.tabs.tasks')]} />
        <div className="pt-1 space-y-3">
          <LoadingPeriodBar />
          <LoadingToolbar filters={2} />
          <TasksOverviewSkeleton />
        </div>
      </div>
    </PageLoading>
  )
}
