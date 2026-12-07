import { getDashboardMetrics, getDashboardAnalytics, getDashboardActivity, getDashboardPeriod } from '@/lib/queries'
import { staffDashboardAnalytics, staffTopProducts } from '@/lib/i18n/content/staff-lists'
import { queryMany } from '@/lib/shared/db'
import { headers, cookies } from 'next/headers'
import { verifyToken } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import SupportRequestsAlert from '@/components/admin/SupportRequestsAlert'
import AnalyticsDashboardClient from './_components/AnalyticsDashboardClient'
import QuickActionBar from './_components/QuickActionBar'
import PendingTasksCard from './_components/PendingTasksCard'
import SetupProgressCard from './_components/SetupProgressCard'
import { getSetupGuide } from '@/lib/setup-guide/status'
import { setupTenantId } from '@/lib/setup-guide/route'
import { AttentionList, type AttentionItem } from '@/components/admin/kit'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { adminCookieName } from '@/lib/auth/admin-cookie'
import { getTranslations } from 'next-intl/server'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// `icon` is a NAV_ICONS key shared with the sidebar; `scope` gates each tile like the sidebar does.
type QuickAction = { id: string; icon: string; path: string; scope: string; primary?: boolean }
const QUICK_ACTIONS: QuickAction[] = [
  { id: 'newProduct', path: '/admin/products/add', icon: 'Products', scope: 'products:write', primary: true },
  { id: 'cashSale', path: '/admin/cash-sale', icon: 'Cash Sale', scope: 'invoices:write' },
  { id: 'quotation', path: '/admin/quotations', icon: 'Quotations', scope: 'quotations:read' },
  { id: 'newPo', path: '/admin/purchase-orders/new', icon: 'Inventory', scope: 'inventory:write' },
  { id: 'orders', path: '/admin/orders', icon: 'Orders', scope: 'orders:read' },
  { id: 'packingSlips', path: '/admin/packing-slips', icon: 'Packing Slips', scope: 'packing_slips:read' },
  { id: 'returns', path: '/admin/returns', icon: 'Returns', scope: 'orders:read' },
  { id: 'gst', path: '/admin/gst', icon: 'GST Compliance', scope: 'gst:read' },
]

const MORE_ACTIONS: QuickAction[] = [
  { id: 'labels', path: '/admin/labels', icon: 'Labels', scope: 'labels:read' },
  { id: 'inventory', path: '/admin/inventory', icon: 'Inventory', scope: 'inventory:read' },
  { id: 'coupons', path: '/admin/coupons/add', icon: 'Coupons', scope: 'coupons:write' },
  { id: 'campaign', path: '/admin/campaigns/new', icon: 'Campaigns', scope: 'mailer:write' },
  { id: 'financial', path: '/admin/financial', icon: 'Financial', scope: 'financial:read' },
  { id: 'customers', path: '/admin/customers', icon: 'Customers', scope: 'customers:read' },
  { id: 'crm', path: '/admin/crm', icon: 'CRM', scope: 'customers:read' },
  { id: 'reviews', path: '/admin/reviews', icon: 'Reviews', scope: 'reviews:read' },
  { id: 'aiAgent', path: '/admin/agent', icon: 'AI Agent', scope: 'agent:read' },
  { id: 'traffic', path: '/admin/traffic', icon: 'Traffic', scope: 'dashboard:read' },
  { id: 'rfqs', path: '/admin/business/rfqs', icon: 'Business RFQs', scope: 'business_rfqs:read' },
  { id: 'delhivery', path: '/admin/delhivery', icon: 'Pickup Request', scope: 'orders:read' },
  { id: 'settings', path: '/admin/settings', icon: 'Settings', scope: 'settings:read' },
]

type Tone = 'amber' | 'red'
interface Alert {
  id: string
  count: number
  tone: Tone
  path: string
  scope?: string
  group: 'orders' | 'stock' | 'returns' | 'customers' | 'business'
}

interface PendingTask {
  id: string
  title: string
  priority: string
  due_date: string | null
  overdue: boolean
  customer_name: string | null
}

