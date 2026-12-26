import { useTranslations } from 'next-intl'
import { PageLoading, LoadingTabs } from '@/components/admin/kit/skeleton'
import { ProgramsOverviewLoading } from './_components/ProgramsLoading'

export default function Loading() {
  const t = useTranslations('admin.customers')
  return (
    <PageLoading title={t('programs.title')} description={t('programs.description')}>
      <LoadingTabs tabs={[t('programs.tabs.overview'), t('programs.tabs.loyalty'), t('programs.tabs.referrals'), t('programs.tabs.birthday')]} active={0} period />
      <div className="space-y-4">
        <ProgramsOverviewLoading />
      </div>
    </PageLoading>
  )
}
