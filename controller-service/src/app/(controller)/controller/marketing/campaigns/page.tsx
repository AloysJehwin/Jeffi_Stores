import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import CampaignsHomeClient from './CampaignsHomeClient'
import { HOME_TABS, type HomeTab } from './_components/tabs'

export const dynamic = 'force-dynamic'

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await controllerPageArea('marketing')
  const t = await getTranslations('controller.marketing')
  const { tab } = await searchParams
  const current: HomeTab = (HOME_TABS as readonly string[]).includes(tab ?? '') ? (tab as HomeTab) : 'campaigns'
  return (
    <PageBody>
      <PageHeader title={t('campaigns.title')} description={t('campaigns.description')} />
      <CampaignsHomeClient tab={current} />
    </PageBody>
  )
}
