import { Suspense } from 'react'
import { TeamHubAppSkeleton } from '@/components/team-hub/TeamHubSkeletons'
import TeamHubTabs from './TeamHubTabs'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// Full height like Support and WhatsApp: no PageHeader, the shell fills the area under the top bar.
export default function TeamHubPage() {
  return (
    <div className="h-full min-h-0">
      <Suspense fallback={<TeamHubAppSkeleton />}>
        <TeamHubTabs />
      </Suspense>
    </div>
  )
}
