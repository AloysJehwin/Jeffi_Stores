import 'server-only'
import type { PoolClient } from 'pg'
import { query, queryMany, queryOne, withTransaction } from '@/lib/shared/db'
import { splitFilterValues } from '@jeffi/list-filters'
import {
  BANK_CATEGORIES,
  BANK_CHANNELS,
  MATCH_STATUSES,
  recordHref,
  type BankCategory,
  type BankLinkRow,
  type BankLinkTarget,
  type BankMatchStatus,
  type BankSuggestion,
  type BankTxnDetail,
  type BankTxnRow,
} from './types'
import { amountQuery, int, isIsoDate } from './normalize'
import { ACCOUNT_LABEL_SQL } from './accounts'
import { insertLink, REFRESH_SQL } from './engine'
import { loadRecords } from './sources'
import { esc } from './candidate'
import { entryNumber } from '@/lib/numbering/entry-number'

// Reading and working the bank lines: filters, links, ignore, categories, and paying bills from a debit.

export interface TxnFilter {
  accountId?: string | null
  importId?: string | null
  from?: string | null
  to?: string | null
  /** One or more match states (or `open`), pipe-joined. */
  status?: string | null
  direction?: 'in' | 'out' | null
  /** One or more channels, pipe-joined. */
  channel?: string | null
  q?: string | null
  page?: number
  pageSize?: number
}

export interface TxnPage {
  rows: BankTxnRow[]
  total: number
  page: number
  pageSize: number
  creditPaise: number
  debitPaise: number
}

interface TxnDbRow {
  id: string
  account_id: string
  account_label: string
  import_id: string | null
  txn_date: string
  value_date: string | null
  description: string
  reference: string | null
  debit_paise: string
  credit_paise: string
  balance_paise: string | null
  channel: BankTxnRow['channel']
  utr: string | null
  counterparty: string | null
  counterparty_vpa: string | null
  counterparty_kind: BankTxnRow['counterpartyKind']
  counterparty_brand: string | null
  match_status: BankMatchStatus
  matched_paise: string
  category: BankCategory | null
  category_auto: boolean
  suggestion: BankSuggestion | null
  note: string | null
  link_type: BankLinkTarget | null
  link_id: string | null
  link_count: string | null
  reviewed_at?: string | null
  file_name?: string | null
}

const SELECT = `t.id, t.account_id, ${ACCOUNT_LABEL_SQL('a')} AS account_label, t.import_id, t.txn_date::text AS txn_date, t.value_date::text AS value_date,
  t.description, t.reference, t.debit_paise, t.credit_paise, t.balance_paise, t.channel, t.utr, t.counterparty, t.counterparty_vpa,
  t.counterparty_kind, t.counterparty_brand, t.match_status, t.matched_paise, t.category, t.category_auto, t.suggestion, t.note,
  fl.record_type AS link_type, fl.record_id AS link_id, fl.n AS link_count`
const FROM = `bank_transactions t JOIN bank_accounts a ON a.id = t.account_id
  LEFT JOIN LATERAL (SELECT m.record_type, m.record_id, COUNT(*) OVER () AS n FROM bank_matches m
                      WHERE m.bank_transaction_id = t.id ORDER BY m.matched_at LIMIT 1) fl ON true`

const OPEN_STATES = ['unmatched', 'suggested', 'partial']

function where(f: TxnFilter, params: unknown[]): string {
  const p = (v: unknown) => `$${params.push(v)}`
  const conds: string[] = []
  if (f.accountId) conds.push(`t.account_id = ${p(f.accountId)}::uuid`)
  if (f.importId) conds.push(`t.import_id = ${p(f.importId)}::uuid`)
  if (isIsoDate(f.from)) conds.push(`t.txn_date >= ${p(f.from)}::date`)
  if (isIsoDate(f.to)) conds.push(`t.txn_date <= ${p(f.to)}::date`)
  const states = [...new Set(splitFilterValues(f.status, { commas: true }).flatMap(s => (s === 'open' ? OPEN_STATES : MATCH_STATUSES.includes(s as BankMatchStatus) ? [s] : [])))]
  if (states.length) conds.push(`t.match_status = ANY(${p(states)}::text[])`)
  if (f.direction === 'in') conds.push('t.credit_paise > 0')
  if (f.direction === 'out') conds.push('t.debit_paise > 0')
  const channels = splitFilterValues(f.channel, { commas: true }).filter(c => (BANK_CHANNELS as readonly string[]).includes(c))
  if (channels.length) conds.push(`t.channel = ANY(${p(channels)}::text[])`)
  const q = f.q?.trim().slice(0, 80)
  if (q) {
    const like = p(`%${esc(q)}%`)
    const ors = [`t.description ILIKE ${like}`, `t.reference ILIKE ${like}`, `t.utr ILIKE ${like}`, `t.counterparty ILIKE ${like}`, `t.counterparty_vpa ILIKE ${like}`]
    const amount = amountQuery(q)
    if (amount) ors.push(`t.credit_paise = ${p(amount)} OR t.debit_paise = $${params.length}`)
    conds.push(`(${ors.join(' OR ')})`)
  }
  return conds.length ? `WHERE ${conds.join(' AND ')}` : ''
}

