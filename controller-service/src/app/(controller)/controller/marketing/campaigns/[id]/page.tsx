import { notFound } from 'next/navigation'
import { PageBody } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { getCampaign } from '@controller/lib/ecom-campaigns/campaigns'
import CampaignViewClient from '../CampaignViewClient'

export const dynamic = 'force-dynamic'

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  await controllerPageArea('marketing')
  const { id } = await params
  const c = await getCampaign(id)
  if (!c) notFound()
  return (
    <PageBody>
      {/* The header lives in the client: its actions and status follow the campaign as it changes. */}
      <CampaignViewClient id={id} name={c.name} />
    </PageBody>
  )
}
