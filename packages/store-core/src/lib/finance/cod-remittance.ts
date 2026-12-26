import 'server-only'
import { queryMany, queryOne } from '@/lib/shared/db'
import { bucketFor, previousPeriod, type Period } from '@/lib/overview/period'
import { fillSeries } from './overview-period'
import type { FinanceOverviewContract } from './overview-contract'
import { inStoreDays, storeDay } from './store-days'
// Same shape as the kit chart's TrendPoint (lib code may not import components).
type TrendPoint = { label: string } & Record<string, number | string>

/** A cash on delivery order still going on: no cash is waited for on a cancelled or returned one, its refund stands on its own. */
export const LIVE_COD = `payment_mode = 'cod' AND status NOT IN ('cancelled', 'returned', 'draft', 'cancel_rejected')`

// The day an order counts on, by where its cash is: ordered, collected at the door, with the store. Figures and list
// share it, so they add up. An order in any other state (refunded, failed) has none.
const COLLECTED_ON = 'COALESCE(delivered_at, created_at)'
const REMITTED_ON = `COALESCE(cod_remitted_at, paid_at, ${COLLECTED_ON})`
const DAY = `CASE payment_status WHEN 'cod_pending' THEN created_at WHEN 'cod_collected' THEN ${COLLECTED_ON} WHEN 'paid' THEN ${REMITTED_ON} END`
const inRange = (expr: string) => inStoreDays(expr, '$1', '$2')
const bucketOf = (expr: string) => `date_trunc($3::text, ${storeDay(expr)})::date::text`

const n = (v: unknown) => (v == null ? 0 : Number(v) || 0)

export type CodStatus = 'cod_pending' | 'cod_collected' | 'paid'
export const STATUS_KEYS: readonly CodStatus[] = ['cod_pending', 'cod_collected', 'paid']

export interface CodTotals {
  collected_count: number
  collected_amount: number
  pending_count: number
  pending_amount: number
  remitted_count: number
  remitted_amount: number
}

export interface CodByStatus {
  key: CodStatus
  count: number
  amount: number
}

export interface CodTopRow {
  id: string
  order_number: string
  customer_name: string | null
  payment_status: string
  total_amount: number
  delivered_at: string | null
  cod_remitted_at: string | null
}

export type CodOverview = Omit<FinanceOverviewContract<CodTotals, CodByStatus>, 'series' | 'top'> & {
  series: TrendPoint[]
  by_dim: CodByStatus[]
  /** Every order of the period, newest first. */
  top: CodTopRow[]
}

export async function codTotals(p: Period): Promise<CodTotals> {
  const row = await queryOne<Record<string, string>>(
    `SELECT
       COUNT(*) FILTER (WHERE payment_status = 'cod_collected') AS collected_count,
       COALESCE(SUM(total_amount) FILTER (WHERE payment_status = 'cod_collected'), 0) AS collected_amount,
       COUNT(*) FILTER (WHERE payment_status = 'cod_pending') AS pending_count,
       COALESCE(SUM(total_amount) FILTER (WHERE payment_status = 'cod_pending'), 0) AS pending_amount,
       COUNT(*) FILTER (WHERE payment_status = 'paid') AS remitted_count,
       COALESCE(SUM(total_amount) FILTER (WHERE payment_status = 'paid'), 0) AS remitted_amount
     FROM orders WHERE ${LIVE_COD} AND ${inRange(DAY)}`,
    [p.from, p.to]
  ).catch(() => null)
  return {
    collected_count: n(row?.collected_count),
    collected_amount: n(row?.collected_amount),
    pending_count: n(row?.pending_count),
    pending_amount: n(row?.pending_amount),
    remitted_count: n(row?.remitted_count),
    remitted_amount: n(row?.remitted_amount),
  }
}

export async function codOverview(p: Period, status: CodStatus | 'all'): Promise<CodOverview> {
  const prev = previousPeriod(p)
  const bucket = bucketFor(p)
  const [current, previous, seriesRows, topRows] = await Promise.all([
    codTotals(p),
    codTotals(prev),
    queryMany<{ b: string; k: string; v: string }>(
      `SELECT ${bucketOf(COLLECTED_ON)} AS b, 'collected' AS k, COALESCE(SUM(total_amount), 0) AS v
         FROM orders
         WHERE ${LIVE_COD} AND payment_status IN ('cod_collected', 'paid') AND ${inRange(COLLECTED_ON)}
         GROUP BY 1
       UNION ALL
       SELECT ${bucketOf(REMITTED_ON)} AS b, 'remitted' AS k, COALESCE(SUM(total_amount), 0) AS v
         FROM orders
         WHERE ${LIVE_COD} AND payment_status = 'paid' AND ${inRange(REMITTED_ON)}
         GROUP BY 1`,
      [p.from, p.to, bucket]
    ).catch(() => []),
    queryMany<CodTopRow & { total_amount: string }>(
      `SELECT id, order_number, customer_name, payment_status, total_amount, delivered_at,
         CASE WHEN payment_status = 'paid' THEN COALESCE(cod_remitted_at, paid_at) ELSE cod_remitted_at END AS cod_remitted_at
       FROM orders
       WHERE ${LIVE_COD} AND ($3 = 'all' OR payment_status = $3) AND ${inRange(DAY)}
       ORDER BY ${DAY} DESC, created_at DESC, id`,
      [p.from, p.to, status]
    ).catch(() => []),
  ])
  const by_dim: CodByStatus[] = [
    { key: 'cod_collected', count: current.collected_count, amount: current.collected_amount },
    { key: 'cod_pending', count: current.pending_count, amount: current.pending_amount },
    { key: 'paid', count: current.remitted_count, amount: current.remitted_amount },
  ]
  return {
    range: p,
    previous_range: prev,
    bucket,
    current,
    previous,
    series: fillSeries(p, bucket, ['collected', 'remitted'] as const, seriesRows),
    by_dim,
    top: topRows.map(r => ({
      id: r.id,
      order_number: r.order_number,
      customer_name: r.customer_name,
      payment_status: r.payment_status,
      total_amount: n(r.total_amount),
      delivered_at: r.delivered_at,
      cod_remitted_at: r.cod_remitted_at,
    })),
  }
}

