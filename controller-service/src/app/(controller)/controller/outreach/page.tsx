import { headers } from 'next/headers'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { notFound, redirect } from 'next/navigation'
import { PageBody, PageHeader, TabLinks } from '@/components/admin/kit'
import { BASE, TABS, type OutreachTab } from './shared'
import WorkflowsClient from '@controller/components/outreach/workflows/WorkflowsClient'
import OutreachProgramClient from './OutreachProgramClient'
import OutreachListsClient from './OutreachListsClient'
import OutreachSkillsClient from './OutreachSkillsClient'
import OutreachContactsClient from './OutreachContactsClient'
import OutreachSuppressionsClient from './OutreachSuppressionsClient'

export const dynamic = 'force-dynamic'

export default async function OutreachPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | undefined }> }) {
  const h = await headers()
  if (h.get('x-tenant-id')) notFound()
  await controllerPageArea('outreach')
  const sp = await searchParams
  const tab: OutreachTab = TABS.find(t => t.id === sp.tab)?.id ?? 'program'
  return (
    <PageBody>
      <PageHeader title="Outreach" description="The AI caller phones businesses from imported lists, builds each a Showcase website and sends the links on WhatsApp. Task agents work through jobs for shoppers and leads." />
      <div className="mb-5">
        <TabLinks tabs={TABS.map(t => ({ ...t, href: t.id === 'program' ? BASE : `${BASE}?tab=${t.id}` }))} value={tab} />
      </div>
      {tab === 'workflows' && <WorkflowsClient />}
      {tab === 'program' && <OutreachProgramClient />}
      {tab === 'lists' && <OutreachListsClient />}
      {tab === 'skills' && <OutreachSkillsClient />}
      {tab === 'contacts' && <OutreachContactsClient />}
      {tab === 'suppressions' && <OutreachSuppressionsClient />}
    </PageBody>
  )
}