async function linkLabels(pairs: Array<{ type: BankLinkTarget; id: string }>) {
  const recs = pairs.length ? await loadRecords(pairs).catch(() => new Map()) : new Map()
  return (type: BankLinkTarget, id: string) => {
    const c = recs.get(`${type}:${id}`)
    return { label: c?.label ?? id, party: c?.party ?? null, href: recordHref(type, id, c ?? {}) }
  }
}

function toRow(r: TxnDbRow, label: Awaited<ReturnType<typeof linkLabels>>): BankTxnRow {
  return {
    id: r.id,
    accountId: r.account_id,
    accountLabel: r.account_label,
    importId: r.import_id,
    txnDate: r.txn_date,
    valueDate: r.value_date,
    description: r.description,
    reference: r.reference,
    debitPaise: int(r.debit_paise),
    creditPaise: int(r.credit_paise),
    balancePaise: r.balance_paise == null ? null : int(r.balance_paise),
    channel: r.channel,
    utr: r.utr,
    counterparty: r.counterparty,
    counterpartyVpa: r.counterparty_vpa,
    counterpartyKind: r.counterparty_kind,
    counterpartyBrand: r.counterparty_brand,
    status: r.match_status,
    matchedPaise: int(r.matched_paise),
    category: r.category,
    categoryAuto: r.category_auto,
    suggestion: r.match_status === 'suggested' ? r.suggestion : null,
    note: r.note,
    firstLink: r.link_type && r.link_id ? { type: r.link_type, ...label(r.link_type, r.link_id), more: Math.max(0, int(r.link_count) - 1) } : null,
  }
}

