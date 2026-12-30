import 'server-only'
import type { PoolClient } from 'pg'
import { query, queryMany, queryOne, withTransaction } from '@/lib/shared/db'
import { parseBankStatement } from '@/lib/finance/bank-statements'
import type { BankStatementLine, ParsedStatement, ParseError, StatementFileKind } from '@/lib/finance/bank-statements/types'
import { BANK_CHANNELS, type BankImportRow } from './types'
import { int, isIsoDate } from './normalize'
import { fingerprintLines, sha256Hex } from './fingerprint'
import { ACCOUNT_LABEL_SQL, findAccountFor, normalizeAccountInput, type AccountError, type AccountInput } from './accounts'
import { reconcile, type ReconcileResult } from './engine'

// Statement upload: parse in memory, preview, then import. The file itself is never stored; only
// its sha256 (to spot the same file again) and the parsed lines. A PDF password goes to the parser only.

export const MAX_STATEMENT_BYTES = 10 * 1024 * 1024
const EXTENSIONS = ['csv', 'tsv', 'txt', 'xls', 'xlsx', 'pdf', 'xml', 'sta', 'mt940', '940', 'ofx', 'qfx']
const KINDS: StatementFileKind[] = ['csv', 'xls', 'xlsx', 'pdf', 'txt', 'mt940', 'camt053', 'ofx']
const COUNTERPARTY_KINDS = ['payment_gateway', 'courier_cod', 'marketplace', 'tax_authority', 'bank', 'person_or_business', 'unknown']

export interface StatementUpload {
  fileName: string
  bytes: Uint8Array
  password?: string | null
  bankHint?: string | null
}

export type UploadError = ParseError | AccountError | 'too_large' | 'empty' | 'bad_type' | 'already_imported' | 'account_not_found'
export type UploadFailure = { ok: false; error: UploadError; detail?: string; candidates?: string[] }

const startsWith = (b: Uint8Array, sig: number[]) => sig.every((v, i) => b[i] === v)

/** Size, extension and the first bytes must agree before the parser sees the file. */
export function checkStatementFile(fileName: string, bytes: Uint8Array): UploadError | null {
  if (!bytes.length) return 'empty'
  if (bytes.length > MAX_STATEMENT_BYTES) return 'too_large'
  const ext = fileName.toLowerCase().split('.').pop() ?? ''
  if (!EXTENSIONS.includes(ext)) return 'bad_type'
  if (ext === 'pdf') return startsWith(bytes, [0x25, 0x50, 0x44, 0x46]) ? null : 'bad_type'
  if (ext === 'xlsx') return startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) ? null : 'bad_type'
  // Banks' ".xls" is often HTML or tab-separated text, so text passes too.
  if (ext === 'xls' && startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) return null
  return bytes.subarray(0, 4096).includes(0) ? 'bad_type' : null
}

interface Prepared {
  statement: ParsedStatement
  lines: BankStatementLine[]
  fingerprints: string[]
  skipped: number
  sha256: string
  last4: string | null
}

const validLine = (l: BankStatementLine) =>
  isIsoDate(l.txnDate) &&
  Number.isSafeInteger(l.debitPaise) &&
  Number.isSafeInteger(l.creditPaise) &&
  l.debitPaise >= 0 &&
  l.creditPaise >= 0 &&
  (l.debitPaise > 0) !== (l.creditPaise > 0)

async function prepare(input: StatementUpload): Promise<Prepared | UploadFailure> {
  const bad = checkStatementFile(input.fileName, input.bytes)
  if (bad) return { ok: false, error: bad }
  let parsed: Awaited<ReturnType<typeof parseBankStatement>>
  try {
    parsed = await parseBankStatement({
      fileName: input.fileName,
      bytes: input.bytes,
      ...(input.password ? { password: input.password } : {}),
      ...(input.bankHint ? { bankHint: input.bankHint } : {}),
    })
  } catch (err) {
    console.error('[bank] statement parser failed:', err instanceof Error ? err.message : err)
    return { ok: false, error: 'unreadable' }
  }
  if (!parsed.ok) return { ok: false, error: parsed.error, detail: parsed.detail, candidates: parsed.candidates }
  const lines = parsed.statement.lines.filter(validLine)
  if (!lines.length) return { ok: false, error: 'no_transactions' }
  const digits = (parsed.statement.accountNumberMasked ?? '').replace(/\D/g, '')
  return {
    statement: parsed.statement,
    lines,
    fingerprints: fingerprintLines(lines),
    skipped: parsed.statement.lines.length - lines.length,
    sha256: sha256Hex(input.bytes),
    last4: digits ? digits.slice(-4) : null,
  }
}

