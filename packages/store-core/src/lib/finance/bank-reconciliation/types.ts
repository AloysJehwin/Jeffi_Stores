// Finance → Bank: shapes shared by the engine, the API and the admin tab. Client-safe (no DB).
import type { BankLineChannel, CounterpartyKind, StatementFileKind } from '@/lib/finance/bank-statements/types'

export const RECORD_TYPES = [
  'razorpay_settlement',
  'route_payout',
  'marketplace_settlement',
  'amazon_settlement',
  'order',
  'bank_transfer_proof',
  'upi_payment',
  'cash_sale',
  'expense_payment',
  'refund',
  'wallet_topup',
  'platform_charge',
] as const
export type BankRecordType = (typeof RECORD_TYPES)[number]

/** What a line can be linked to: a stored record, or an open bill ('expense'), paid by the link. */
export type BankLinkTarget = BankRecordType | 'expense'
export const LINK_TARGETS: readonly BankLinkTarget[] = [...RECORD_TYPES, 'expense']

export const MATCH_STATUSES = ['unmatched', 'suggested', 'partial', 'matched', 'ignored'] as const
export type BankMatchStatus = (typeof MATCH_STATUSES)[number]

export const BANK_CATEGORIES = ['bank_charges', 'interest', 'gst', 'tds', 'tax', 'own_transfer', 'cash', 'loan', 'owner', 'salary', 'rent', 'utilities', 'other'] as const
export type BankCategory = (typeof BANK_CATEGORIES)[number]

export const BANK_CHANNELS: readonly BankLineChannel[] = ['upi', 'neft', 'rtgs', 'imps', 'nach', 'cheque', 'cash', 'card', 'atm', 'charges', 'interest', 'tax', 'transfer', 'other']

export type MatchTier = 'sure' | 'likely' | 'possible'
export type Direction = 'credit' | 'debit'

/** Why a candidate scored: each code has a label under financial.bank.reasons. */
export type MatchReason = 'utr' | 'reference' | 'amount' | 'same_day' | 'near_date' | 'name' | 'brand' | 'vpa' | 'method' | 'group' | 'partial_amount'

/** A finance record a bank line could settle, with what is still unlinked. */
export interface BankCandidate {
  type: BankLinkTarget
  id: string
  direction: Direction
  amountPaise: number
  remainingPaise: number
  /** YYYY-MM-DD the money should reach the bank. */
  date: string
  /** Days the bank line may come before / after `date`. */
  windowBefore: number
  windowAfter: number
  utr: string | null
  /** Other ids the narration may carry (settlement id, order number). */
  refs: string[]
  party: string | null
  vpa: string | null
  /** razorpay, amazon, delhivery…: matched against the narration and the parser's brand. */
  brand: string | null
  method: string | null
  /** Records that may settle together in one line (COD remitted the same day, cash sales). */
  group: string | null
  label: string
  orderId: string | null
  expenseId: string | null
}

export interface ScoredCandidate {
  candidate: BankCandidate
  tier: MatchTier
  confidence: number
  reasons: MatchReason[]
}

export interface SuggestionRecord {
  type: BankLinkTarget
  id: string
  amountPaise: number
  remainingPaise: number
  label: string
  party: string | null
  date: string
  href: string | null
}

export interface BankSuggestion {
  tier: MatchTier
  confidence: number
  reasons: MatchReason[]
  records: SuggestionRecord[]
}

export interface BankAccountRow {
  id: string
  bankCode: string
  bankName: string
  last4: string | null
  ifsc: string | null
  nickname: string | null
  holder: string | null
  currency: string
  openingBalancePaise: number
  openingBalanceDate: string | null
  archived: boolean
  imports: number
  lines: number
  open: number
  lastStatementDate: string | null
  balancePaise: number | null
  balanceDate: string | null
}

export interface BankImportRow {
  id: string
  accountId: string
  accountLabel: string
  fileName: string
  fileKind: StatementFileKind | null
  format: string | null
  bankCode: string | null
  periodFrom: string | null
  periodTo: string | null
  openingBalancePaise: number | null
  closingBalancePaise: number | null
  lineCount: number
  importedCount: number
  duplicateCount: number
  autoMatchedCount: number
  creditPaise: number
  debitPaise: number
  warnings: string[]
  status: 'imported' | 'undone'
  importedAt: string
  undoneAt: string | null
  keptCount: number
}

export interface BankLinkRow {
  id: string
  type: BankLinkTarget
  recordId: string
  amountPaise: number
  source: 'auto' | 'manual'
  confidence: number
  reason: string | null
  note: string | null
  label: string
  party: string | null
  href: string | null
  matchedAt: string
  matchedBy: string | null
}

export interface BankTxnRow {
  id: string
  accountId: string
  accountLabel: string
  importId: string | null
  txnDate: string
  valueDate: string | null
  description: string
  reference: string | null
  debitPaise: number
  creditPaise: number
  balancePaise: number | null
  channel: BankLineChannel
  utr: string | null
  counterparty: string | null
  counterpartyVpa: string | null
  counterpartyKind: CounterpartyKind
  counterpartyBrand: string | null
  status: BankMatchStatus
  matchedPaise: number
  category: BankCategory | null
  categoryAuto: boolean
  suggestion: BankSuggestion | null
  note: string | null
  /** First linked record, for the list's link column. */
  firstLink: { type: BankLinkTarget; label: string; href: string | null; more: number } | null
}

export interface BankTxnDetail extends BankTxnRow {
  links: BankLinkRow[]
  reviewedAt: string | null
  importFile: string | null
}

export interface BankMonthRow {
  month: string
  creditPaise: number
  debitPaise: number
  matchedInPaise: number
  matchedOutPaise: number
  unmatchedInPaise: number
  unmatchedOutPaise: number
  openingPaise: number | null
  closingPaise: number | null
}

export interface BankSummary {
  matchedPct: number
  lines: number
  reconciledLines: number
  unmatchedIn: { paise: number; count: number }
  unmatchedOut: { paise: number; count: number }
  suggested: number
  lastStatementDate: string | null
  balancePaise: number | null
  months: BankMonthRow[]
}

/** Where a linked record opens in the admin. Ids come from our own tables. */
export function recordHref(type: BankLinkTarget, id: string, ctx: { orderId?: string | null; expenseId?: string | null } = {}): string | null {
  switch (type) {
    case 'order':
      return `/admin/orders/${id}/view`
    case 'bank_transfer_proof':
    case 'upi_payment':
    case 'refund':
      return ctx.orderId ? `/admin/orders/${ctx.orderId}/view` : null
    case 'cash_sale':
      return `/admin/cash-sale/${id}`
    case 'expense':
      return `/admin/financial/payables/${id}/view`
    case 'expense_payment':
      return ctx.expenseId ? `/admin/financial/payables/${ctx.expenseId}/view` : null
    case 'razorpay_settlement':
    case 'route_payout':
      return '/admin/financial?tab=razorpay'
    case 'marketplace_settlement':
    case 'amazon_settlement':
      return '/admin/financial?tab=marketplaces'
    case 'wallet_topup':
      return '/admin/wallet'
    default:
      return null
  }
}

export const lineAmount = (l: { debitPaise: number; creditPaise: number }) => (l.creditPaise > 0 ? l.creditPaise : l.debitPaise)
export const lineDirection = (l: { creditPaise: number }): Direction => (l.creditPaise > 0 ? 'credit' : 'debit')
