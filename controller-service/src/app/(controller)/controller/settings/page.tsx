import { Settings } from 'lucide-react'
import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { TabLinks } from '@/components/admin/kit/core'
import { PageIcon } from '@/components/admin/kit/page-icon'
import AccountClient from './AccountClient'
import PreferencesClient from './PreferencesClient'

export const dynamic = 'force-dynamic'

const TABS = [
  { id: 'profile', href: '/settings' },
  { id: 'security', href: '/settings?tab=security' },
  { id: 'sessions', href: '/settings?tab=sessions' },
  { id: 'preferences', href: '/settings?tab=preferences' },
] as const

type Tab = (typeof TABS)[number]['id']

// The signed-in member's own settings. Open to every member whatever their role (their scopes don't gate it).
export default async function ControllerSettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab: raw } = await searchParams
  const t = await getTranslations('controller.console')
  const tab: Tab = TABS.some(x => x.id === raw) ? (raw as Tab) : 'profile'
  return (
    <PageBody>
      <PageHeader
        title={t('nav.settings')}
        description={t('account.description')}
        media={
          <PageIcon>
            <Settings className="h-5 w-5" />
          </PageIcon>
        }
      />
      <TabLinks tabs={TABS.map(x => ({ ...x, label: t(`searchTabs.settings.${x.id}`) }))} value={tab} replace />
      {tab === 'preferences' ? <PreferencesClient /> : <AccountClient section={tab} />}
    </PageBody>
  )
}