const sum = (lines: BankStatementLine[], k: 'creditPaise' | 'debitPaise') => lines.reduce((s, l) => s + l[k], 0)

export interface StatementPreview {
  ok: true
  sha256: string
  fileName: string
  bank: { code: string; name: string }
  format: string
  fileKind: StatementFileKind
  accountMasked: string | null
  last4: string | null
  ifsc: string | null
  holder: string | null
  currency: string
  periodFrom: string | null
  periodTo: string | null
  openingBalancePaise: number | null
  closingBalancePaise: number | null
  lines: number
  credits: number
  debits: number
  creditPaise: number
  debitPaise: number
  duplicates: number
  skipped: number
  warnings: string[]
  account: { id: string; label: string } | null
  alreadyImported: { importId: string; importedAt: string } | null
  sample: Array<Pick<BankStatementLine, 'txnDate' | 'description' | 'debitPaise' | 'creditPaise' | 'balancePaise' | 'channel'>>
}

async function existingFingerprints(accountId: string, fps: string[]): Promise<Set<string>> {
  const rows = await queryMany<{ fingerprint: string }>(`SELECT fingerprint FROM bank_transactions WHERE account_id = $1 AND fingerprint = ANY($2::text[])`, [accountId, fps])
  return new Set(rows.map(r => r.fingerprint))
}

async function priorImport(accountId: string, sha: string) {
  return queryOne<{ id: string; imported_at: string }>(
    `SELECT id, imported_at FROM bank_statement_imports WHERE account_id = $1 AND file_sha256 = $2 AND status = 'imported' LIMIT 1`,
    [accountId, sha]
  )
}

async function targetAccount(p: Prepared, accountId?: string | null): Promise<{ id: string; label: string } | null | UploadFailure> {
  if (accountId) {
    const row = await queryOne<{ id: string; label: string }>(`SELECT a.id, ${ACCOUNT_LABEL_SQL('a')} AS label FROM bank_accounts a WHERE a.id = $1`, [accountId])
    return row ?? { ok: false, error: 'account_not_found' }
  }
  return findAccountFor(p.statement.bankCode, p.last4)
}

/** Parses and summarises a statement without saving anything. */
export async function previewStatement(input: StatementUpload & { accountId?: string | null }): Promise<StatementPreview | UploadFailure> {
  const p = await prepare(input)
  if ('ok' in p) return p
  const account = await targetAccount(p, input.accountId)
  if (account && 'ok' in account) return account
  const dup = account ? await existingFingerprints(account.id, p.fingerprints) : new Set<string>()
  const prior = account ? await priorImport(account.id, p.sha256) : null
  const st = p.statement
  return {
    ok: true,
    sha256: p.sha256,
    fileName: input.fileName,
    bank: { code: st.bankCode, name: st.bankName },
    format: st.format,
    fileKind: st.fileKind,
    accountMasked: st.accountNumberMasked,
    last4: p.last4,
    ifsc: st.ifsc,
    holder: st.accountHolder,
    currency: st.currency,
    periodFrom: st.periodFrom,
    periodTo: st.periodTo,
    openingBalancePaise: st.openingBalancePaise,
    closingBalancePaise: st.closingBalancePaise,
    lines: p.lines.length,
    credits: p.lines.filter(l => l.creditPaise > 0).length,
    debits: p.lines.filter(l => l.debitPaise > 0).length,
    creditPaise: sum(p.lines, 'creditPaise'),
    debitPaise: sum(p.lines, 'debitPaise'),
    duplicates: p.fingerprints.filter(f => dup.has(f)).length,
    skipped: p.skipped,
    warnings: st.warnings.slice(0, 20),
    account,
    alreadyImported: prior ? { importId: prior.id, importedAt: prior.imported_at } : null,
    sample: p.lines.slice(0, 6).map(l => ({ txnDate: l.txnDate, description: l.description, debitPaise: l.debitPaise, creditPaise: l.creditPaise, balancePaise: l.balancePaise, channel: l.channel })),
  }
}

const clip = (v: string | null | undefined, n: number) => (v ? v.slice(0, n) : null)
const COLS = 17

