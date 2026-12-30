import 'server-only'
import type { PoolClient } from 'pg'
import { queryMany, queryOne, withTransaction } from '@/lib/shared/db'
import { recordHref, type BankCandidate, type BankSuggestion, type ScoredCandidate, type SuggestionRecord } from './types'
import { addDays, amountQuery, daysBetween, int } from './normalize'
import { idHit, prepareLine, rankScored, scoreCandidate, type MatchLine, type PreparedLine } from './score'
import { findGroup } from './groups'
import { autoCategory } from './categorize'
import { loadCandidates, searchCandidates } from './sources'

// Matches open bank lines to finance records. Only a single sure candidate is linked automatically;
// likely ones are stored on the line as a one-click suggestion. Re-running never links twice: the
// (line, record) pair is unique and every insert re-checks what is left on both sides.

export interface LineRow {
  id: string
  txn_date: string
  value_date: string | null
  description: string
  reference: string | null
  debit_paise: string | number
  credit_paise: string | number
  channel: string
  utr: string | null
  counterparty: string | null
  counterparty_vpa: string | null
  counterparty_kind: string
  counterparty_brand: string | null
  matched_paise: string | number
  match_status: string
  category: string | null
}

export const LINE_COLS = `id, txn_date::text AS txn_date, value_date::text AS value_date, description, reference, debit_paise, credit_paise,
  channel, utr, counterparty, counterparty_vpa, counterparty_kind, counterparty_brand, matched_paise, match_status, category`

export const toMatchLine = (r: LineRow): MatchLine => ({
  txnDate: r.txn_date,
  valueDate: r.value_date,
  description: r.description,
  reference: r.reference,
  debitPaise: int(r.debit_paise),
  creditPaise: int(r.credit_paise),
  channel: r.channel,
  utr: r.utr,
  counterparty: r.counterparty,
  counterpartyVpa: r.counterparty_vpa,
  counterpartyKind: r.counterparty_kind,
  counterpartyBrand: r.counterparty_brand,
  matchedPaise: int(r.matched_paise),
})

export const toSuggestionRecord = (c: BankCandidate): SuggestionRecord => ({
  type: c.type,
  id: c.id,
  amountPaise: c.amountPaise,
  remainingPaise: c.remainingPaise,
  label: c.label,
  party: c.party,
  date: c.date,
  href: recordHref(c.type, c.id, c),
})

const suggestionOf = (s: ScoredCandidate): BankSuggestion => ({ tier: s.tier, confidence: s.confidence, reasons: s.reasons, records: [toSuggestionRecord(s.candidate)] })

/** Candidates by direction and open amount, plus those carrying an id that can appear in a narration. */
class CandidateIndex {
  private byAmount = new Map<string, BankCandidate[]>()
  private withIds: BankCandidate[] = []

  constructor(readonly all: BankCandidate[]) {
    for (const c of all) {
      const key = `${c.direction}:${c.remainingPaise}`
      this.byAmount.set(key, [...(this.byAmount.get(key) ?? []), c])
      if (c.utr || c.refs.length) this.withIds.push(c)
    }
  }

  forLine(l: PreparedLine): BankCandidate[] {
    const out = new Set(this.byAmount.get(`${l.direction}:${l.open}`) ?? [])
    for (const c of this.withIds) if (c.direction === l.direction && idHit(l, c)) out.add(c)
    return [...out]
  }
}

function evaluate(l: PreparedLine, idx: CandidateIndex) {
  const ranked = rankScored(
    idx.forLine(l).flatMap(c => scoreCandidate(l, c) ?? []),
    l
  )
  const sure = ranked.filter(s => s.tier === 'sure')
  const auto = sure.length === 1 && l.matchedPaise === 0 ? sure[0] : null
  let suggestion: BankSuggestion | null = null
  if (!auto) {
    const top = ranked.find(s => s.tier !== 'possible')
    if (top) suggestion = suggestionOf(top)
    else {
      const g = findGroup(l, idx.all)
      if (g) suggestion = { tier: 'likely', confidence: g.confidence, reasons: g.reasons, records: g.records.map(toSuggestionRecord) }
    }
  }
  return { ranked, auto, suggestion }
}

