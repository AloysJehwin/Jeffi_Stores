import { buildWhere, sortClause, withColumnSorts, type FilterQuery, type SortDef } from '@jeffi/list-filters'
import { controlPlanePool } from '@/lib/tenant-registry'
import { WALLET_ENTITY } from '@/lib/filters/entities/wallet'
import { walletEntryDetails, type WalletEntryDetail } from './wallet-entry-detail'

// This store's wallet ledger (control-plane DB), one page over the list's filters, newest first,
// with the credit / debit totals of every matching entry.

export interface LedgerRow {
  id: string
  entry_type: 'recharge' | 'debit' | 'adjustment'
  category: string | null
  amount: string
  external_ref: string | null
  order_ref: string | null
  awb: string | null
  note: string | null
  occurred_at: string
  detail?: WalletEntryDetail
}

const SORT: SortDef = withColumnSorts({
  sorts: {
    date: 'wl.occurred_at',
    cat: 'COALESCE(wl.category, wl.entry_type)',
    ref: 'COALESCE(wl.order_ref, wl.awb, wl.note)',
    amount: 'wl.amount',
  },
  defaultSql: 'wl.occurred_at DESC',
  tiebreak: 'wl.id DESC',
}, WALLET_ENTITY)

export async function listWalletLedger(q: FilterQuery, page: number, pageSize: number, sort?: { get(name: string): string | null }) {
  const ctx = (await WALLET_ENTITY.context?.(q)) ?? {}
  const w = buildWhere(WALLET_ENTITY, q, 1, { ctx })
  const pool = controlPlanePool()
  const [rows, sums] = await Promise.all([
    pool.query<LedgerRow>(
      `SELECT wl.id, wl.entry_type, wl.category, wl.amount, wl.external_ref, wl.order_ref, wl.awb, wl.note, wl.occurred_at
         FROM wallet_ledger wl ${w.where}
        ${sortClause(sort ?? new URLSearchParams(), SORT)}
        LIMIT $${w.nextIdx} OFFSET $${w.nextIdx + 1}`,
      [...w.params, pageSize, (Math.max(1, page) - 1) * pageSize]
    ),
    pool.query<{ total: number; credit: string; debit: string }>(
      `SELECT COUNT(*)::int AS total,
              COALESCE(SUM(wl.amount) FILTER (WHERE wl.amount >= 0), 0) AS credit,
              COALESCE(-SUM(wl.amount) FILTER (WHERE wl.amount < 0), 0) AS debit
         FROM wallet_ledger wl ${w.where}`,
      w.params
    ),
  ])
  const s = sums.rows[0]
  const details = await walletEntryDetails(rows.rows).catch(() => new Map<string, WalletEntryDetail>())
  return {
    rows: rows.rows.map(r => ({ ...r, occurred_at: new Date(r.occurred_at).toISOString(), detail: details.get(r.id) })),
    total: s?.total ?? 0,
    credit: Number(s?.credit ?? 0),
    debit: Number(s?.debit ?? 0),
  }
}
