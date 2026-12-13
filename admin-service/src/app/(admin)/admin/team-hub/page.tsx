import { Suspense } from 'react'
import TeamHubTabs from './TeamHubTabs'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export default function TeamHubPage() {
  return (
    <PageBody>
      <PageHeader title="Team hub" description="Chat with your team, see who is online, and set up meetings with Google Meet." />
      <Suspense fallback={null}>
        <TeamHubTabs />
      </Suspense>
    </PageBody>
  )
}
