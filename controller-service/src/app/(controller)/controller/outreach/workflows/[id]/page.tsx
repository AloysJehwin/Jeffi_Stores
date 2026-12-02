import { headers } from 'next/headers'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { notFound } from 'next/navigation'
import { BackLink, PageBody } from '@/components/admin/kit'
import WorkflowEditorClient from '@controller/components/outreach/workflows/WorkflowEditorClient'
import { BASE } from '../../shared'

export const dynamic = 'force-dynamic'

export default async function OutreachWorkflowPage({ params }: { params: Promise<{ id: string }> }) {
  const h = await headers()
  if (h.get('x-tenant-id')) notFound()
  await controllerPageArea('outreach')
  const { id } = await params
  return (
    <PageBody>
      <BackLink href={`${BASE}?tab=workflows`} label="Workflows" />
      <WorkflowEditorClient workflowId={id} />
    </PageBody>
  )
}
