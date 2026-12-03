import { headers } from 'next/headers'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { notFound } from 'next/navigation'
import { BackLink, PageBody } from '@/components/admin/kit'
import RunPage from '@controller/components/outreach/runs/RunPage'
import { BASE } from '../../shared'

export const dynamic = 'force-dynamic'

export default async function WorkflowRunPage({ params }: { params: Promise<{ runId: string }> }) {
  const h = await headers()
  if (h.get('x-tenant-id')) notFound()
  await controllerPageArea('outreach')
  const { runId } = await params
  return (
    <PageBody>
      <BackLink href={`${BASE}?tab=runs`} label="Runs" />
      <RunPage runId={runId} />
    </PageBody>
  )
}
