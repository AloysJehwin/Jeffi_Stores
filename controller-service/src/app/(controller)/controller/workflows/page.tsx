import { headers } from 'next/headers'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { notFound } from 'next/navigation'
import { PageBody, PageHeader, TabLinks } from '@/components/admin/kit'
import { BASE, TABS, type OutreachTab } from './shared'
import WorkflowsClient from '@controller/components/outreach/workflows/WorkflowsClient'
import ExecutionsClient from '@controller/components/outreach/executions/ExecutionsClient'
import RunsSearchClient from '@controller/components/outreach/runs/RunsSearchClient'
import InsightsClient from '@controller/components/outreach/insights/InsightsClient'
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
  return (
    <PageBody>
      <PageHeader title="Workflows" description="Workflows of nodes and agents, run by executions on lists and inputs. Build a workflow, start an execution, and watch every run." />
      <div className="mb-5">
        <TabLinks tabs={TABS.map(t => ({ ...t, href: t.id === 'workflows' ? BASE : `${BASE}?tab=${t.id}` }))} value={tab} />
      </div>
      {tab === 'workflows' && <WorkflowsClient />}
      {tab === 'executions' && <ExecutionsClient />}
      {tab === 'runs' && <RunsSearchClient executionId={sp.executionId && /^[0-9a-f-]{36}$/i.test(sp.executionId) ? sp.executionId : undefined} />}
      {tab === 'insights' && <InsightsClient />}
      {tab === 'lists' && <OutreachListsClient />}
      {tab === 'skills' && <OutreachSkillsClient />}
      {tab === 'contacts' && <OutreachContactsClient />}
      {tab === 'suppressions' && <OutreachSuppressionsClient />}
      {tab === 'settings' && <WorkflowSettingsClient />}
    </PageBody>
  )
}
