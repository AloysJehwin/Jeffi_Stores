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
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { attentionAlerts } from '@/lib/admin/home/attention'
import { QUICK_ACTIONS, MORE_ACTIONS, openActions, type QuickAction } from '@/lib/admin/home/actions'
import { adminCookieName } from '@/lib/auth/admin-cookie'
import { getTranslations } from 'next-intl/server'
import { getStoreRegion } from '@/lib/region/store-region-server'

export const dynamic = 'force-dynamic'
export const revalidate = 0

interface PendingTask {
  id: string
  title: string
  priority: string
  due_date: string | null
  overdue: boolean
  customer_name: string | null
  key: string | null
}

// Overdue first, then urgent to low, then soonest due.
async function getMyPendingTasks(adminId: string): Promise<PendingTask[]> {
  if (!adminId) return []
  return queryMany<PendingTask>(
    `SELECT ct.id::text, ct.title, ct.priority,
            ct.due_date::text,
            (ct.due_date IS NOT NULL AND ct.due_date < CURRENT_DATE) AS overdue,
            NULLIF(TRIM(COALESCE(u.first_name,'') || ' ' || COALESCE(u.last_name,'')), '') AS customer_name,
            p.key || '-' || ct.number AS key
       FROM tasks ct
       LEFT JOIN task_projects p ON p.id = ct.project_id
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
  const [region, metrics, analytics, period, activity, periodActivity, setup] = await Promise.all([
    getStoreRegion(),
    getDashboardMetrics(),
    getDashboardAnalytics('30d').then(staffDashboardAnalytics),
    getDashboardPeriod('30d').then(staffTopProducts),
    getDashboardActivity({ weeks: 26, channel: 'all' }).then(staffTopProducts).catch(() => null),
    getDashboardActivity({ range: '30d', channel: 'all' }).then(staffTopProducts).catch(() => null),
    setupTenantId()
      .then(tenantId => getSetupGuide({ role, scopes }, tenantId))
      .catch(() => null),
  ])

  // i18n-keys: admin.core.dashboard.actions.*
  const labelled = (x: QuickAction) => ({ ...x, label: t(`dashboard.actions.${x.id}`) })
  const visibleQuick = openActions(QUICK_ACTIONS, can, region.isIndia).map(labelled)
  const visibleMore = openActions(MORE_ACTIONS, can, region.isIndia).map(labelled)

  const canSeeTasks = can('tasks:read')
  const myTasks = canSeeTasks ? await getMyPendingTasks(adminId) : []

  const alerts = attentionAlerts(metrics, analytics, can)
  // i18n-keys: admin.core.dashboard.alerts.*
  // i18n-keys: admin.core.dashboard.alertGroups.*
  const attention: AttentionItem[] = alerts.map(x => ({
    key: `${x.group}:${x.id}`,
    severity: x.tone === 'red' ? 'critical' : 'warning',
    title: t(`dashboard.alerts.${x.id}`, { count: x.count }),
    sub: t(`dashboard.alertGroups.${x.group}`),
    href: ap(x.path, host),
  }))

  // Keyed: the client places these among its own children, and an unkeyed streamed slot draws React's list-key warning.
  const opsBlock = (
    <div key="ops" className="space-y-4">
      <SupportRequestsAlert />
      {setup && <SetupProgressCard guide={setup} host={host} />}
      <QuickActionBar primary={visibleQuick} more={visibleMore} host={host} />
    </div>
  )

  const footerBlock = (
    <WidgetArea key="footer" area="dashboard.attention" kind="blocks" cols={1} className="space-y-4" outside tour="dashboard.attention">
      {canSeeTasks && <PendingTasksCard key="tasks" tasks={myTasks} viewAllHref={ap('/admin/tasks', host)} />}
      <AttentionList key="attention" items={attention} title={`${alerts.length ? t('dashboard.attention.titleCount', { count: alerts.length }) : t('dashboard.attention.title')} · ${t('dashboard.now')}`} empty={t('dashboard.attention.empty')} />
    </WidgetArea>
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
