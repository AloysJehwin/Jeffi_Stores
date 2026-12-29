import { UsersRound } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { PageIcon } from '@/components/admin/kit/page-icon'
import { LoadingLines, LoadingTabs, LoadingToolbar, PageLoading } from '@/components/admin/kit/skeleton'
import { teamTabs } from './team-text'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <PageLoading
      title={t('team.title')}
      description={t('team.description')}
      media={
        <PageIcon>
          <UsersRound className="h-5 w-5" />
        </PageIcon>
      }
    >
      <LoadingTabs tabs={teamTabs(t).map(x => x.label)} />
      <LoadingToolbar filters={1} />
      <div className="rounded-xl border border-border-default bg-surface-elevated p-4">
        <LoadingLines lines={6} />
      </div>
    </PageLoading>
  )
}