async function insertLines(client: PoolClient, accountId: string, importId: string, p: Prepared): Promise<number> {
  let inserted = 0
  for (let start = 0; start < p.lines.length; start += 500) {
    const chunk = p.lines.slice(start, start + 500)
    const params: unknown[] = []
    const values = chunk.map((l, i) => {
      const fp = p.fingerprints[start + i]
      params.push(
        accountId,
        importId,
        Number.isSafeInteger(l.index) ? l.index : start + i,
        l.txnDate,
        isIsoDate(l.valueDate) ? l.valueDate : null,
        clip(l.description?.trim() || l.reference || '-', 1000),
        clip(l.reference, 200),
        l.debitPaise,
        l.creditPaise,
        Number.isSafeInteger(l.balancePaise) ? l.balancePaise : null,
        BANK_CHANNELS.includes(l.channel) ? l.channel : 'other',
        clip(l.utr, 64),
        clip(l.counterparty, 200),
        clip(l.counterpartyVpa, 120),
        COUNTERPARTY_KINDS.includes(l.counterpartyKind) ? l.counterpartyKind : 'unknown',
        clip(l.counterpartyBrand, 60),
        fp
      )
      const b = i * COLS
      return `(${Array.from({ length: COLS }, (_, k) => `$${b + k + 1}`).join(',')})`
    })
    const r = await client.query(
      `INSERT INTO bank_transactions (account_id, import_id, line_index, txn_date, value_date, description, reference, debit_paise, credit_paise,
                                      balance_paise, channel, utr, counterparty, counterparty_vpa, counterparty_kind, counterparty_brand, fingerprint)
       VALUES ${values.join(',')}
       ON CONFLICT (account_id, fingerprint) DO NOTHING`,
      params
    )
    inserted += r.rowCount ?? 0
  }
  return inserted
}

export interface ImportResult {
  ok: true
  importId: string
  accountId: string
  imported: number
  duplicates: number
  skipped: number
  reconcile: ReconcileResult
}

