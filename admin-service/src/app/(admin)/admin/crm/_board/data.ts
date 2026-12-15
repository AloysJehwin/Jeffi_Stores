import type { getCrmDashboardData } from '@/lib/shared/admin-crm'
import type { AnalyticsRange } from '@/lib/queries/shared'
import type { RfmCell, TrendRow } from '@/lib/crm/overview'
import { matchPreset, spanDays, type Period } from '@/lib/overview/period'
import type { Stage } from './ui'

/** The period-free snapshot: segments, watchlists, tasks, health and recent activity. */
export type CrmSnapshot = Awaited<ReturnType<typeof getCrmDashboardData>>

/** Every registered customer in exactly one stage, from the RFM grid plus those who never ordered. */
export function lifecycle(rfm: RfmCell[], leads: number): Record<Stage, number> {
  const out: Record<Stage, number> = { lead: leads, first: 0, returning: 0, loyal: 0, atRisk: 0, lapsed: 0 }
  for (const c of rfm) {
    if (c.r >= 3) out.lapsed += c.customers
    else if (c.r === 2) out.atRisk += c.customers
    else if (c.f === 0) out.first += c.customers
    else if (c.f === 3) out.loyal += c.customers
    else out.returning += c.customers
  }
  return out
}

/** The range-based insight cards only know fixed windows: the one that fits the period, and whether it is exact. */
export function insightsWindow(p: Period, today?: string): { range: AnalyticsRange; exact: boolean } {
  const preset = matchPreset(p, today)
  if (preset === 'today' || preset === '7d' || preset === '30d' || preset === '90d' || preset === 'month') return { range: preset, exact: true }
  const d = spanDays(p)
  return { range: d <= 1 ? 'today' : d <= 7 ? '7d' : d <= 31 ? '30d' : d <= 90 ? '90d' : 'year', exact: false }
}

export const revenueOf = (r: TrendRow) => r.newRevenue + r.returningRevenue
export const buyersOf = (r: TrendRow) => r.newBuyers + r.returningBuyers
