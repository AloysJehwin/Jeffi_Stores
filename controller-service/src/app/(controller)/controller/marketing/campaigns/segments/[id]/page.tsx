import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { UUID } from '@controller/lib/ecom-campaigns/api'
import { getSegment } from '@controller/lib/ecom-campaigns/segments'
import SegmentEditorClient from '../../SegmentEditorClient'

export const dynamic = 'force-dynamic'

export default async function SegmentPage({ params }: { params: Promise<{ id: string }> }) {
  await controllerPageArea('marketing')
  const t = await getTranslations('controller.marketing')
  const { id } = await params
  const s = UUID.test(id) ? await getSegment(id) : null
  if (!s) notFound()
  return (
    <PageBody>
      <PageHeader title={s.name} back={{ href: '/marketing/campaigns?tab=segments', label: t('campaigns.tabs.segments') }} />
      <SegmentEditorClient id={id} />
    </PageBody>
  )
}
