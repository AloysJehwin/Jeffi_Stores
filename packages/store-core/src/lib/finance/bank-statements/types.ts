// Contract between the bank statement parsers and bank reconciliation. Amounts are integer paise;
// dates are ISO yyyy-mm-dd. Change only with both sides agreed.

export type StatementFileKind = 'csv' | 'xls' | 'xlsx' | 'pdf' | 'txt' | 'mt940' | 'camt053' | 'ofx'

export type BankLineChannel =
  | 'upi' | 'neft' | 'rtgs' | 'imps' | 'nach' | 'cheque' | 'cash' | 'card' | 'atm'
  | 'charges' | 'interest' | 'tax' | 'transfer' | 'other'

// What the narration says the money was, when it can tell.
export type CounterpartyKind =
  | 'payment_gateway' | 'courier_cod' | 'marketplace' | 'tax_authority' | 'bank' | 'person_or_business' | 'unknown'

export interface BankStatementLine {
  index: number // 1-based order in the file, stable for the same file
  txnDate: string
  valueDate: string | null
  description: string // narration as printed, whitespace collapsed
  reference: string | null // cheque / ref column as printed
  debitPaise: number // >= 0; exactly one of debit and credit is > 0
  creditPaise: number
  balancePaise: number | null // balance after this line; negative when overdrawn
  channel: BankLineChannel
  utr: string | null // UTR, RRN or UPI reference
  counterparty: string | null
  counterpartyVpa: string | null
  counterpartyKind: CounterpartyKind
  counterpartyBrand: string | null // e.g. 'razorpay', 'delhivery', 'amazon', 'gst'
  raw: Record<string, string> // original cells keyed by header
}

export interface ParsedStatement {
  bankCode: string // 'sbi', 'hdfc', 'tmb'… or 'generic'
  bankName: string
  format: string // preset that matched, e.g. 'hdfc-netbanking-xls'
  fileKind: StatementFileKind
  accountNumberMasked: string | null // last 4 digits visible
  ifsc: string | null
  accountHolder: string | null
  currency: string
  periodFrom: string | null
  periodTo: string | null
  openingBalancePaise: number | null
  closingBalancePaise: number | null
  lines: BankStatementLine[]
  warnings: string[]
}

export interface ParseInput {
  fileName: string
  bytes: Uint8Array
  password?: string
  bankHint?: string // bankCode picked by the user
}

export type ParseError = 'unsupported_format' | 'password_required' | 'wrong_password' | 'no_transactions' | 'unreadable'

export type ParseResult =
  | { ok: true; statement: ParsedStatement }
  | { ok: false; error: ParseError; detail?: string; candidates?: string[] }

export interface SupportedBank {
  code: string
  name: string
  fileKinds: StatementFileKind[]
  confidence: 'verified' | 'inferred' // verified = built from a real published layout
}
