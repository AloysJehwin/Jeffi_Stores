import 'server-only'
import { controlPlanePool, getTenantBilling, type LedgerEntry } from '@/lib/tenant-registry'

export const LEDGER_SHOW = ['all', 'in', 'out'] as const
export type LedgerShow = (typeof LEDGER_SHOW)[number]

const WHERE = { in: 'AND amount > 0', out: 'AND amount < 0' } as const

/** One page of the settlement ledger, filtered; the balance and totals are always over the whole ledger. */
export async function loadLedger(tenantId: string, show: LedgerShow, limit: number, offset: number) {
  const billing = await getTenantBilling(tenantId, { ledger: { limit: show === 'all' ? limit : 0, offset }, transactions: { limit: 0 } })
  if (show === 'all') return { billing, rows: billing.ledger, count: billing.ledgerCount }
  const pool = controlPlanePool()
  const [rows, n] = await Promise.all([
    pool.query(`SELECT id, entry_type, amount, note, occurred_at FROM settlement_ledger WHERE tenant_id=$1 ${WHERE[show]} ORDER BY occurred_at DESC LIMIT $2 OFFSET $3`, [tenantId, limit, offset]),
    pool.query(`SELECT count(*)::int AS n FROM settlement_ledger WHERE tenant_id=$1 ${WHERE[show]}`, [tenantId]),
  ])
  return { billing, rows: rows.rows as LedgerEntry[], count: Number(n.rows[0]?.n ?? 0) }
}
