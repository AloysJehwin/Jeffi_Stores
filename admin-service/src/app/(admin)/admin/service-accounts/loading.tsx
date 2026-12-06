import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingSection, LoadingTable, LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  return (
    <PageLoading title={t('settings.title')} description={t('settings.description')}>
      <LoadingTabs
        tabs={[
          t('settings.tabs.account'), t('settings.tabs.security'), t('settings.tabs.languages'), t('settings.tabs.team'), t('settings.tabs.numbers'), t('settings.tabs.whatsapp'),
          t('settings.tabs.providers'), t('settings.tabs.serviceAccounts'), t('settings.tabs.cli'), t('settings.tabs.audit'),
        ]}
        active={6}
      />
      <LoadingKpis labels={[t('serviceAccounts.kpis.total'), tc('status.active'), t('serviceAccounts.revoked'), t('serviceAccounts.kpis.neverUsed')]} />
      <LoadingSection title={t('serviceAccounts.all.title')}>
        <LoadingTable
          bare
          rows={4}
          columns={[
            t('serviceAccounts.columns.account'), t('serviceAccounts.columns.certCn'), t('serviceAccounts.columns.scopes'),
            t('serviceAccounts.columns.status'), t('serviceAccounts.columns.created'), t('serviceAccounts.columns.lastUsed'),
          ]}
        />
      </LoadingSection>
      <LoadingSection title={t('serviceAccounts.roles.title')} lines={4} />
    </PageLoading>
  )
}
