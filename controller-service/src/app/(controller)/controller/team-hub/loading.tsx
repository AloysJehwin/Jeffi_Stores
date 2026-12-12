import { LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import { ChatSkeleton } from '@/components/team-hub/TeamHubSkeletons'

export default function Loading() {
  return (
    <PageLoading title="Team hub" description="Chat with the controller team, see who is online, and set up meetings with Google Meet.">
      <div className="space-y-4">
        <LoadingTabs tabs={['Chat', 'Meetings', 'Members']} />
        <div className="pt-1">
          <ChatSkeleton />
        </div>
      </div>
    </PageLoading>
  )
}
