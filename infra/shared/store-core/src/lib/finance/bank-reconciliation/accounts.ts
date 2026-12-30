import 'server-only'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import type { BankAccountRow } from './types'
import { int, isIsoDate } from './normalize'

// The store's bank accounts. Only the last four digits of an account number are ever kept.

interface AccountDbRow {
  id: string
  bank_code: string
  bank_name: string
  account_last4: string | null
  ifsc: string | null
  nickname: string | null
  account_holder: string | null
  currency: string
  opening_balance_paise: string
  opening_balance_date: string | null
  archived_at: string | null
  imports: string
  lines: string
  open: string
  last_statement: string | null
  balance_paise: string | null
  balance_date: string | null
}

const toRow = (r: AccountDbRow): BankAccountRow => ({
  id: r.id,
  bankCode: r.bank_code,
  bankName: r.bank_name,
  last4: r.account_last4,
  ifsc: r.ifsc,
  nickname: r.nickname,
  holder: r.account_holder,
  currency: r.currency,
  openingBalancePaise: int(r.opening_balance_paise),
  openingBalanceDate: r.opening_balance_date,
  archived: !!r.archived_at,
  imports: int(r.imports),
  lines: int(r.lines),
  open: int(r.open),
  lastStatementDate: r.last_statement,
  balancePaise: r.balance_paise == null ? null : int(r.balance_paise),
  balanceDate: r.balance_date,
})

export const accountLabel = (a: { nickname: string | null; bankName: string; last4: string | null }) =>
  a.nickname || (a.last4 ? `${a.bankName} ••${a.last4}` : a.bankName)

/** SQL label matching accountLabel, for joins. */
export const ACCOUNT_LABEL_SQL = (alias: string) =>
  `COALESCE(NULLIF(${alias}.nickname, ''), ${alias}.bank_name || COALESCE(' ••' || ${alias}.account_last4, ''))`

export async function listAccounts(opts: { includeArchived?: boolean } = {}): Promise<BankAccountRow[]> {
  const rows = await queryMany<AccountDbRow>(
    `SELECT a.id, a.bank_code, a.bank_name, a.account_last4, a.ifsc, a.nickname, a.account_holder, a.currency,
            a.opening_balance_paise, a.opening_balance_date::text AS opening_balance_date, a.archived_at,
            (SELECT COUNT(*) FROM bank_statement_imports i WHERE i.account_id = a.id AND i.status = 'imported') AS imports,
            (SELECT COUNT(*) FROM bank_transactions t WHERE t.account_id = a.id) AS lines,
            (SELECT COUNT(*) FROM bank_transactions t WHERE t.account_id = a.id AND t.match_status IN ('unmatched','suggested','partial')) AS open,
            (SELECT MAX(t.txn_date)::text FROM bank_transactions t WHERE t.account_id = a.id) AS last_statement,
            b.balance_paise, b.txn_date::text AS balance_date
       FROM bank_accounts a
       LEFT JOIN LATERAL (SELECT t.balance_paise, t.txn_date FROM bank_transactions t
                           WHERE t.account_id = a.id AND t.balance_paise IS NOT NULL
                           ORDER BY t.txn_date DESC, t.line_index DESC LIMIT 1) b ON true
      WHERE $1::boolean OR a.archived_at IS NULL
      ORDER BY a.archived_at NULLS FIRST, a.created_at`,
    [!!opts.includeArchived]
  )
  return rows.map(toRow)
}

export interface AccountInput {
  bankCode: string
  bankName: string
  last4?: string | null
  ifsc?: string | null
  nickname?: string | null
  holder?: string | null
  currency?: string | null
  openingBalancePaise?: number | null
  openingBalanceDate?: string | null
}

export type AccountError = 'bank_required' | 'last4_invalid' | 'ifsc_invalid' | 'currency_invalid' | 'amount_invalid' | 'date_invalid'

const clean = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

