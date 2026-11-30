import { UsersRound } from 'lucide-react'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { TabLinks } from '@/components/admin/kit/core'
import { controllerPageArea, controllerPageScope } from '@/lib/controller-auth/page'
import { connectorStatuses } from '@controller/lib/team-access/connectors'
import { listRoles } from '@controller/lib/team-access/roles'
import TeamMembersClient from './TeamMembersClient'
import AccessGrantsClient from './AccessGrantsClient'
import ConnectorsPanel from './ConnectorsPanel'
import RolesMatrix from './RolesMatrix'

export const dynamic = 'force-dynamic'

const TABS = [
  { id: 'members', label: 'Members', href: '/team' },
  { id: 'grants', label: 'Cloud access', href: '/team?tab=grants' },
  { id: 'roles', label: 'Roles', href: '/team?tab=roles' },
  { id: 'connectors', label: 'Connectors', href: '/team?tab=connectors' },
] as const

type Tab = (typeof TABS)[number]['id']

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const me = await controllerPageArea('team')
  const { tab: raw } = await searchParams
  const tab: Tab = TABS.some(t => t.id === raw) ? (raw as Tab) : 'members'
  return (
    <PageBody>
      <PageHeader
        title="Team & access"
        description="Controller members, their roles and their cloud access."
        media={
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface-secondary text-foreground-muted">
            <UsersRound className="h-5 w-5" />
          </span>
        }
      />
      <TabLinks tabs={TABS} value={tab} replace />
      {tab === 'members' && <TeamMembersClient />}
      {tab === 'grants' && <AccessGrantsClient canWrite={!!(await controllerPageScope('team:write'))} />}
      {tab === 'roles' && <RolesMatrix initial={await listRoles(me)} />}
      {tab === 'connectors' && <ConnectorsPanel statuses={connectorStatuses()} />}
    </PageBody>
  )
}
