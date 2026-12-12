import { LoadingTabs, PageLoading, Sk } from '@/components/admin/kit/skeleton'

export default function Loading() {
  return (
    <PageLoading title="Team hub" description="Chat with the controller team, see who is online, and set up meetings with Google Meet.">
      <div className="space-y-4">
        <LoadingTabs tabs={['Overview', 'Chat', 'Meetings', 'Members']} />
        <div className="grid grid-cols-2 gap-3 pt-1 md:grid-cols-4" aria-hidden>
          {[0, 1, 2, 3].map(i => (
            <div key={i} className="space-y-2 rounded-xl border border-border-default p-4">
              <Sk className="h-3 w-20" />
              <Sk className="h-6 w-16" />
            </div>
          ))}
        </div>
      </div>
    </PageLoading>
  )
}
