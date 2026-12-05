import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingPeriodBar } from '../products/_components/loading-parts'
import TeamOverviewSkeleton from './_components/TeamOverviewSkeleton'

// The Settings hub on its Team tab, Overview open.
export default function Loading() {
  const t = useTranslations('admin.core')
  return (
    <PageLoading title={t('settings.title')} description={t('settings.description')}>
      <LoadingTabs
        tabs={[
          t('settings.tabs.account'), t('settings.tabs.security'), t('settings.tabs.languages'), t('settings.tabs.team'), t('settings.tabs.numbers'), t('settings.tabs.whatsapp'),
          t('settings.tabs.providers'), t('settings.tabs.serviceAccounts'), t('settings.tabs.cli'), t('settings.tabs.audit'),
        ]}
        active={2}
      />
      <div className="space-y-6">
        <LoadingTabs tabs={[t('team.tabs.overview'), t('team.tabs.members')]} />
        <div className="pt-1 space-y-3">
          <LoadingPeriodBar />
          <TeamOverviewSkeleton />
        </div>
      </div>
    </PageLoading>
  )
}
