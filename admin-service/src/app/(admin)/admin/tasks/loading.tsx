import { useTranslations } from 'next-intl'
import { LoadingTabs, LoadingToolbar, PageLoading } from '@/components/admin/kit/skeleton'
import { TasksOverviewSkeleton } from './TasksLoadingParts'

const TABS = ['overview', 'dashboard', 'board', 'backlog', 'list', 'settings'] as const

export default function Loading() {
  const t = useTranslations('admin.tasks')
  return (
    <PageLoading title={t('title')} description={t('description')}>
      <div className="space-y-4">
        {/* i18n-keys: admin.tasks.tabs.* */}
        <LoadingTabs tabs={TABS.map(id => t(`tabs.${id}`))} period />
        <div className="pt-1 space-y-3">
          <LoadingToolbar filters={2} />
          <TasksOverviewSkeleton />
        </div>
      </div>
    </PageLoading>
  )
}
