import { LifeBuoy } from 'lucide-react'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { supportPageGate } from '@controller/lib/owner-support/access'
import SupportTabs from '@controller/components/controller/support/SupportTabs'

export const dynamic = 'force-dynamic'

type Params = { c?: string | string[]; tab?: string | string[] }
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || null

export default async function SupportPage({ searchParams }: { searchParams: Promise<Params> }) {
  const p = await supportPageGate('read')
  const sp = await searchParams
  return (
    <PageBody>
      <PageHeader title="Support" description="Store owners' conversations from WhatsApp, email and the Help chat." media={<LifeBuoy className="w-5 h-5 text-accent-500" />} />
      <SupportTabs me={p.controllerUserId} meName={p.name} initialId={one(sp.c)} initialTab={one(sp.tab) === 'canned' ? 'canned' : 'inbox'} />
    </PageBody>
  )
}
