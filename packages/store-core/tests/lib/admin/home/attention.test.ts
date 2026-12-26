import { describe, it, expect } from 'vitest'
import { attentionAlerts } from '@/lib/admin/home/attention'
import { QUICK_ACTIONS, MORE_ACTIONS, jumpTargets } from '@/lib/admin/home/actions'

const analytics: any = {
  inventory: { lowStock: 3, outOfStock: 0 },
  returns: { rtoInTransit: 0 },
  insights: {
    attention: {
      pendingOver24h: 0, unshippedOver48h: 0, cancelRequested: 2, deliveryAttempted: 0, unpaidOnline: 0, sellingButOut: 0, restockSoon: 0,
      expiringBatches: 0, expiredBatches: 0, backInStockWaitlist: 0, openReturns: 4, replyApprovals: 0, supportOpen: 0, pendingReviews: 0,
      overdueTasks: 0, churnHigh: 0, pendingRfqs: 0, waitingEnquiries: 0, overdueBills: 0,
    },
  },
}
const metrics: any = { funnel: { pending: 5 } }

describe('attentionAlerts', () => {
  it('keeps what has a count and what the caller may open, in the dashboard order', () => {
    const all = attentionAlerts(metrics, analytics, () => true)
    expect(all.map(a => a.id)).toEqual(['pendingOrders', 'cancelRequests', 'lowStock', 'openReturns'])
    expect(all[0]).toEqual({ group: 'orders', id: 'pendingOrders', count: 5, tone: 'amber', path: '/admin/orders?status=pending' })
  })
  it('drops an alert whose scope the caller lacks', () => {
    const can = (scope: string) => scope !== 'inventory:read' && scope !== 'returns:read'
    expect(attentionAlerts(metrics, analytics, can).map(a => a.id)).toEqual(['pendingOrders', 'cancelRequests'])
  })
})

describe('enquiries of other sites', () => {
  it('stand there once somebody waits longer than a day, for those who may read them', () => {
    const waiting = { ...analytics, insights: { attention: { ...analytics.insights.attention, waitingEnquiries: 2 } } }
    expect(attentionAlerts(metrics, waiting, () => true).at(-1)).toEqual({ group: 'business', id: 'waitingEnquiries', count: 2, tone: 'red', path: '/admin/enquiries?waiting=true', scope: 'enquiries:read' })
    expect(attentionAlerts(metrics, waiting, scope => scope !== 'enquiries:read').map(a => a.id)).not.toContain('waitingEnquiries')
  })
})

describe('quick actions', () => {
  it('offers up to six tiles the caller may open, main row first', () => {
    expect(jumpTargets(() => true).map(x => x.id)).toEqual(QUICK_ACTIONS.slice(0, 6).map(x => x.id))
    expect(jumpTargets(scope => scope === 'settings:read' || scope === 'inventory:read').map(x => x.id)).toEqual(['inventory', 'settings'])
    expect(jumpTargets(() => false)).toEqual([])
    // Abroad: no GST page, no Indian enquiry sites and no Delhivery pickups.
    const [india, abroad] = [true, false].map(india => jumpTargets(() => true, 99, india).map(x => x.id))
    expect(india.filter(id => !abroad.includes(id))).toEqual(['gst', 'enquiries', 'delhivery'])
  })
})
