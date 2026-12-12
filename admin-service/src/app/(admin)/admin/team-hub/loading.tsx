import { LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import { TeamHubOverviewSkeleton } from './TeamHubLoadingParts'

export default function Loading() {
  return (
    <PageLoading title="Team hub" description="Chat with your team, see who is online, and set up meetings with Google Meet.">
      <div className="space-y-4">
        <LoadingTabs tabs={['Overview', 'Chat', 'Meetings', 'Members']} />
        <div className="pt-1">
          <TeamHubOverviewSkeleton />
        </div>
      </div>
    </PageLoading>
  )
}
