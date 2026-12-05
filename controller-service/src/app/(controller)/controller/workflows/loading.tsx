import { useTranslations } from 'next-intl'
import { LoadingTable, LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const tx = useTranslations('controller.workflows.list')
  return (
    <PageLoading title={tx('title')} description={tx('description')}>
      <LoadingTabs tabs={[tx('tabs.workflows'), tx('tabs.executions'), tx('tabs.runs'), tx('tabs.lists'), tx('tabs.skills'), tx('tabs.contacts'), tx('tabs.suppressions'), tx('tabs.settings')]} />
      <LoadingTable columns={[tx('columns.workflow'), tx('columns.trigger'), tx('columns.status'), tx('columns.open'), tx('columns.done'), tx('columns.failed')]} title={tx('title')} />
    </PageLoading>
  )
}
