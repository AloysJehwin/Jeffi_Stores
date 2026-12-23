import { headers } from 'next/headers'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { BackLink, PageBody, PageHeader } from '@/components/admin/kit'
import KpisClient from '@controller/components/outreach/kpis/KpisClient'
import { BASE } from '../../shared'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f-]{36}$/i

export default async function WorkflowKpisPage({ params }: { params: Promise<{ id: string }> }) {
  const h = await headers()
  if (h.get('x-tenant-id')) notFound()
  await controllerPageArea('outreach')
  const { id } = await params
  if (!UUID.test(id)) notFound()
  const t = await getTranslations('controller.workflows.kpis')
  return (
    <PageBody>
      <BackLink href={`${BASE}/${id}`} label={t('backToWorkflow')} />
      <PageHeader title={t('pageTitle')} />
      <KpisClient workflowId={id} />
    </PageBody>
  )
}