/** Status and matched amount follow the links: categorised and fully linked lines are matched. */
export const REFRESH_SQL = `
  UPDATE bank_transactions t
     SET matched_paise = CASE WHEN t.category IS NOT NULL THEN t.debit_paise + t.credit_paise ELSE x.s END,
         match_status = CASE
           WHEN t.match_status = 'ignored' THEN 'ignored'
           WHEN t.category IS NOT NULL OR x.s >= t.debit_paise + t.credit_paise THEN 'matched'
           WHEN x.s > 0 THEN 'partial'
           WHEN t.suggestion IS NOT NULL THEN 'suggested'
           ELSE 'unmatched' END,
         updated_at = NOW()
    FROM (SELECT b.id, COALESCE(SUM(m.amount_paise), 0)::bigint AS s
            FROM bank_transactions b LEFT JOIN bank_matches m ON m.bank_transaction_id = b.id
           WHERE b.id = ANY($1::uuid[]) GROUP BY b.id) x
   WHERE t.id = x.id`

/** Links one record to one line if both still have that much open; false when it would over-link or already exists. */
export async function insertLink(
  client: PoolClient,
  link: { lineId: string; type: string; recordId: string; amountPaise: number; recordAmountPaise: number; source: 'auto' | 'manual'; confidence: number; reason: string | null; note?: string | null; by?: string | null }
): Promise<boolean> {
  const r = await client.query(
    `INSERT INTO bank_matches (bank_transaction_id, record_type, record_id, amount_paise, source, confidence, reason, note, matched_by)
     SELECT $1::uuid, $2::varchar, $3::text, $4::bigint, $5::varchar, $6::smallint, $7::varchar, $8::text, $9::uuid
      WHERE (SELECT COALESCE(SUM(amount_paise), 0) FROM bank_matches WHERE record_type = $2::varchar AND record_id = $3::text) + $4::bigint <= $10::bigint
        AND (SELECT COALESCE(SUM(amount_paise), 0) FROM bank_matches WHERE bank_transaction_id = $1::uuid) + $4::bigint
            <= (SELECT debit_paise + credit_paise FROM bank_transactions WHERE id = $1::uuid AND category IS NULL)
     ON CONFLICT (bank_transaction_id, record_type, record_id) DO NOTHING
     RETURNING id`,
    [link.lineId, link.type, link.recordId, link.amountPaise, link.source, link.confidence, link.reason, link.note ?? null, link.by ?? null, link.recordAmountPaise]
  )
  return (r.rowCount ?? 0) > 0
}

export interface ReconcileResult {
  scanned: number
  autoMatched: number
  suggested: number
  categorized: number
}

