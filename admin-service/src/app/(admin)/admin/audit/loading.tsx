import { useTranslations } from 'next-intl'
import { LoadingTabs, LoadingToolbar, PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingPeriodBar } from '../products/_components/loading-parts'
import { AuditOverviewSkeleton } from './AuditLoadingParts'

// The Settings hub on its Audit log tab, Overview open.
export default function Loading() {
  const t = useTranslations('admin.core')
  const hubTabs = [
    t('settings.tabs.account'),
    t('settings.tabs.security'),
    t('settings.tabs.languages'),
    t('settings.tabs.team'),
    t('settings.tabs.numbers'),
    t('settings.tabs.whatsapp'),
    t('settings.tabs.providers'),
    t('settings.tabs.serviceAccounts'),
    t('settings.tabs.cli'),
    t('settings.tabs.audit'),
  ]
  return (
    <PageLoading title={t('audit.hubTitle')} description={t('audit.hubDescription')}>
      <LoadingTabs tabs={hubTabs} active={9} />
      <LoadingTabs tabs={[t('audit.tabs.overview'), t('audit.tabs.list')]} />
      <div className="space-y-3">
        <LoadingPeriodBar />
        <LoadingToolbar filters={2} />
        <AuditOverviewSkeleton />
      </div>
    </PageLoading>
  )
}
