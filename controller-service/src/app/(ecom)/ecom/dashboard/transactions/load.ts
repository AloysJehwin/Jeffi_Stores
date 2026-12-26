import 'server-only'
import { controlPlanePool, getTenantBilling, type TenantTransaction } from '@/lib/tenant-registry'
import { moneyCurrency } from '@/lib/orders/store-money'

export const TXN_SHOW = ['all', 'online', 'cod', 'refunded'] as const
export type TxnShow = (typeof TXN_SHOW)[number]

const WHERE = {
  online: 'AND t.is_cod IS NOT TRUE',
  cod: 'AND t.is_cod',
  refunded: "AND t.status IN ('refunded', 'partially_refunded')",
} as const

/**
 * One page of transactions under a filter. `count` and `filtered` follow the filter; `billing.totals` does not. The sums
 * add up the store's currency only; the rows and the count keep every transaction.
 */
export async function loadTransactions(tenantId: string, show: TxnShow, limit: number, offset: number, currency?: string | null) {
  const billing = await getTenantBilling(tenantId, { transactions: { limit: show === 'all' ? limit : 0, offset }, ledger: { limit: 0 }, currency })
  if (show === 'all') return { billing, rows: billing.transactions, count: billing.transactionCount, filtered: billing.totals }
  const pool = controlPlanePool()
  const [rows, agg] = await Promise.all([
    pool.query(
      `SELECT t.*, s.settled_at AS payout_at, s.utr AS payout_utr
         FROM tenant_transactions t LEFT JOIN linked_account_settlements s ON s.id = t.recipient_settlement_id
        WHERE t.tenant_id=$1 ${WHERE[show]} ORDER BY t.occurred_at DESC LIMIT $2 OFFSET $3`,
      [tenantId, limit, offset]
    ),
    pool.query(
      `SELECT count(*)::int AS n, COALESCE(SUM(t.gross_amount) FILTER (WHERE t.currency = $2),0) AS gross,
              COALESCE(SUM(t.tenant_share) FILTER (WHERE t.currency = $2),0) AS share,
              COALESCE(SUM(t.platform_commission) FILTER (WHERE t.currency = $2),0) AS comm,
              COALESCE(SUM(t.gateway_fee) FILTER (WHERE t.currency = $2),0) AS fees
         FROM tenant_transactions t WHERE t.tenant_id=$1 ${WHERE[show]}`,
      [tenantId, moneyCurrency(currency)]
    ),
  ])
  const a = agg.rows[0] ?? {}
  return {
    billing,
    rows: rows.rows as TenantTransaction[],
    count: Number(a.n ?? 0),
    filtered: { gross: Number(a.gross ?? 0), tenantShare: Number(a.share ?? 0), commission: Number(a.comm ?? 0), fees: Number(a.fees ?? 0) },
  }
}