// Overdue first, then urgent to low, then soonest due.
async function getMyPendingTasks(adminId: string): Promise<PendingTask[]> {
  if (!adminId) return []
  return queryMany<PendingTask>(
    `SELECT ct.id::text, ct.title, ct.priority,
            ct.due_date::text,
            (ct.due_date IS NOT NULL AND ct.due_date < CURRENT_DATE) AS overdue,
            NULLIF(TRIM(COALESCE(u.first_name,'') || ' ' || COALESCE(u.last_name,'')), '') AS customer_name
       FROM customer_tasks ct
       LEFT JOIN users u ON u.id = ct.user_id
      WHERE ct.assigned_to = $1::uuid
        AND ct.status IN ('pending', 'in_progress')
      ORDER BY (ct.due_date IS NOT NULL AND ct.due_date < CURRENT_DATE) DESC,
               CASE ct.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
               ct.due_date ASC NULLS LAST,
               ct.created_at DESC`,
    [adminId]
  )
}

export default async function AdminDashboard() {
  const headersList = await headers()
  const cookieStore = await cookies()
  const token = cookieStore.get(await adminCookieName())?.value
  const t = await getTranslations('admin.core')
  let displayName = headersList.get('x-username') || t('dashboard.adminName')
  let role = headersList.get('x-user-role') || ''
  let adminId = headersList.get('x-user-id') || ''
  let scopes: string[] = []
  try {
    scopes = JSON.parse(headersList.get('x-user-scopes') || '[]')
  } catch {
    scopes = []
  }
  if (token) {
    try {
      const payload = (await verifyToken(token)) as {
        adminId?: string
        displayName?: string
        role?: string
        scopes?: string[]
      } | null
      if (payload?.displayName) displayName = payload.displayName
      if (!role && payload?.role) role = payload.role
      if (!adminId && payload?.adminId) adminId = payload.adminId
      if (scopes.length === 0 && Array.isArray(payload?.scopes)) scopes = payload!.scopes as string[]
    } catch {
      /* fall back to x-username */
    }
  }
  const host = await getHost()
  const can = (scope: string) => hasScope(role, scopes, scope)
  const [metrics, analytics, period, activity, periodActivity, setup] = await Promise.all([
    getDashboardMetrics(),
    getDashboardAnalytics('30d').then(staffDashboardAnalytics),
    getDashboardPeriod('30d').then(staffTopProducts),
    getDashboardActivity({ weeks: 26, channel: 'all' }).then(staffTopProducts).catch(() => null),
    getDashboardActivity({ range: '30d', channel: 'all' }).then(staffTopProducts).catch(() => null),
    setupTenantId()
      .then(tenantId => getSetupGuide({ role, scopes }, tenantId))
      .catch(() => null),
  ])
  const a = analytics.insights.attention

  // i18n-keys: admin.core.dashboard.actions.*
  const labelled = (x: QuickAction) => ({ ...x, label: t(`dashboard.actions.${x.id}`) })
  const visibleQuick = QUICK_ACTIONS.filter(x => can(x.scope)).map(labelled)
  const visibleMore = MORE_ACTIONS.filter(x => can(x.scope)).map(labelled)

  const canSeeTasks = can('tasks:read')
  const myTasks = canSeeTasks ? await getMyPendingTasks(adminId) : []

  // Session scopes are already narrowed to the plan, so a chip never links into a module this admin cannot open.
  const candidates: Alert[] = [
    {
      group: 'orders',
      id: 'pendingOrders',
      count: metrics.funnel.pending,
      tone: 'amber',
      path: '/admin/orders?status=pending',
    },
    {
      group: 'orders',
      id: 'pendingOver24h',
      count: a.pendingOver24h,
      tone: 'red',
      path: '/admin/orders?status=pending',
    },
    {
      group: 'orders',
      id: 'unshippedOver48h',
      count: a.unshippedOver48h,
      tone: 'red',
      path: '/admin/orders?status=processing',
    },
    {
      group: 'orders',
      id: 'cancelRequests',
      count: a.cancelRequested,
      tone: 'amber',
      path: '/admin/orders?status=cancel_requested',
    },
    {
      group: 'orders',
      id: 'deliveryAttempted',
      count: a.deliveryAttempted,
      tone: 'amber',
      path: '/admin/orders?status=out_for_delivery',
    },
    { group: 'orders', id: 'unpaidOnline', count: a.unpaidOnline, tone: 'amber', path: '/admin/orders' },
    {
      group: 'stock',
      id: 'lowStock',
      count: analytics.inventory.lowStock,
      tone: 'amber',
      path: '/admin/inventory',
      scope: 'inventory:read',
    },
    {
      group: 'stock',
      id: 'outOfStock',
      count: analytics.inventory.outOfStock,
      tone: 'red',
      path: '/admin/inventory',
      scope: 'inventory:read',
    },
    {
      group: 'stock',
      id: 'sellingButOut',
      count: a.sellingButOut,
      tone: 'red',
      path: '/admin/inventory',
      scope: 'inventory:read',
    },
    {
      group: 'stock',
      id: 'restockSoon',
      count: a.restockSoon,
      tone: 'amber',
      path: '/admin/inventory',
      scope: 'inventory:read',
    },
    {
      group: 'stock',
      id: 'expiringBatches',
      count: a.expiringBatches,
      tone: 'amber',
      path: '/admin/inventory',
      scope: 'inventory:read',
    },
    {
      group: 'stock',
      id: 'expiredBatches',
      count: a.expiredBatches,
      tone: 'red',
      path: '/admin/inventory',
      scope: 'inventory:read',
    },
    {
      group: 'stock',
      id: 'backInStock',
      count: a.backInStockWaitlist,
      tone: 'amber',
      path: '/admin/inventory',
      scope: 'inventory:read',
    },
    {
      group: 'returns',
      id: 'openReturns',
      count: a.openReturns,
      tone: 'red',
      path: '/admin/returns',
      scope: 'returns:read',
    },
    {
      group: 'returns',
      id: 'rtoInTransit',
      count: analytics.returns.rtoInTransit,
      tone: 'amber',
      path: '/admin/returns',
      scope: 'returns:read',
    },
    {
      group: 'customers',
      id: 'replyApprovals',
      count: a.replyApprovals,
      tone: 'red',
      path: '/admin/support?filter=approval',
      scope: 'customers:read',
    },
    {
      group: 'customers',
      id: 'supportOpen',
      count: a.supportOpen,
      tone: 'amber',
      path: '/admin/crm',
      scope: 'crm:read',
    },
    {
      group: 'customers',
      id: 'pendingReviews',
      count: a.pendingReviews,
      tone: 'amber',
      path: '/admin/reviews',
      scope: 'reviews:read',
    },
    {
      group: 'customers',
      id: 'overdueTasks',
      count: a.overdueTasks,
      tone: 'red',
      path: '/admin/tasks',
      scope: 'tasks:read',
    },
    {
      group: 'customers',
      id: 'churnHigh',
      count: a.churnHigh,
      tone: 'amber',
      path: '/admin/crm',
      scope: 'crm:read',
    },
    {
      group: 'business',
      id: 'pendingRfqs',
      count: a.pendingRfqs,
      tone: 'amber',
      path: '/admin/business/rfqs',
      scope: 'business_rfqs:read',
    },
    {
      group: 'business',
      id: 'overdueBills',
      count: a.overdueBills,
      tone: 'red',
      path: '/admin/financial',
      scope: 'financial:read',
    },
  ]
  const alerts = candidates.filter(x => x.count > 0 && (!x.scope || can(x.scope)))
  // i18n-keys: admin.core.dashboard.alerts.*
  // i18n-keys: admin.core.dashboard.alertGroups.*
  const attention: AttentionItem[] = alerts.map(x => ({
    key: `${x.group}:${x.id}`,
    severity: x.tone === 'red' ? 'critical' : 'warning',
    title: t(`dashboard.alerts.${x.id}`, { count: x.count }),
    sub: t(`dashboard.alertGroups.${x.group}`),
    href: ap(x.path, host),
  }))

  const opsBlock = (
    <div className="space-y-4">
      <SupportRequestsAlert />
      {setup && <SetupProgressCard guide={setup} host={host} />}
      <QuickActionBar primary={visibleQuick} more={visibleMore} host={host} />
    </div>
  )

  const footerBlock = (
    <div className="space-y-4">
      {canSeeTasks && <PendingTasksCard tasks={myTasks} viewAllHref={ap('/admin/tasks', host)} />}
      <AttentionList items={attention} title={`${alerts.length ? t('dashboard.attention.titleCount', { count: alerts.length }) : t('dashboard.attention.title')} · ${t('dashboard.now')}`} empty={t('dashboard.attention.empty')} />
    </div>
  )

  return (
    <div className="p-4 sm:p-6">
      <AnalyticsDashboardClient
        initial={analytics}
        initialPeriod={period}
        activity={activity}
        periodActivity={periodActivity}
        metrics={metrics}
        host={host}
        username={displayName}
        ops={opsBlock}
        footer={footerBlock}
      />
    </div>
  )
}
