import { headers } from 'next/headers'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader, TabActionsHost, TabLinks } from '@/components/admin/kit'
import { BASE, TABS, type OutreachTab } from './shared'
import WorkflowsClient from '@controller/components/outreach/workflows/WorkflowsClient'
import ExecutionsClient from '@controller/components/outreach/executions/ExecutionsClient'
import RunsSearchClient from '@controller/components/outreach/runs/RunsSearchClient'
import InsightsClient from '@controller/components/outreach/insights/InsightsClient'
import KpisClient from '@controller/components/outreach/kpis/KpisClient'
import WorkflowSettingsClient from '@controller/components/outreach/settings/WorkflowSettingsClient'
import OutreachListsClient from './OutreachListsClient'
import OutreachSkillsClient from './OutreachSkillsClient'
import OutreachContactsClient from './OutreachContactsClient'
import OutreachSuppressionsClient from './OutreachSuppressionsClient'

export const dynamic = 'force-dynamic'

export default async function WorkflowsPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | undefined }> }) {
  const h = await headers()
  if (h.get('x-tenant-id')) notFound()
  await controllerPageArea('outreach')
  const sp = await searchParams
  const tab: OutreachTab = TABS.find(t => t.id === sp.tab)?.id ?? 'workflows'
  const tx = await getTranslations('controller.workflows.list')
  // i18n-keys: controller.workflows.list.tabs.*
  return (
    <PageBody>
      <PageHeader title={tx('title')} description={tx('description')} />
      <TabActionsHost keepLine={tab === 'contacts'}>
      <TabLinks tabs={TABS.map(t => ({ ...t, label: tx.has(`tabs.${t.id}`) ? tx(`tabs.${t.id}`) : t.label, href: t.id === 'workflows' ? BASE : `${BASE}?tab=${t.id}` }))} value={tab} />
      {tab === 'workflows' && <WorkflowsClient />}
      {tab === 'kpis' && <KpisClient />}
      {tab === 'executions' && <ExecutionsClient />}
      {tab === 'runs' && <RunsSearchClient />}
      {tab === 'insights' && <InsightsClient />}
      {tab === 'lists' && <OutreachListsClient />}
      {tab === 'skills' && <OutreachSkillsClient />}
      {tab === 'contacts' && <OutreachContactsClient />}
      {tab === 'suppressions' && <OutreachSuppressionsClient />}
      {tab === 'settings' && <WorkflowSettingsClient />}
      </TabActionsHost>
    </PageBody>
  )
}
