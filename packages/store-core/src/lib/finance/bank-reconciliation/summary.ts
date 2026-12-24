import 'server-only'
import { queryMany, queryOne } from '@/lib/shared/db'
import type { BankMonthRow, BankSummary } from './types'
import { int, isIsoDate } from './normalize'

// KPIs for the Bank tab: how much of the money that moved is accounted for, what is still open, per month.

export async function bankSummary(f: { accountId?: string | null; from?: string | null; to?: string | null } = {}): Promise<BankSummary> {
  const params: unknown[] = []
  const conds: string[] = []
  if (f.accountId) conds.push(`account_id = $${params.push(f.accountId)}::uuid`)
  if (isIsoDate(f.from)) conds.push(`txn_date >= $${params.push(f.from)}::date`)
  if (isIsoDate(f.to)) conds.push(`txn_date <= $${params.push(f.to)}::date`)
  const w = conds.length ? `WHERE ${conds.join(' AND ')}` : ''
  const OPEN = `match_status IN ('unmatched','suggested','partial')`
  // Ignored lines count as accounted for; linked amounts never count above the line's own amount.
  const DONE = `CASE WHEN match_status = 'ignored' THEN credit_paise + debit_paise ELSE LEAST(matched_paise, credit_paise + debit_paise) END`

  const [k, months, balances] = await Promise.all([
    queryOne<Record<string, string | null>>(
      `SELECT COUNT(*) AS lines,
              COUNT(*) FILTER (WHERE match_status IN ('matched','ignored')) AS reconciled,
              COALESCE(SUM(credit_paise + debit_paise), 0) AS total,
              COALESCE(SUM(${DONE}), 0) AS done,
              COALESCE(SUM(credit_paise - LEAST(matched_paise, credit_paise)) FILTER (WHERE credit_paise > 0 AND ${OPEN}), 0) AS open_in,
              COUNT(*) FILTER (WHERE credit_paise > 0 AND ${OPEN}) AS open_in_n,
              COALESCE(SUM(debit_paise - LEAST(matched_paise, debit_paise)) FILTER (WHERE debit_paise > 0 AND ${OPEN}), 0) AS open_out,
              COUNT(*) FILTER (WHERE debit_paise > 0 AND ${OPEN}) AS open_out_n,
              COUNT(*) FILTER (WHERE match_status = 'suggested') AS suggested,
              MAX(txn_date)::text AS last
         FROM bank_transactions ${w}`,
      params
    ),
    queryMany<Record<string, string | null>>(
      `SELECT to_char(date_trunc('month', txn_date), 'YYYY-MM') AS month,
              SUM(credit_paise) AS credit, SUM(debit_paise) AS debit,
              SUM(${DONE}) FILTER (WHERE credit_paise > 0) AS matched_in,
              SUM(${DONE}) FILTER (WHERE debit_paise > 0) AS matched_out,
              SUM(credit_paise - LEAST(matched_paise, credit_paise)) FILTER (WHERE credit_paise > 0 AND ${OPEN}) AS open_in,
              SUM(debit_paise - LEAST(matched_paise, debit_paise)) FILTER (WHERE debit_paise > 0 AND ${OPEN}) AS open_out,
              (array_agg(balance_paise - credit_paise + debit_paise ORDER BY txn_date, line_index) FILTER (WHERE balance_paise IS NOT NULL))[1] AS opening,
              (array_agg(balance_paise ORDER BY txn_date DESC, line_index DESC) FILTER (WHERE balance_paise IS NOT NULL))[1] AS closing
         FROM bank_transactions ${w}
        GROUP BY 1 ORDER BY 1 DESC LIMIT 24`,
      params
    ),
    // Latest printed balance of each open account (or the one asked for).
    queryMany<{ balance: string | null }>(
      `SELECT b.balance_paise AS balance FROM bank_accounts a
         JOIN LATERAL (SELECT t.balance_paise FROM bank_transactions t WHERE t.account_id = a.id AND t.balance_paise IS NOT NULL
                        ORDER BY t.txn_date DESC, t.line_index DESC LIMIT 1) b ON true
        WHERE ${f.accountId ? 'a.id = $1::uuid' : 'a.archived_at IS NULL'}`,
      f.accountId ? [f.accountId] : []
    ),
  ])

  const total = int(k?.total)
  const perAccount = !!f.accountId
  return {
    matchedPct: total > 0 ? Math.round((int(k?.done) / total) * 1000) / 10 : 0,
    lines: int(k?.lines),
    reconciledLines: int(k?.reconciled),
    unmatchedIn: { paise: int(k?.open_in), count: int(k?.open_in_n) },
    unmatchedOut: { paise: int(k?.open_out), count: int(k?.open_out_n) },
    suggested: int(k?.suggested),
    lastStatementDate: k?.last ?? null,
    balancePaise: balances.length ? balances.reduce((s, b) => s + int(b.balance), 0) : null,
    months: months.map(
      (m): BankMonthRow => ({
        month: String(m.month),
        creditPaise: int(m.credit),
        debitPaise: int(m.debit),
        matchedInPaise: int(m.matched_in),
        matchedOutPaise: int(m.matched_out),
        unmatchedInPaise: int(m.open_in),
        unmatchedOutPaise: int(m.open_out),
        // Balances only add up within one account.
        openingPaise: perAccount && m.opening != null ? int(m.opening) : null,
        closingPaise: perAccount && m.closing != null ? int(m.closing) : null,
      })
    ),
  }
}
