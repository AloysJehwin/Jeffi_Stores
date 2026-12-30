import { MAX_ROWS, StatementError, keep } from './cells'
import { maskAccount } from './values'

// What the MT940, CAMT.053 and OFX readers hand to the assembler: entries already signed, account facts read.

export interface DraftLine {
  txnDate: string
  valueDate: string | null
  description: string
  compact?: string // narration pieces joined without spaces, for references split over wrapped lines
  reference: string | null
  debitPaise: number
  creditPaise: number
  unsigned: boolean // the amount had no Dr/Cr mark; settled from the balance
  balancePaise: number | null
  raw: Record<string, string>
  counterparty?: string | null // named by the file itself (CAMT related party)
}

export interface DraftStatement {
  format: string
  lines: DraftLine[]
  accountNumberMasked: string | null
  accountDigits: string | null
  ifsc: string | null
  bic: string | null
  accountHolder: string | null
  currency: string | null
  periodFrom: string | null
  periodTo: string | null
  openingPaise: number | null
  closingPaise: number | null
  text: string // bank names and codes printed in the file, for detection
  warnings: string[]
}

export function emptyDraft(format: string): DraftStatement {
  return {
    format, lines: [], accountNumberMasked: null, accountDigits: null, ifsc: null, bic: null, accountHolder: null,
    currency: null, periodFrom: null, periodTo: null, openingPaise: null, closingPaise: null, text: '', warnings: [],
  }
}

const IFSC = /\b([A-Z]{4}0[A-Z0-9]{6})\b/

// An account id as a file gives it ("HDFC0000123/50100012345678", an IBAN, a bare number).
export function setAccount(d: DraftStatement, id: string | null | undefined) {
  if (!id || d.accountNumberMasked) return
  const s = String(id).toUpperCase().trim()
  const ifsc = IFSC.exec(s)
  if (ifsc && !d.ifsc) d.ifsc = ifsc[1]
  const tail = s.split(/[\/\s]+/).filter(Boolean).pop() ?? ''
  const digits = tail.replace(/^[A-Z]{2}\d{2}[A-Z0-9]*?(?=\d{6,}$)/, '').replace(/[^0-9Xx*]/g, '')
  const masked = maskAccount(digits)
  if (masked) { d.accountNumberMasked = masked; d.accountDigits = digits }
}

// Running balances from the opening one, for formats that print only the two ends.
export function runBalances(d: DraftStatement) {
  if (d.openingPaise == null) return
  let bal = d.openingPaise
  for (const l of d.lines) { bal += l.creditPaise - l.debitPaise; l.balancePaise = bal }
  if (d.closingPaise != null && Math.abs(bal - d.closingPaise) > 1) {
    d.warnings.push('The entries do not add up from the opening balance to the closing balance')
  }
}

export function capLines(d: DraftStatement) {
  if (d.lines.length > MAX_ROWS) throw new StatementError('unreadable', 'The file has too many entries')
}

// "1234,56" (SWIFT) or "1234.56" (XML, OFX) to paise; null when it is not a plain decimal.
// Some OFX converters group thousands ("1,500.00", "1,50,000.00") or write a decimal comma.
export function decimalPaise(s: string | null | undefined, comma = false): number | null {
  let t = (s ?? '').trim()
  if (comma) t = t.replace(',', '.')
  else if (/^[+-]?\d{1,3}(?:,\d{2,3})*,\d{3}(?:\.\d*)?$/.test(t)) t = t.replace(/,/g, '')
  else if (/^-?\d+,\d{1,2}$/.test(t)) t = t.replace(',', '.')
  const m = /^([+-])?(\d{1,15})(?:\.(\d*))?$/.exec(t)
  if (!m) return null
  const frac = (m[3] ?? '').padEnd(3, '0')
  const p = Number(m[2]) * 100 + Number(frac.slice(0, 2)) + (Number(frac[2]) >= 5 ? 1 : 0)
  return m[1] === '-' ? -p : p
}

export const text = (v: unknown, max = 600): string => keep(v, max)