export async function listTransactions(f: TxnFilter): Promise<TxnPage> {
  const pageSize = Math.min(Math.max(f.pageSize ?? 50, 1), 200)
  const page = Math.max(f.page ?? 1, 1)
  const params: unknown[] = []
  const w = where(f, params)
  const [rows, agg] = await Promise.all([
    queryMany<TxnDbRow>(`SELECT ${SELECT} FROM ${FROM} ${w} ORDER BY t.txn_date DESC, t.line_index DESC, t.id LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, params),
    queryOne<{ n: string; c: string; d: string }>(
      `SELECT COUNT(*) AS n, COALESCE(SUM(t.credit_paise), 0) AS c, COALESCE(SUM(t.debit_paise), 0) AS d FROM bank_transactions t ${w}`,
      params
    ),
  ])
  const label = await linkLabels(rows.filter(r => r.link_type && r.link_id).map(r => ({ type: r.link_type!, id: r.link_id! })))
  return { rows: rows.map(r => toRow(r, label)), total: int(agg?.n), page, pageSize, creditPaise: int(agg?.c), debitPaise: int(agg?.d) }
}

export async function getTransaction(id: string): Promise<BankTxnDetail | null> {
  const row = await queryOne<TxnDbRow>(
    `SELECT ${SELECT}, t.reviewed_at, i.file_name FROM ${FROM} LEFT JOIN bank_statement_imports i ON i.id = t.import_id WHERE t.id = $1`,
    [id]
  )
  if (!row) return null
  const links = await queryMany<{
    id: string
    record_type: BankLinkTarget
    record_id: string
    amount_paise: string
    source: 'auto' | 'manual'
    confidence: number
    reason: string | null
    note: string | null
    matched_at: string
    matched_by: string | null
  }>(`SELECT id, record_type, record_id, amount_paise, source, confidence, reason, note, matched_at, matched_by FROM bank_matches WHERE bank_transaction_id = $1 ORDER BY matched_at`, [id])
  const label = await linkLabels(links.map(l => ({ type: l.record_type, id: l.record_id })))
  return {
    ...toRow(row, label),
    reviewedAt: row.reviewed_at ?? null,
    importFile: row.file_name ?? null,
    links: links.map(
      (l): BankLinkRow => ({
        id: l.id,
        type: l.record_type,
        recordId: l.record_id,
        amountPaise: int(l.amount_paise),
        source: l.source,
        confidence: int(l.confidence),
        reason: l.reason,
        note: l.note,
        matchedAt: l.matched_at,
        matchedBy: l.matched_by,
        ...label(l.record_type, l.record_id),
      })
    ),
  }
}

export type LinkError = 'not_found' | 'line_closed' | 'record_not_found' | 'direction_mismatch' | 'amount_invalid' | 'record_overlinked' | 'amount_exceeds_line' | 'conflict'

interface LineState {
  id: string
  txn_date: string
  debit_paise: string
  credit_paise: string
  match_status: string
  category: string | null
  utr: string | null
  reference: string | null
  channel: string
  linked: string
}

async function lockLine(client: PoolClient, id: string): Promise<LineState | null> {
  const r = await client.query<LineState>(
    `SELECT t.id, t.txn_date::text AS txn_date, t.debit_paise, t.credit_paise, t.match_status, t.category, t.utr, t.reference, t.channel,
            (SELECT COALESCE(SUM(m.amount_paise), 0) FROM bank_matches m WHERE m.bank_transaction_id = t.id) AS linked
       FROM bank_transactions t WHERE t.id = $1 FOR UPDATE`,
    [id]
  )
  return r.rows[0] ?? null
}

const methodFor = (channel: string) =>
  channel === 'upi' ? 'upi' : channel === 'cheque' ? 'cheque' : channel === 'cash' || channel === 'atm' ? 'cash' : 'bank_transfer'

/** Records a bill payment for a debit line; recomputes the bill's paid / partial status. */
async function payBill(client: PoolClient, line: LineState, expenseId: string, paise: number): Promise<string> {
  const r = await client.query<{ id: string }>(
    `INSERT INTO expense_payments (expense_id, amount, payment_date, payment_method, reference, notes)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [expenseId, (paise / 100).toFixed(2), line.txn_date, methodFor(line.channel), (line.utr || line.reference || '').slice(0, 255) || null, 'Bank statement']
  )
  await refreshBill(client, expenseId)
  return r.rows[0].id
}

async function refreshBill(client: PoolClient, expenseId: string) {
  await client.query(
    `UPDATE expenses e SET status = CASE WHEN p.paid >= e.total_amount THEN 'paid' WHEN p.paid > 0 THEN 'partial' ELSE 'unpaid' END, updated_at = NOW()
       FROM (SELECT COALESCE(SUM(amount), 0) AS paid FROM expense_payments WHERE expense_id = $1) p WHERE e.id = $1`,
    [expenseId]
  )
}

class LinkFail extends Error {
  constructor(readonly code: LinkError) {
    super(code)
  }
}

export interface LinkItem {
  type: BankLinkTarget
  id: string
  amountPaise?: number | null
}

/** Links records to a line; an open bill ('expense') is paid by the link. Linking the same record twice is a no-op. */
export async function linkRecords(lineId: string, items: LinkItem[], adminId: string | null, note?: string | null): Promise<{ ok: true } | { ok: false; error: LinkError }> {
  const records = await loadRecords(items)
  try {
    return await withTransaction(async client => {
      const line = await lockLine(client, lineId)
      if (!line) return { ok: false as const, error: 'not_found' as const }
      if (line.match_status === 'ignored' || line.category) return { ok: false as const, error: 'line_closed' as const }
      const amount = int(line.credit_paise) || int(line.debit_paise)
      const direction = int(line.credit_paise) > 0 ? 'credit' : 'debit'
      let open = amount - int(line.linked)
      const done = new Set((await client.query<{ k: string }>(`SELECT record_type || ':' || record_id AS k FROM bank_matches WHERE bank_transaction_id = $1`, [lineId])).rows.map(r => r.k))
      for (const item of items) {
        if (done.has(`${item.type}:${item.id}`)) continue
        const rec = records.get(`${item.type}:${item.id}`)
        if (!rec) throw new LinkFail('record_not_found')
        if (rec.direction !== direction) throw new LinkFail('direction_mismatch')
        const paise = item.amountPaise ?? Math.min(rec.remainingPaise, open)
        if (!Number.isSafeInteger(paise) || paise <= 0) throw new LinkFail('amount_invalid')
        if (paise > rec.remainingPaise) throw new LinkFail('record_overlinked')
        if (paise > open) throw new LinkFail('amount_exceeds_line')
        const isBill = item.type === 'expense'
        const recordId = isBill ? await payBill(client, line, item.id, paise) : item.id
        const ok = await insertLink(client, {
          lineId,
          type: isBill ? 'expense_payment' : item.type,
          recordId,
          amountPaise: paise,
          recordAmountPaise: isBill ? paise : rec.amountPaise,
          source: 'manual',
          confidence: 0,
          reason: isBill ? 'paid_bill' : null,
          note: note?.slice(0, 500) ?? null,
          by: adminId,
        })
        if (!ok) throw new LinkFail('conflict')
        open -= paise
      }
      await client.query(`UPDATE bank_transactions SET suggestion = NULL, reviewed_by = $2, reviewed_at = NOW() WHERE id = $1`, [lineId, adminId])
      await client.query(REFRESH_SQL, [[lineId]])
      return { ok: true as const }
    })
  } catch (err) {
    if (err instanceof LinkFail) return { ok: false, error: err.code }
    throw err
  }
}

/** Removes one link; a bill payment or expense the link created goes with it. */
export async function unlinkRecord(lineId: string, matchId: string): Promise<boolean> {
  return withTransaction(async client => {
    const r = await client.query<{ record_type: string; record_id: string; reason: string | null }>(
      `DELETE FROM bank_matches WHERE id = $1 AND bank_transaction_id = $2 RETURNING record_type, record_id, reason`,
      [matchId, lineId]
    )
    const m = r.rows[0]
    if (!m) return false
    if (m.record_type === 'expense_payment' && (m.reason === 'paid_bill' || m.reason === 'new_expense')) {
      const pay = await client.query<{ expense_id: string }>(`DELETE FROM expense_payments WHERE id = $1 RETURNING expense_id`, [m.record_id])
      const expenseId = pay.rows[0]?.expense_id
      if (expenseId && m.reason === 'new_expense')
        await client.query(`DELETE FROM expenses e WHERE e.id = $1 AND NOT EXISTS (SELECT 1 FROM expense_payments x WHERE x.expense_id = e.id)`, [expenseId])
      if (expenseId) await refreshBill(client, expenseId)
    }
    await client.query(REFRESH_SQL, [[lineId]])
    return true
  })
}

export type LineUpdateError = 'not_found' | 'has_links' | 'category_invalid'

export async function updateLine(
  id: string,
  patch: { ignored?: boolean; category?: string | null; note?: string | null },
  adminId: string | null
): Promise<{ ok: true } | { ok: false; error: LineUpdateError }> {
  return withTransaction(async client => {
    const line = await lockLine(client, id)
    if (!line) return { ok: false as const, error: 'not_found' as const }
    const linked = int(line.linked) > 0
    if (patch.category !== undefined && patch.category !== null && !BANK_CATEGORIES.includes(patch.category as BankCategory))
      return { ok: false as const, error: 'category_invalid' as const }
    if (linked && (patch.ignored === true || (patch.category !== undefined && patch.category !== null))) return { ok: false as const, error: 'has_links' as const }
    if (patch.ignored !== undefined)
      await client.query(`UPDATE bank_transactions SET match_status = $2, suggestion = CASE WHEN $3::boolean THEN NULL ELSE suggestion END WHERE id = $1`, [
        id,
        patch.ignored ? 'ignored' : 'unmatched',
        patch.ignored,
      ])
    if (patch.category !== undefined)
      await client.query(`UPDATE bank_transactions SET category = $2, category_auto = false, suggestion = CASE WHEN $2::varchar IS NULL THEN suggestion ELSE NULL END WHERE id = $1`, [
        id,
        patch.category,
      ])
    if (patch.note !== undefined) await client.query(`UPDATE bank_transactions SET note = $2 WHERE id = $1`, [id, patch.note?.trim().slice(0, 1000) || null])
    await client.query(`UPDATE bank_transactions SET reviewed_by = $2, reviewed_at = NOW() WHERE id = $1`, [id, adminId])
    await client.query(REFRESH_SQL, [[id]])
    return { ok: true as const }
  })
}

export interface ExpenseFromLine {
  supplierName: string
  description?: string | null
  gstin?: string | null
  taxPaise?: number | null
  notes?: string | null
}

export type ExpenseError = 'not_found' | 'not_debit' | 'line_closed' | 'nothing_open' | 'supplier_required' | 'tax_invalid'

/** Turns an unmatched debit into a paid expense (with its payment) and links it. */
export async function createExpenseFromLine(lineId: string, input: ExpenseFromLine, adminId: string | null): Promise<{ ok: true; expenseId: string; expenseNumber: string } | { ok: false; error: ExpenseError }> {
  const supplier = input.supplierName?.trim().slice(0, 255)
  if (!supplier) return { ok: false, error: 'supplier_required' }
  return withTransaction(async client => {
    const line = await lockLine(client, lineId)
    if (!line) return { ok: false as const, error: 'not_found' as const }
    if (int(line.debit_paise) <= 0) return { ok: false as const, error: 'not_debit' as const }
    if (line.match_status === 'ignored' || line.category) return { ok: false as const, error: 'line_closed' as const }
    const open = int(line.debit_paise) - int(line.linked)
    if (open <= 0) return { ok: false as const, error: 'nothing_open' as const }
    const tax = input.taxPaise ?? 0
    if (!Number.isSafeInteger(tax) || tax < 0 || tax >= open) return { ok: false as const, error: 'tax_invalid' as const }
    const expenseNumber = await entryNumber('expense', undefined, async () => {
      const seq = await client.query<{ n: number }>(
        `SELECT COALESCE(MAX(NULLIF(regexp_replace(expense_number, '\\D', '', 'g'), '')::bigint), 0) + 1 AS n FROM expenses WHERE expense_number ~ '^EXP-[0-9]+$'`
      )
      return `EXP-${String(seq.rows[0]?.n ?? 1).padStart(4, '0')}`
    })
    const exp = await client.query<{ id: string }>(
      `INSERT INTO expenses (expense_number, supplier_name, supplier_gstin, description, amount, tax_amount, total_amount, expense_date, status, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'unpaid',$9) RETURNING id`,
      [
        expenseNumber,
        supplier,
        input.gstin?.trim().toUpperCase().slice(0, 20) || null,
        input.description?.trim().slice(0, 1000) || null,
        ((open - tax) / 100).toFixed(2),
        (tax / 100).toFixed(2),
        (open / 100).toFixed(2),
        line.txn_date,
        input.notes?.trim().slice(0, 1000) || null,
      ]
    )
    const expenseId = exp.rows[0].id
    const paymentId = await payBill(client, line, expenseId, open)
    const ok = await insertLink(client, {
      lineId,
      type: 'expense_payment',
      recordId: paymentId,
      amountPaise: open,
      recordAmountPaise: open,
      source: 'manual',
      confidence: 0,
      reason: 'new_expense',
      by: adminId,
    })
    if (!ok) throw new Error('bank line changed while creating the expense')
    await client.query(`UPDATE bank_transactions SET suggestion = NULL, reviewed_by = $2, reviewed_at = NOW() WHERE id = $1`, [lineId, adminId])
    await client.query(REFRESH_SQL, [[lineId]])
    return { ok: true as const, expenseId, expenseNumber }
  })
}

/** Accepts the stored suggestion as it is. */
export async function acceptSuggestion(lineId: string, adminId: string | null) {
  const row = await queryOne<{ suggestion: BankSuggestion | null }>(`SELECT suggestion FROM bank_transactions WHERE id = $1`, [lineId])
  if (!row) return { ok: false as const, error: 'not_found' as const }
  if (!row.suggestion?.records?.length) return { ok: false as const, error: 'record_not_found' as const }
  return linkRecords(lineId, row.suggestion.records.map(r => ({ type: r.type, id: r.id })), adminId)
}

export async function lineExists(id: string): Promise<boolean> {
  return !!(await query(`SELECT 1 FROM bank_transactions WHERE id = $1`, [id])).rowCount
}
