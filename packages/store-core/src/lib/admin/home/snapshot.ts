import 'server-only'
import { getDashboardAnalytics, getDashboardMetrics } from '@/lib/queries'
import { staffDashboardAnalytics } from '@/lib/i18n/content/staff-lists'
import { queryOne } from '@/lib/shared/db'
import { hasScope } from '@/lib/auth/scopes'
import { getSetupGuide } from '@/lib/setup-guide/status'
import { setupTenantId } from '@/lib/setup-guide/route'
import { attentionAlerts, type Alert } from './attention'

// What Home shows, read for one admin. Each part checks its own scope, so the first page load and
// the refresh after an approved agent change give the same answer.

export interface TodayFigures {
  sales: number
  orders: number
  /** Sales against the whole of yesterday, in percent; null when yesterday had none. */
  pct: number | null
}

export interface HomeAlert extends Alert {
  label: string
}

export interface HomeSnapshot {
  /** The admin may open the dashboard. */
  dashboard: boolean
  alerts: HomeAlert[]
  today: TodayFigures | null
  yesterday: { sales: number; orders: number } | null
  setup: { done: number; total: number } | null
}

export interface HomeAuth {
  role: string
  scopes: string[]
}

export type Say = (key: string, values?: Record<string, number>) => string

const OPEN: Record<string, boolean> = { needs_attention: true, todo: true, in_progress: true }

// Today and yesterday start on the store's clock (India's for an Indian store); the day is counted back there, not in hours.
const TZ = '(SELECT public.store_tz())'
const TODAY = `(date_trunc('day', NOW() AT TIME ZONE ${TZ}) AT TIME ZONE ${TZ})`
const YESTERDAY = `((date_trunc('day', NOW() AT TIME ZONE ${TZ}) - INTERVAL '1 day') AT TIME ZONE ${TZ})`

async function orderCounts(): Promise<{ today: number; yesterday: number }> {
  const row = await queryOne<{ today: string; yesterday: string }>(`
    SELECT COUNT(*) FILTER (WHERE created_at >= ${TODAY}) AS today,
           COUNT(*) FILTER (WHERE created_at < ${TODAY}) AS yesterday
      FROM orders
     WHERE created_at >= ${YESTERDAY} AND NOT is_test
  `)
  return { today: parseInt(row?.today || '0'), yesterday: parseInt(row?.yesterday || '0') }
}

export async function loadHomeSnapshot(auth: HomeAuth, t: Say): Promise<HomeSnapshot> {
  const can = (scope: string) => hasScope(auth.role, auth.scopes, scope)
  const canSales = can('dashboard:read')
  const [metrics, analytics, counts, guide] = await Promise.all([
    getDashboardMetrics(),
    getDashboardAnalytics('30d').then(staffDashboardAnalytics),
    canSales ? orderCounts() : null,
    setupTenantId()
      .then(tenantId => getSetupGuide({ role: auth.role, scopes: auth.scopes }, tenantId))
      .catch(() => null),
  ])
  // The dashboard's order alerts carry no scope of their own (the page is gated); here they need orders:read.
  const alerts = attentionAlerts(metrics, analytics, can)
    .filter(a => a.group !== 'orders' || can('orders:read'))
    .map(a => ({ ...a, label: t(`dashboard.alerts.${a.id}`, { count: a.count }) })) // i18n-keys: admin.core.dashboard.alerts.*

  let setup: HomeSnapshot['setup'] = null
  if (guide && guide.steps.some(s => s.status === 'needs_attention' || (!s.optional && OPEN[s.status]))) {
    setup = { done: guide.counts.done, total: Math.max(1, guide.counts.total - guide.counts.skipped) }
  }
  const r = metrics.revenue
  return {
    dashboard: canSales,
    alerts,
    today: canSales ? { sales: r.today, orders: counts?.today ?? 0, pct: r.todayPct } : null,
    yesterday: canSales ? { sales: r.yesterday, orders: counts?.yesterday ?? 0 } : null,
    setup,
  }
}
