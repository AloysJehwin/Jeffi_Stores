import { headers } from 'next/headers'
import { getTranslations } from 'next-intl/server'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { notFound, redirect } from 'next/navigation'
import { BackLink, PageBody } from '@/components/admin/kit'
import { BASE } from '../../shared'
import CallPanelClient from '../../CallPanelClient'

export const dynamic = 'force-dynamic'

export default async function OutreachCallPage({ params }: { params: Promise<{ id: string }> }) {
  const h = await headers()
  if (h.get('x-tenant-id')) notFound()
  await controllerPageArea('outreach')
  const { id } = await params
  const t = await getTranslations('controller.console')
  return (
    <PageBody>
      <BackLink href={BASE} label={t('outreach.pages.workflows')} />
      <CallPanelClient callId={id} defaultOpen />
    </PageBody>
  )
}
