import { useTranslations } from 'next-intl'
import { LoadingFacts, LoadingLines, LoadingSection, LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('admin.core')
  return (
    <PageLoading title={t('settings.title')} description={t('settings.description')}>
      <LoadingTabs
        tabs={[
          t('settings.tabs.account'), t('settings.tabs.security'), t('settings.tabs.languages'), t('settings.tabs.team'), t('settings.tabs.numbers'), t('settings.tabs.whatsapp'),
          t('settings.tabs.providers'), t('settings.tabs.serviceAccounts'), t('settings.tabs.cli'), t('settings.tabs.audit'),
        ]}
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <LoadingSection title={t('account.title')}>
          <LoadingFacts labels={[t('account.name'), t('account.email'), t('account.role'), t('account.joined'), t('account.lastLogin')]} />
        </LoadingSection>
        <LoadingSection title={t('account.twoFactor.title')} lines={3} />
        <LoadingSection title={t('account.mobile.title')} lines={2} />
        <LoadingSection title={t('account.extension.title')} lines={3} />
      </div>
      <LoadingSection title={t('account.system.title')}>
        <LoadingLines lines={1} />
      </LoadingSection>
    </PageLoading>
  )
}