/** Saves the statement's new lines (overlaps are skipped by fingerprint), then matches them. */
export async function importStatement(
  input: StatementUpload & { accountId?: string | null; newAccount?: Partial<AccountInput> | null },
  adminId: string | null
): Promise<ImportResult | UploadFailure> {
  const p = await prepare(input)
  if ('ok' in p) return p
  const st = p.statement
  const found = await targetAccount(p, input.accountId)
  if (found && 'ok' in found) return found
  let newAccount: AccountInput | null = null
  if (!found) {
    const ifsc = st.ifsc && /^[A-Z]{4}0[A-Z0-9]{6}$/.test(st.ifsc.toUpperCase()) ? st.ifsc.toUpperCase() : null
    const n = normalizeAccountInput({
      bankCode: st.bankCode,
      bankName: st.bankName,
      last4: p.last4,
      ifsc,
      holder: st.accountHolder,
      currency: st.currency,
      openingBalancePaise: Number.isSafeInteger(st.openingBalancePaise) ? st.openingBalancePaise : 0,
      openingBalanceDate: isIsoDate(st.periodFrom) ? st.periodFrom : null,
      ...(input.newAccount ?? {}),
    })
    if (!n.ok) return { ok: false, error: n.error }
    newAccount = n.value
  }
  if (found && (await priorImport(found.id, p.sha256))) return { ok: false, error: 'already_imported' }

  let saved: { importId: string; accountId: string; imported: number }
  try {
    saved = await withTransaction(async client => {
      let accountId = found?.id ?? null
      if (!accountId && newAccount) {
        const a = newAccount
        const r = await client.query<{ id: string }>(
          `INSERT INTO bank_accounts (bank_code, bank_name, account_last4, ifsc, nickname, account_holder, currency, opening_balance_paise, opening_balance_date, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
          [a.bankCode, a.bankName, a.last4 ?? null, a.ifsc ?? null, a.nickname ?? null, a.holder ?? null, a.currency ?? 'INR', a.openingBalancePaise ?? 0, a.openingBalanceDate ?? null, adminId]
        )
        accountId = r.rows[0].id
      }
      const imp = await client.query<{ id: string }>(
        `INSERT INTO bank_statement_imports (account_id, file_name, file_sha256, file_kind, format, bank_code, period_from, period_to,
                                             opening_balance_paise, closing_balance_paise, line_count, credit_paise, debit_paise, warnings, imported_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
        [
          accountId,
          input.fileName.slice(0, 255),
          p.sha256,
          KINDS.includes(st.fileKind) ? st.fileKind : 'txt',
          (st.format || st.bankCode).slice(0, 120),
          st.bankCode.slice(0, 32),
          isIsoDate(st.periodFrom) ? st.periodFrom : null,
          isIsoDate(st.periodTo) ? st.periodTo : null,
          Number.isSafeInteger(st.openingBalancePaise) ? st.openingBalancePaise : null,
          Number.isSafeInteger(st.closingBalancePaise) ? st.closingBalancePaise : null,
          st.lines.length,
          sum(p.lines, 'creditPaise'),
          sum(p.lines, 'debitPaise'),
          JSON.stringify(st.warnings.slice(0, 50)),
          adminId,
        ]
      )
      const importId = imp.rows[0].id
      const imported = await insertLines(client, accountId!, importId, p)
      await client.query(`UPDATE bank_statement_imports SET imported_count = $2, duplicate_count = $3 WHERE id = $1`, [importId, imported, p.lines.length - imported])
      return { importId, accountId: accountId!, imported }
    })
  } catch (err) {
    // Two uploads of the same file racing: the partial unique index on (account, sha256) stops the second.
    if ((err as { code?: string })?.code === '23505') return { ok: false, error: 'already_imported' }
    throw err
  }
  const rec = await reconcile({ importId: saved.importId })
  if (rec.autoMatched) await query(`UPDATE bank_statement_imports SET auto_matched_count = $2 WHERE id = $1`, [saved.importId, rec.autoMatched])
  return { ok: true, ...saved, duplicates: p.lines.length - saved.imported, skipped: p.skipped, reconcile: rec }
}

interface ImportDbRow {
  id: string
  account_id: string
  account_label: string
  file_name: string
  file_kind: StatementFileKind | null
  format: string | null
  bank_code: string | null
  period_from: string | null
  period_to: string | null
  opening_balance_paise: string | null
  closing_balance_paise: string | null
  line_count: number
  imported_count: number
  duplicate_count: number
  auto_matched_count: number
  credit_paise: string
  debit_paise: string
  warnings: unknown
  status: 'imported' | 'undone'
  imported_at: string
  undone_at: string | null
  kept_count: number
}

export async function listImports(accountId?: string | null): Promise<BankImportRow[]> {
  const rows = await queryMany<ImportDbRow>(
    `SELECT i.id, i.account_id, ${ACCOUNT_LABEL_SQL('a')} AS account_label, i.file_name, i.file_kind, i.format, i.bank_code,
            i.period_from::text AS period_from, i.period_to::text AS period_to, i.opening_balance_paise, i.closing_balance_paise,
            i.line_count, i.imported_count, i.duplicate_count, i.auto_matched_count, i.credit_paise, i.debit_paise, i.warnings,
            i.status, i.imported_at, i.undone_at, i.kept_count
       FROM bank_statement_imports i JOIN bank_accounts a ON a.id = i.account_id
      WHERE ($1::uuid IS NULL OR i.account_id = $1)
      ORDER BY i.imported_at DESC LIMIT 200`,
    [accountId ?? null]
  )
  return rows.map(r => ({
    id: r.id,
    accountId: r.account_id,
    accountLabel: r.account_label,
    fileName: r.file_name,
    fileKind: r.file_kind,
    format: r.format,
    bankCode: r.bank_code,
    periodFrom: r.period_from,
    periodTo: r.period_to,
    openingBalancePaise: r.opening_balance_paise == null ? null : int(r.opening_balance_paise),
    closingBalancePaise: r.closing_balance_paise == null ? null : int(r.closing_balance_paise),
    lineCount: int(r.line_count),
    importedCount: int(r.imported_count),
    duplicateCount: int(r.duplicate_count),
    autoMatchedCount: int(r.auto_matched_count),
    creditPaise: int(r.credit_paise),
    debitPaise: int(r.debit_paise),
    warnings: Array.isArray(r.warnings) ? r.warnings.map(String) : [],
    status: r.status,
    importedAt: r.imported_at,
    undoneAt: r.undone_at,
    keptCount: int(r.kept_count),
  }))
}

/** Deletes an import's lines that nobody linked, categorised or ignored by hand; keeps the rest. */
export async function undoImport(id: string, adminId: string | null): Promise<{ removed: number; kept: number } | 'not_found' | 'already_undone'> {
  return withTransaction(async client => {
    const imp = await client.query<{ status: string }>(`SELECT status FROM bank_statement_imports WHERE id = $1 FOR UPDATE`, [id])
    if (!imp.rows.length) return 'not_found' as const
    if (imp.rows[0].status === 'undone') return 'already_undone' as const
    const del = await client.query(
      `DELETE FROM bank_transactions t
        WHERE t.import_id = $1
          AND NOT EXISTS (SELECT 1 FROM bank_matches m WHERE m.bank_transaction_id = t.id)
          AND NOT (t.category IS NOT NULL AND NOT t.category_auto)
          AND t.match_status <> 'ignored'`,
      [id]
    )
    const kept = await client.query<{ n: string }>(`SELECT COUNT(*) AS n FROM bank_transactions WHERE import_id = $1`, [id])
    const keptCount = int(kept.rows[0]?.n)
    await client.query(`UPDATE bank_statement_imports SET status = 'undone', undone_by = $2, undone_at = NOW(), kept_count = $3 WHERE id = $1`, [id, adminId, keptCount])
    return { removed: del.rowCount ?? 0, kept: keptCount }
  })
}

