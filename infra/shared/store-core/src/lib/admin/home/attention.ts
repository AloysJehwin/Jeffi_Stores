import type { DashboardAnalytics, getDashboardMetrics } from '@/lib/queries/dashboard'

// The "needs attention" candidates shared by the dashboard and Home. Session scopes are already
// narrowed to the plan, so an alert never links into a module this admin cannot open.

export type Tone = 'amber' | 'red'
export interface Alert {
  id: string
  count: number
  tone: Tone
  path: string
  scope?: string
  group: 'orders' | 'stock' | 'returns' | 'customers' | 'business'
}

type Metrics = Awaited<ReturnType<typeof getDashboardMetrics>>

/** Alerts with a count above zero that `can` may open, in the dashboard's order. */
export function attentionAlerts(metrics: Pick<Metrics, 'funnel'>, analytics: DashboardAnalytics, can: (scope: string) => boolean): Alert[] {
  const a = analytics.insights.attention
  const candidates: Alert[] = [
    { group: 'orders', id: 'pendingOrders', count: metrics.funnel.pending, tone: 'amber', path: '/admin/orders?status=pending' },
    { group: 'orders', id: 'pendingOver24h', count: a.pendingOver24h, tone: 'red', path: '/admin/orders?status=pending' },
    { group: 'orders', id: 'unshippedOver48h', count: a.unshippedOver48h, tone: 'red', path: '/admin/orders?status=processing' },
    { group: 'orders', id: 'cancelRequests', count: a.cancelRequested, tone: 'amber', path: '/admin/orders?status=cancel_requested' },
    { group: 'orders', id: 'deliveryAttempted', count: a.deliveryAttempted, tone: 'amber', path: '/admin/orders?status=out_for_delivery' },
    { group: 'orders', id: 'unpaidOnline', count: a.unpaidOnline, tone: 'amber', path: '/admin/orders' },
    { group: 'stock', id: 'lowStock', count: analytics.inventory.lowStock, tone: 'amber', path: '/admin/inventory', scope: 'inventory:read' },
    { group: 'stock', id: 'outOfStock', count: analytics.inventory.outOfStock, tone: 'red', path: '/admin/inventory', scope: 'inventory:read' },
    { group: 'stock', id: 'sellingButOut', count: a.sellingButOut, tone: 'red', path: '/admin/inventory', scope: 'inventory:read' },
    { group: 'stock', id: 'restockSoon', count: a.restockSoon, tone: 'amber', path: '/admin/inventory', scope: 'inventory:read' },
    { group: 'stock', id: 'expiringBatches', count: a.expiringBatches, tone: 'amber', path: '/admin/inventory', scope: 'inventory:read' },
    { group: 'stock', id: 'expiredBatches', count: a.expiredBatches, tone: 'red', path: '/admin/inventory', scope: 'inventory:read' },
    { group: 'stock', id: 'backInStock', count: a.backInStockWaitlist, tone: 'amber', path: '/admin/inventory', scope: 'inventory:read' },
    { group: 'returns', id: 'openReturns', count: a.openReturns, tone: 'red', path: '/admin/returns', scope: 'returns:read' },
    { group: 'returns', id: 'rtoInTransit', count: analytics.returns.rtoInTransit, tone: 'amber', path: '/admin/returns', scope: 'returns:read' },
    { group: 'customers', id: 'replyApprovals', count: a.replyApprovals, tone: 'red', path: '/admin/support?filter=approval', scope: 'customers:read' },
    { group: 'customers', id: 'supportOpen', count: a.supportOpen, tone: 'amber', path: '/admin/crm', scope: 'crm:read' },
    { group: 'customers', id: 'pendingReviews', count: a.pendingReviews, tone: 'amber', path: '/admin/reviews', scope: 'reviews:read' },
    { group: 'customers', id: 'overdueTasks', count: a.overdueTasks, tone: 'red', path: '/admin/tasks', scope: 'tasks:read' },
    { group: 'customers', id: 'churnHigh', count: a.churnHigh, tone: 'amber', path: '/admin/crm', scope: 'crm:read' },
    { group: 'business', id: 'pendingRfqs', count: a.pendingRfqs, tone: 'amber', path: '/admin/business/rfqs', scope: 'business_rfqs:read' },
    { group: 'business', id: 'waitingEnquiries', count: a.waitingEnquiries, tone: 'red', path: '/admin/enquiries?waiting=true', scope: 'enquiries:read' },
    { group: 'business', id: 'overdueBills', count: a.overdueBills, tone: 'red', path: '/admin/financial', scope: 'financial:read' },
  ]
  return candidates.filter(x => x.count > 0 && (!x.scope || can(x.scope)))
}
