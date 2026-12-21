import { supportPageGate } from '@controller/lib/owner-support/access'
import SupportTabs, { type SupportTab } from '@controller/components/controller/support/SupportTabs'

export const dynamic = 'force-dynamic'

type Params = { c?: string | string[]; tab?: string | string[] }
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || null
const TABS: SupportTab[] = ['inbox', 'canned', 'team']

// Store owners' conversations from WhatsApp, email and the Help chat, and Team WhatsApp (?tab=team), full page like admin WhatsApp: the app owns
// the viewport below the top bar (no PageHeader, no padding).
export default async function SupportPage({ searchParams }: { searchParams: Promise<Params> }) {
  const p = await supportPageGate('read')
  const sp = await searchParams
  return (
    <div className="h-full min-h-0">
      <SupportTabs me={p.controllerUserId} meName={p.name} initialId={one(sp.c)} initialTab={TABS.find(x => x === one(sp.tab)) ?? 'inbox'} />
    </div>
  )
}
