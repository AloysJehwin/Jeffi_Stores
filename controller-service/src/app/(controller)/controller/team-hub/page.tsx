import { Suspense } from 'react'
import { TeamHubAppSkeleton } from '@/components/team-hub/TeamHubSkeletons'
import { controllerPageArea } from '@/lib/controller-auth/page'
import TeamHubClient from './TeamHubClient'

export const dynamic = 'force-dynamic'

// Full height like Support: no PageHeader, the shell fills the area under the top bar.
export default async function TeamHubPage() {
  const me = await controllerPageArea('collab')
  return (
    <div className="h-full min-h-0">
      <Suspense fallback={<TeamHubAppSkeleton />}>
        <TeamHubClient moderate={me.role === 'administrator'} />
      </Suspense>
    </div>
  )
}
