import { Settings } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { PageIcon } from '@/components/admin/kit/page-icon'
import { LoadingSection, LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'

const TABS = ['profile', 'security', 'sessions', 'preferences'] as const

// i18n-keys: controller.console.searchTabs.settings.*
export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <PageLoading
      title={t('nav.settings')}
      description={t('account.description')}
      media={
        <PageIcon>
          <Settings className="h-5 w-5" />
        </PageIcon>
      }
    >
      <LoadingTabs tabs={TABS.map(id => t(`searchTabs.settings.${id}`))} />
      <LoadingSection title={t('searchTabs.settings.profile')} lines={5} />
    </PageLoading>
  )
}
