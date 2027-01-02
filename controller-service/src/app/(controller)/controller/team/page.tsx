import { UsersRound } from 'lucide-react'
import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { TabActionsHost, TabLinks } from '@/components/admin/kit/core'
import { controllerPageArea, controllerPageScope } from '@/lib/controller-auth/page'
import { connectorStatuses } from '@controller/lib/team-access/connectors'
import { slackStatus } from '@controller/lib/slack/connection'
import { listRoles } from '@controller/lib/team-access/roles'
import { listControllerUsers } from '@/lib/controller-auth/users'
import { readSignInPolicy } from '@controller/lib/team-access/sign-in-policy'
import AuthPolicyCard from '@/components/admin/security/AuthPolicyCard'
import TeamMembersClient from './TeamMembersClient'
import AccessGrantsClient from './AccessGrantsClient'
import AccessPanel from './AccessPanel'
import TeamActivityClient from './TeamActivityClient'
import ConnectorsPanel from './ConnectorsPanel'
import SlackPanel from './SlackPanel'
import RolesMatrix from './RolesMatrix'
import type { TeamTab } from './tabs'
import { teamTabs } from './team-text'
import { hasControllerScope } from '@/lib/controller-auth/roles'
import { PageIcon } from '@/components/admin/kit/page-icon'

export const dynamic = 'force-dynamic'

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ tab?: string; member?: string }> }) {
  const me = await controllerPageArea('team')
  const { tab: raw, member } = await searchParams
  const t = await getTranslations('controller.console')
  const tabs = teamTabs(t).filter(x => x.id !== 'dev-credentials' || hasControllerScope(me, 'devcreds:read'))
  const tab: TeamTab = tabs.some(x => x.id === raw && x.id !== 'dev-credentials') ? (raw as TeamTab) : 'members'
  return (
    <PageBody>
      <PageHeader
        title={t('team.title')}
        description={t('team.description')}
        media={
          <PageIcon>
            <UsersRound className="h-5 w-5" />
          </PageIcon>
        }
      />
      <TabActionsHost>
        <TabLinks tabs={tabs} value={tab} replace />
        {tab === 'members' && <TeamMembersClient />}
        {tab === 'access' && <AccessPanel />}
        {tab === 'activity' && <TeamActivityClient members={(await listControllerUsers()).map(u => ({ id: u.id, email: u.email, name: u.name }))} initialMember={typeof member === 'string' ? member : null} />}
        {tab === 'grants' && <AccessGrantsClient canWrite={!!(await controllerPageScope('team:write'))} />}
        {tab === 'roles' && <RolesMatrix initial={await listRoles(me)} />}
        {tab === 'connectors' && <ConnectorsPanel statuses={connectorStatuses()} />}
        {tab === 'slack' && <SlackPanel initial={await slackStatus()} />}
        {tab === 'sign-in' && <SignInPolicyTab />}
      </TabActionsHost>
    </PageBody>
  )
}

async function SignInPolicyTab() {
  const [{ policy, updatedAt }, writer] = await Promise.all([readSignInPolicy(), controllerPageScope('team:write')])
  const t = await getTranslations('controller.console')
  return (
    <div className="space-y-3">
      <AuthPolicyCard policy={policy} updatedAt={updatedAt} canWrite={!!writer} />
      <p className="text-xs text-foreground-muted">{t('team.signInPolicyNote')}</p>
    </div>
  )
}
