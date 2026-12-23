import 'server-only'
import { listBanks } from './banks'
import { StatementError } from './cells'
import { parse } from './parse'
import type { ParseInput, ParseResult, SupportedBank } from './types'

export type {
  BankLineChannel, BankStatementLine, CounterpartyKind, ParseError, ParseInput, ParseResult, ParsedStatement,
  StatementFileKind, SupportedBank,
} from './types'

// Bank statement files (CSV, XLS/XLSX, PDF, TXT, MT940, CAMT.053, OFX) to statement lines for reconciliation.
// Errors come back as values; nothing here logs the file, its cells or the password.
export async function parseBankStatement(input: ParseInput): Promise<ParseResult> {
  try {
    return { ok: true, statement: await parse(input) }
  } catch (e) {
    if (e instanceof StatementError) {
      return {
        ok: false, error: e.code,
        ...(e.detail ? { detail: e.detail } : {}),
        ...(e.candidates?.length ? { candidates: e.candidates } : {}),
      }
    }
    // A library's own message may quote the file; only a fixed text goes back.
    return { ok: false, error: 'unreadable', detail: 'The file could not be read' }
  }
}

export function listSupportedBanks(): SupportedBank[] {
  return listBanks()
}
