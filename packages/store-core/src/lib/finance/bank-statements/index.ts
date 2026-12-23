import 'server-only'
import type { ParseInput, ParseResult, SupportedBank } from './types'

export type {
  BankLineChannel, BankStatementLine, CounterpartyKind, ParseError, ParseInput, ParseResult, ParsedStatement,
  StatementFileKind, SupportedBank,
} from './types'

// Stub until the parsers land: reconciliation codes against these two signatures.
export async function parseBankStatement(_input: ParseInput): Promise<ParseResult> {
  return { ok: false, error: 'unsupported_format', detail: 'parsers not installed yet' }
}

export function listSupportedBanks(): SupportedBank[] {
  return []
}
