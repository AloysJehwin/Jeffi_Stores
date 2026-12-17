import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { controllerPageRefusal } from '@/lib/auth/controller-access'
import { controllerPageSession } from '@/lib/controller-auth/page'
import { dayPeriod } from '@/lib/admin/home/brief'
import { istToday } from '@/lib/overview/period'
import { controllerViewer } from '@controller/lib/auth/controller-viewer'
import ControllerHome from '@controller/components/controller/home/ControllerHome'
import { groupAttention } from '@controller/components/controller/home/brief'
import { navLabel } from '@controller/components/controller/nav-text'
import { attentionItems } from '../_components/console-text'
import { getAttention, getRevenue, getStores } from '../_components/overview/data'
import { settle } from '../_components/overview/sections'

export const dynamic = 'force-dynamic'

// Shortcuts, in order; each shows only when the member's scopes open the page (the sidebar's own check).
const JUMP = [
  ['/tenants', 'Stores'],
  ['/approvals', 'Approvals'],
  ['/support', 'Support'],
  ['/billing', 'Billing'],
  ['/instances', 'Instances'],
  ['/team', 'Team & access'],
] as const

const pathOf = (href: string) => href.split('?')[0]

/** Home: the assistant with the Overview's "Needs attention" items built in. The Overview itself is at /overview. */
export default async function ControllerHomePage() {
  const viewer = await controllerViewer()
  const session = await controllerPageSession()
  if (!viewer || !session) notFound()
  const today = istToday()
  const [t, attention, revenue, stores] = await Promise.all([
    getTranslations('controller.console'),
    settle(getAttention(), 'attention'),
    settle(getRevenue(today, today), 'revenue'),
    settle(getStores(today, today), 'stores'),
  ])
  // Items whose page the member can't open stay off Home.
  const items = (attention ?? []).filter(i => !i.href || !controllerPageRefusal(session, pathOf(i.href)))
  const needs = attentionItems(t, items).map(i => ({ key: i.key, severity: i.severity, title: i.title, href: i.href }))
  const jump = JUMP.filter(([href]) => !controllerPageRefusal(session, href)).map(([href, label]) => ({ id: href.slice(1).split('-')[0], path: href, label: navLabel(t, href, label) }))
  const first = viewer.name.split('@')[0].split(/\s+/)[0]
  return (
    <ControllerHome
      name={first}
      period={dayPeriod(new Date())}
      groups={groupAttention(items)}
      needs={needs}
      today={revenue && stores ? { revenue: revenue.total.cur, signups: stores.signups.cur } : null}
      jump={jump}
    />
  )
}
