import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { Plus } from 'lucide-react'
import { resolveListTab } from '@/lib/overviews/marketing'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import CampaignsListClient from './CampaignsListClient'
import ScenariosListClient from './scenarios/ScenariosListClient'
import CampaignsOverview from './_components/CampaignsOverview'
import ScenarioDrafts from './_components/ScenarioDrafts'
import { PageBody, PageHeader, TabAction, TabActionsHost, TabLinks } from '@/components/admin/kit'
import PageDrafts, { DraftsTabLabel } from '@/components/admin/drafts/PageDrafts'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export default async function CampaignsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | undefined }>
}) {
  const t = await getTranslations('admin.customers')
  const sp = await searchParams
  const tab = sp.tab === 'scenarios' || sp.tab === 'drafts' ? sp.tab : resolveListTab(sp, [])
  const host = await getHost()
  const base = ap('/admin/campaigns', host)
  const period = new URLSearchParams()
  if (sp.from) period.set('from', sp.from)
  if (sp.to) period.set('to', sp.to)
  const tabs = [
    { id: 'overview' as const, label: t('campaigns.page.tabs.overview'), href: period.size ? `${base}?${period}` : base },
    { id: 'list' as const, label: t('campaigns.page.tabs.campaigns'), href: `${base}?tab=list` },
    { id: 'scenarios' as const, label: t('campaigns.page.tabs.scenarios'), href: `${base}?tab=scenarios` },
    { id: 'drafts' as const, label: <DraftsTabLabel type="campaign,scenario" />, href: `${base}?tab=drafts` },
  ]
  return (
    <PageBody>
      <PageHeader title={t('campaigns.page.title')} description={t('campaigns.page.description')} />
      <TabActionsHost>
      <div data-tour="campaigns.tabs" className="mb-5">
        <TabLinks
          tabs={tabs}
          value={tab}
          actions={
            tab === 'overview' || tab === 'drafts' ? undefined : (
              <RequireWrite scope="campaigns:write">
                {tab === 'scenarios' ? (
                  <TabAction href={ap('/admin/campaigns/scenarios/new', host)} icon={<Plus className="w-4 h-4" />} label={t('campaigns.page.newScenario')} />
                ) : (
                  <TabAction href={ap('/admin/campaigns/new', host)} icon={<Plus className="w-4 h-4" />} label={t('campaigns.page.newCampaign')} tour="campaigns.new" />
                )}
              </RequireWrite>
            )
          }
        />
      </div>
      {tab === 'overview' ? (
        <div data-tour="campaigns.overview">
        <Suspense fallback={null}>
          <CampaignsOverview />
        </Suspense>
        </div>
      ) : tab === 'scenarios' ? (
        <ScenariosListClient />
      ) : tab === 'drafts' ? (
        <PageDrafts type="campaign,scenario">
          <ScenarioDrafts />
          <CampaignsListClient draftsOnly />
        </PageDrafts>
      ) : (
        <CampaignsListClient />
      )}
      </TabActionsHost>
    </PageBody>
  )
}
