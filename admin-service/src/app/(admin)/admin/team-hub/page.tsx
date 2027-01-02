import { Suspense } from 'react'
import { TeamHubAppSkeleton } from '@/components/team-hub/TeamHubSkeletons'
import { getAdminSession } from '@/lib/auth/admin-auth'
import { isStoreOwner } from '@/lib/auth/scopes'
import TeamHubTabs from './TeamHubTabs'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// Full height like Support and WhatsApp: no PageHeader, the shell fills the area under the top bar.
export default async function TeamHubPage() {
  const session = await getAdminSession()
  return (
    <div className="h-full min-h-0">
      <Suspense fallback={<TeamHubAppSkeleton />}>
        <TeamHubTabs review={!!session?.review} moderate={!!session && isStoreOwner(session.role)} />
      </Suspense>
    </div>
  )
}