/** Matches the open lines of an import, an account, a few lines or everything (newest 3000 open lines). */
export async function reconcile(scope: { accountId?: string; importId?: string; lineIds?: string[] } = {}): Promise<ReconcileResult> {
  const params: unknown[] = []
  const conds = [`match_status IN ('unmatched','suggested')`, 'category IS NULL']
  if (scope.accountId) conds.push(`account_id = $${params.push(scope.accountId)}`)
  if (scope.importId) conds.push(`import_id = $${params.push(scope.importId)}`)
  if (scope.lineIds?.length) conds.push(`id = ANY($${params.push(scope.lineIds)}::uuid[])`)
  const rows = (
    await queryMany<LineRow>(`SELECT ${LINE_COLS} FROM bank_transactions WHERE ${conds.join(' AND ')} ORDER BY txn_date DESC, line_index DESC LIMIT 3000`, params)
  ).reverse()
  const result: ReconcileResult = { scanned: rows.length, autoMatched: 0, suggested: 0, categorized: 0 }
  if (!rows.length) return result

  const dates = rows.map(r => r.txn_date).sort()
  const idx = new CandidateIndex(await loadCandidates({ from: addDays(dates[0], -60), to: addDays(dates[dates.length - 1], 30), limit: 5000 }))

  const auto: Array<{ lineId: string; s: ScoredCandidate; amount: number }> = []
  const categories: Array<[string, string]> = []
  const suggestions: Array<[string, string | null]> = []
  for (const row of rows) {
    const line = prepareLine(toMatchLine(row))
    const cat = row.match_status === 'unmatched' ? autoCategory(line) : null
    if (cat) {
      categories.push([row.id, cat])
      continue
    }
    const { auto: sure, suggestion } = evaluate(line, idx)
    if (sure) {
      auto.push({ lineId: row.id, s: sure, amount: line.open })
      sure.candidate.remainingPaise = 0
      continue
    }
    suggestions.push([row.id, suggestion ? JSON.stringify(suggestion) : null])
    if (suggestion) result.suggested++
  }

  await withTransaction(async client => {
    for (const a of auto) {
      const c = a.s.candidate
      const ok = await insertLink(client, {
        lineId: a.lineId,
        type: c.type,
        recordId: c.id,
        amountPaise: a.amount,
        recordAmountPaise: c.amountPaise,
        source: 'auto',
        confidence: a.s.confidence,
        reason: a.s.reasons[0] ?? null,
      })
      if (ok) result.autoMatched++
    }
    if (categories.length) {
      await client.query(
        `UPDATE bank_transactions t SET category = x.c, category_auto = true, suggestion = NULL, updated_at = NOW()
           FROM unnest($1::uuid[], $2::text[]) AS x(id, c) WHERE t.id = x.id AND t.category IS NULL`,
        [categories.map(c => c[0]), categories.map(c => c[1])]
      )
      result.categorized = categories.length
    }
    if (suggestions.length) {
      await client.query(
        `UPDATE bank_transactions t SET suggestion = x.s::jsonb, updated_at = NOW()
           FROM unnest($1::uuid[], $2::text[]) AS x(id, s) WHERE t.id = x.id AND t.match_status IN ('unmatched','suggested')`,
        [suggestions.map(s => s[0]), suggestions.map(s => s[1])]
      )
    }
    if (auto.length) await client.query(`UPDATE bank_transactions SET suggestion = NULL WHERE id = ANY($1::uuid[])`, [auto.map(a => a.lineId)])
    await client.query(REFRESH_SQL, [rows.map(r => r.id)])
  })
  return result
}

async function loadLine(id: string): Promise<PreparedLine | null> {
  const row = await queryOne<LineRow>(`SELECT ${LINE_COLS} FROM bank_transactions WHERE id = $1`, [id])
  return row ? prepareLine(toMatchLine(row)) : null
}

/** What the drawer offers for one line: sure, likely and possible records, and a group if one adds up. */
export async function lineSuggestions(id: string): Promise<BankSuggestion[] | null> {
  const line = await loadLine(id)
  if (!line) return null
  if (line.open <= 0) return []
  const cands = await loadCandidates({ from: addDays(line.txnDate, -60), to: addDays(line.txnDate, 30) }, { direction: line.direction })
  const { ranked } = evaluate(line, new CandidateIndex(cands))
  const out = ranked.slice(0, 8).map(suggestionOf)
  const g = findGroup(line, cands)
  if (g) out.push({ tier: 'likely', confidence: g.confidence, reasons: g.reasons, records: g.records.map(toSuggestionRecord) })
  const rank = { sure: 3, likely: 2, possible: 1 } as const
  return out.sort((a, b) => rank[b.tier] - rank[a.tier] || b.confidence - a.confidence)
}

/** Records to link by hand: by text (order number, supplier, UTR…) or amount; exact open amount first. */
export async function searchForLine(id: string, q: string): Promise<SuggestionRecord[] | null> {
  const line = await loadLine(id)
  if (!line) return null
  const text = q.trim().slice(0, 80)
  if (text.length < 2) return []
  const found = await searchCandidates(text, amountQuery(text), line.direction)
  return found
    .sort(
      (a, b) =>
        Number(b.remainingPaise === line.open) - Number(a.remainingPaise === line.open) ||
        Math.abs(daysBetween(a.date, line.txnDate)) - Math.abs(daysBetween(b.date, line.txnDate))
    )
    .slice(0, 20)
    .map(toSuggestionRecord)
}
