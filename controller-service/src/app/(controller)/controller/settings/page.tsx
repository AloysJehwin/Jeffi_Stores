import { Settings } from 'lucide-react'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { TabLinks } from '@/components/admin/kit/core'
import { PageIcon } from '@/components/admin/kit/page-icon'
import AccountClient from './AccountClient'
import PreferencesClient from './PreferencesClient'

export const dynamic = 'force-dynamic'

const TABS = [
  { id: 'profile', label: 'Profile', href: '/settings' },
  { id: 'security', label: 'Security', href: '/settings?tab=security' },
  { id: 'sessions', label: 'Sessions', href: '/settings?tab=sessions' },
  { id: 'preferences', label: 'Preferences', href: '/settings?tab=preferences' },
] as const

type Tab = (typeof TABS)[number]['id']

// The signed-in member's own settings. Open to every member whatever their role (their scopes don't gate it).
export default async function ControllerSettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab: raw } = await searchParams
  const tab: Tab = TABS.some(t => t.id === raw) ? (raw as Tab) : 'profile'
  return (
    <PageBody>
      <PageHeader
        title="Settings"
        description="Your profile, sign-in methods, sessions and preferences. Separate from the store admin."
        media={
          <PageIcon>
            <Settings className="h-5 w-5" />
          </PageIcon>
        }
      />
      <TabLinks tabs={TABS} value={tab} replace />
      {tab === 'preferences' ? <PreferencesClient /> : <AccountClient section={tab} />}
    </PageBody>
  )
}
