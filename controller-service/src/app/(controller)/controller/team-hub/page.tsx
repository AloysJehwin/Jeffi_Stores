import { Suspense } from 'react'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import TeamHubClient from './TeamHubClient'

export const dynamic = 'force-dynamic'

export default async function TeamHubPage() {
  await controllerPageArea('collab')
  return (
    <PageBody>
      <PageHeader title="Team hub" description="Chat with the controller team, see who is online, and set up meetings with Google Meet." />
      <Suspense fallback={null}>
        <TeamHubClient />
      </Suspense>
    </PageBody>
  )
}
