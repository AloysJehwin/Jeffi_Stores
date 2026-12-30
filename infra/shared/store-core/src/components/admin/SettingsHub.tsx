import { headers } from 'next/headers'
import { getTranslations } from 'next-intl/server'
import { TabLinks } from '@/components/admin/kit/core'
import { PageHeader } from '@/components/admin/kit/layout'
import { settingsHubHref, visibleSettingsHubTabs, type SettingsHubTabId } from '@/lib/admin/settings-hub'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'

/** Settings title and the hub's tab line; the tab's content renders below. */
export default async function SettingsHub({
  active,
  actions,
}: {
  active: SettingsHubTabId
  actions?: React.ReactNode
}) {
  const h = await headers()
  const role = h.get('x-user-role') || ''
  let scopes: string[] = []
  try {
    scopes = JSON.parse(h.get('x-user-scopes') || '[]')
  } catch {}
  const host = await getHost()
  const t = await getTranslations('admin.core')
  // i18n-keys: admin.core.settings.tabs.*
  const tabs = visibleSettingsHubTabs(role, scopes).map(({ id }) => ({
    id,
    label: t(`settings.tabs.${id === 'service-accounts' ? 'serviceAccounts' : id === 'daily-email' ? 'dailyEmail' : id}`),
    href: ap(settingsHubHref(id, role, scopes), host),
  }))
  return (
    <div className="px-4 sm:px-6 pt-4 sm:pt-6 space-y-5 max-md:space-y-4">
      <PageHeader title={t('settings.title')} description={t('settings.description')} />
      <div data-tour="settings.tabs">
        <TabLinks tabs={tabs} value={active} actions={actions} />
      </div>
    </div>
  )
}
