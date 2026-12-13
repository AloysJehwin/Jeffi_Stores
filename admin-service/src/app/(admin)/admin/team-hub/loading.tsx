import { TeamHubAppSkeleton } from '@/components/team-hub/TeamHubSkeletons'

export default function Loading() {
  return (
    <div className="h-full min-h-0">
      <TeamHubAppSkeleton />
    </div>
  )
}
