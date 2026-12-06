import Link from 'next/link'
import { headers } from 'next/headers'
import { getTranslations } from 'next-intl/server'
import { Card } from '@/components/admin/kit'
import { resolveSettingsHubTab, visibleSettingsHubTabs } from '@/lib/admin/settings-hub'
import { hasScope, isPlatformOwner } from '@/lib/auth/scopes'
import { contentScopes } from '@/lib/i18n/content/settings'
import SettingsHub from '@/components/admin/SettingsHub'
import ProvidersPage from '@/components/admin/providers/ProvidersPage'
import CliTokensPanel from './_components/CliTokensPanel'
import AccountPanel from './_components/AccountPanel'
import NumbersPanel from './_components/NumbersPanel'
import LanguagesPanel from './_components/LanguagesPanel'
import TeamPanel from '../team/_components/TeamPanel'
import ServiceAccountsPanel from '../service-accounts/_components/ServiceAccountsPanel'
import AccountSecurityPanel from '@/components/admin/security/AccountSecurityPanel'
import AuditPanel from '../audit/AuditPanel'

// Settings hub: Account, Team, Numbers, WhatsApp, Providers, Service accounts, CLI & tokens and Audit log, picked by ?tab=.
export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const sp = await searchParams
  const h = await headers()
  const role = h.get('x-user-role') || ''
  let scopes: string[] = []
  try {
    scopes = JSON.parse(h.get('x-user-scopes') || '[]')
  } catch {}
  const requested = resolveSettingsHubTab(typeof sp.tab === 'string' ? sp.tab : null)
  const tab = visibleSettingsHubTabs(role, scopes).some(t => t.id === requested) ? requested : 'account'

  if (tab === 'security') {
    return (
      <>
        <SettingsHub active="security" />
        <AccountSecurityPanel />
      </>
    )
  }
  if (tab === 'languages') {
    return (
      <>
        <SettingsHub active="languages" />
        <LanguagesPanel canWrite={hasScope(role, scopes, 'settings:write')} canTranslate={contentScopes('read').every(s => hasScope(role, scopes, s))} />
      </>
    )
  }
  if (tab === 'team') return <TeamPanel />
  if (tab === 'numbers') {
    return (
      <>
        <SettingsHub active="numbers" />
        <NumbersPanel />
      </>
    )
  }
  if (tab === 'whatsapp') {
    const tk = await getTranslations('admin.core')
    return (
      <>
        <SettingsHub active="whatsapp" />
        <div className="p-4 sm:p-6">
          <Card title="WhatsApp" hint={tk('settings.whatsapp.hint')}>
            <Link href="/admin/whatsapp" className="inline-flex h-control whitespace-nowrap items-center rounded-lg bg-accent-500 px-3 text-sm font-medium text-white hover:bg-accent-600">
              {tk('settings.whatsapp.open')}
            </Link>
          </Card>
        </div>
      </>
    )
  }
  if (tab === 'providers') {
    return (
      <>
        <SettingsHub active="providers" />
        <div className="p-4 sm:p-6">
          <ProvidersPage />
        </div>
      </>
    )
  }
  if (tab === 'service-accounts') return <ServiceAccountsPanel />
  if (tab === 'cli') {
    return (
      <>
        <SettingsHub active="cli" />
        <CliTokensPanel owner={isPlatformOwner(role)} />
      </>
    )
  }
  if (tab === 'audit') return <AuditPanel />
  return <AccountPanel />
}
