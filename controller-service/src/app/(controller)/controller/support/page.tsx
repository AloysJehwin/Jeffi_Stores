import { supportPageGate } from '@controller/lib/owner-support/access'
import SupportTabs, { type SupportTab } from '@controller/components/controller/support/SupportTabs'

export const dynamic = 'force-dynamic'

type Params = { c?: string | string[]; tab?: string | string[]; i?: string | string[] }
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || null
const TABS: SupportTab[] = ['inbox', 'incidents', 'canned', 'team']

// One inbox of people over store owners' conversations (Website, WhatsApp, email) and Team WhatsApp chats, full page like
// admin WhatsApp: the app owns the viewport below the top bar (no PageHeader, no padding). ?c= opens a person by any
// conversation of theirs; ?tab=team is an old link to the Team inbox and opens the same way. ?tab=incidents&i= opens an incident.
export default async function SupportPage({ searchParams }: { searchParams: Promise<Params> }) {
  const p = await supportPageGate('read')
  const sp = await searchParams
  return (
    <div className="h-full min-h-0">
      <SupportTabs me={p.controllerUserId} meName={p.name} initialId={one(sp.c)} initialTab={TABS.find(x => x === one(sp.tab)) ?? 'inbox'} initialIncident={one(sp.i)} />
    </div>
  )
}
