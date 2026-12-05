import { headers } from 'next/headers'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { BackLink, PageBody } from '@/components/admin/kit'
import WorkflowEditorClient from '@controller/components/outreach/workflows/WorkflowEditorClient'
import { BASE } from '../shared'

export const dynamic = 'force-dynamic'

export default async function WorkflowPage({ params }: { params: Promise<{ id: string }> }) {
  const h = await headers()
  if (h.get('x-tenant-id')) notFound()
  await controllerPageArea('outreach')
  const { id } = await params
  const t = await getTranslations('controller.workflows')
  return (
    <PageBody>
      <BackLink href={`${BASE}?tab=workflows`} label={t('list.title')} />
      <WorkflowEditorClient workflowId={id} />
    </PageBody>
  )
}
