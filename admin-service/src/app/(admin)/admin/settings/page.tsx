import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { resolveSettingsHubTab, settingsHubMovedTo, visibleSettingsHubTabs } from '@/lib/admin/settings-hub'
import { hasScope } from '@/lib/auth/scopes'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import SettingsHub from '@/components/admin/SettingsHub'
import ProvidersPage from '@/components/admin/providers/ProvidersPage'
import CliTokensPanel from './_components/CliTokensPanel'
import AccountPanel from './_components/AccountPanel'
import NumbersPanel from './_components/NumbersPanel'
import AdminAssistantPanel from './_components/AdminAssistantPanel'
import DailyEmailPanel from './_components/DailyEmailPanel'
import TeamPanel from '../team/_components/TeamPanel'
import ServiceAccountsPanel from '../service-accounts/_components/ServiceAccountsPanel'
import AccountSecurityPanel from '@/components/admin/security/AccountSecurityPanel'
import AuditPanel from '../audit/AuditPanel'

// Settings hub: Account, Team, Numbers, Providers, Admin assistant, Daily email, Service accounts, CLI & tokens and Audit log, picked by ?tab=.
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
  // Tabs that moved out of the hub (?tab=languages, ?tab=whatsapp) redirect before anything renders.
  const moved = settingsHubMovedTo(typeof sp.tab === 'string' ? sp.tab : null)
  if (moved) redirect(ap(moved, await getHost()))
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
  if (tab === 'team') return <TeamPanel />
  if (tab === 'numbers') {
    return (
      <>
        <SettingsHub active="numbers" />
        <NumbersPanel canOpenInbox={hasScope(role, scopes, 'whatsapp:read')} />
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
  if (tab === 'assistant') {
    return (
      <>
        <SettingsHub active="assistant" />
        <AdminAssistantPanel />
      </>
    )
  }
  if (tab === 'daily-email') {
    return (
      <>
        <SettingsHub active="daily-email" />
        <DailyEmailPanel />
      </>
    )
  }
  if (tab === 'service-accounts') return <ServiceAccountsPanel />
  if (tab === 'cli') {
    return (
      <>
        <SettingsHub active="cli" />
        <CliTokensPanel owner={hasScope(role, scopes, 'team:read')} />
      </>
    )
  }
  if (tab === 'audit') return <AuditPanel />
  return <AccountPanel />
}