/** Checks and trims what a form or a parsed statement gives; null fields stay null. */
export function normalizeAccountInput(raw: Partial<AccountInput>): { ok: true; value: AccountInput } | { ok: false; error: AccountError } {
  const bankCode = clean(raw.bankCode, 32)?.toLowerCase().replace(/[^a-z0-9_]/g, '_') ?? null
  const bankName = clean(raw.bankName, 120)
  if (!bankCode || !bankName) return { ok: false, error: 'bank_required' }
  const last4 = clean(raw.last4, 34)?.replace(/\D/g, '').slice(-4) || null
  if (raw.last4 && !last4) return { ok: false, error: 'last4_invalid' }
  const ifsc = clean(raw.ifsc, 11)?.toUpperCase() ?? null
  if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return { ok: false, error: 'ifsc_invalid' }
  const currency = (clean(raw.currency, 3) ?? 'INR').toUpperCase()
  if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, error: 'currency_invalid' }
  const opening = raw.openingBalancePaise ?? 0
  if (!Number.isSafeInteger(opening)) return { ok: false, error: 'amount_invalid' }
  const date = raw.openingBalanceDate || null
  if (date && !isIsoDate(date)) return { ok: false, error: 'date_invalid' }
  return {
    ok: true,
    value: { bankCode, bankName, last4, ifsc, nickname: clean(raw.nickname, 60), holder: clean(raw.holder, 120), currency, openingBalancePaise: opening, openingBalanceDate: date },
  }
}

export async function createAccount(a: AccountInput, adminId: string | null): Promise<string> {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO bank_accounts (bank_code, bank_name, account_last4, ifsc, nickname, account_holder, currency, opening_balance_paise, opening_balance_date, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [a.bankCode, a.bankName, a.last4 ?? null, a.ifsc ?? null, a.nickname ?? null, a.holder ?? null, a.currency ?? 'INR', a.openingBalancePaise ?? 0, a.openingBalanceDate ?? null, adminId]
  )
  return row!.id
}

export async function updateAccount(id: string, a: AccountInput): Promise<boolean> {
  const r = await query(
    `UPDATE bank_accounts SET bank_code = $2, bank_name = $3, account_last4 = $4, ifsc = $5, nickname = $6, account_holder = $7,
            currency = $8, opening_balance_paise = $9, opening_balance_date = $10, updated_at = NOW()
      WHERE id = $1`,
    [id, a.bankCode, a.bankName, a.last4 ?? null, a.ifsc ?? null, a.nickname ?? null, a.holder ?? null, a.currency ?? 'INR', a.openingBalancePaise ?? 0, a.openingBalanceDate ?? null]
  )
  return (r.rowCount ?? 0) > 0
}

export async function setArchived(id: string, archived: boolean): Promise<boolean> {
  const r = await query(`UPDATE bank_accounts SET archived_at = ${archived ? 'NOW()' : 'NULL'}, updated_at = NOW() WHERE id = $1`, [id])
  return (r.rowCount ?? 0) > 0
}

/** Deletes an account with no statements; one with history is archived instead. */
export async function removeAccount(id: string): Promise<'deleted' | 'archived' | null> {
  const used = await queryOne<{ n: string }>(`SELECT COUNT(*) AS n FROM bank_transactions WHERE account_id = $1`, [id])
  if (int(used?.n) > 0) return (await setArchived(id, true)) ? 'archived' : null
  const r = await query(`DELETE FROM bank_accounts WHERE id = $1`, [id])
  return (r.rowCount ?? 0) > 0 ? 'deleted' : null
}

export async function accountExists(id: string): Promise<boolean> {
  return !!(await queryOne(`SELECT 1 FROM bank_accounts WHERE id = $1`, [id]))
}

/** The open account a statement belongs to: same bank and last four digits. */
export async function findAccountFor(bankCode: string, last4: string | null): Promise<{ id: string; label: string } | null> {
  if (!last4) return null
  const row = await queryOne<{ id: string; label: string }>(
    `SELECT a.id, ${ACCOUNT_LABEL_SQL('a')} AS label FROM bank_accounts a
      WHERE a.archived_at IS NULL AND a.bank_code = $1 AND a.account_last4 = $2 ORDER BY a.created_at LIMIT 1`,
    [bankCode, last4]
  )
  return row ?? null
}
