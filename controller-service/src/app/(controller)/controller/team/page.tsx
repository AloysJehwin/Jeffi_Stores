import { UsersRound } from 'lucide-react'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { TabLinks } from '@/components/admin/kit/core'
import { controllerPageArea, controllerPageScope } from '@/lib/controller-auth/page'
import { connectorStatuses } from '@controller/lib/team-access/connectors'
import { listRoles } from '@controller/lib/team-access/roles'
import { listControllerUsers } from '@/lib/controller-auth/users'
import { readSignInPolicy } from '@controller/lib/team-access/sign-in-policy'
import AuthPolicyCard from '@/components/admin/security/AuthPolicyCard'
import TeamMembersClient from './TeamMembersClient'
import AccessGrantsClient from './AccessGrantsClient'
import AccessPanel from './AccessPanel'
import TeamActivityClient from './TeamActivityClient'
import ConnectorsPanel from './ConnectorsPanel'
import RolesMatrix from './RolesMatrix'
import { TEAM_TABS, type TeamTab } from './tabs'
import { hasControllerScope } from '@/lib/controller-auth/roles'

export const dynamic = 'force-dynamic'

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ tab?: string; member?: string }> }) {
  const me = await controllerPageArea('team')
  const { tab: raw, member } = await searchParams
  const tabs = TEAM_TABS.filter(t => t.id !== 'dev-credentials' || hasControllerScope(me, 'devcreds:read'))
  const tab: TeamTab = tabs.some(t => t.id === raw && t.id !== 'dev-credentials') ? (raw as TeamTab) : 'members'
  return (
    <PageBody>
      <PageHeader
        title="Team & access"
        description="Controller members, their roles and cloud access, and the sign-in policy every store's admins follow."
        media={
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface-secondary text-foreground-muted">
            <UsersRound className="h-5 w-5" />
          </span>
        }
      />
      <TabLinks tabs={tabs} value={tab} replace />
      {tab === 'members' && <TeamMembersClient />}
      {tab === 'access' && <AccessPanel />}
      {tab === 'activity' && <TeamActivityClient members={(await listControllerUsers()).map(u => ({ id: u.id, email: u.email, name: u.name }))} initialMember={typeof member === 'string' ? member : null} />}
      {tab === 'grants' && <AccessGrantsClient canWrite={!!(await controllerPageScope('team:write'))} />}
      {tab === 'roles' && <RolesMatrix initial={await listRoles(me)} />}
      {tab === 'connectors' && <ConnectorsPanel statuses={connectorStatuses()} />}
      {tab === 'sign-in' && <SignInPolicyTab />}
    </PageBody>
  )
}

async function SignInPolicyTab() {
  const [{ policy, updatedAt }, writer] = await Promise.all([readSignInPolicy(), controllerPageScope('team:write')])
  return (
    <div className="space-y-3">
      <AuthPolicyCard policy={policy} updatedAt={updatedAt} canWrite={!!writer} />
      <p className="text-xs text-foreground-muted">
        Controller members sign in to the controller with their own rules: a passkey or authenticator code every time, and a fresh one before any change.
      </p>
    </div>
  )
}
