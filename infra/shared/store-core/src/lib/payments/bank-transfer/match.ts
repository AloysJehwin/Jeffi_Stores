/** What a transfer receipt says (as OCR read it) compared with what the customer typed and what the store expects. */

import { DEFAULT_CURRENCY, currencySymbol } from '@jeffi/i18n'

export type CheckResult = 'match' | 'mismatch' | 'not_found'

export interface OcrFields {
  utr: string | null
  amount: number | null
  /** YYYY-MM-DD */
  date: string | null
  account: string | null
}

export interface ProofChecks {
  utr: CheckResult
  /** The receipt's amount against the order total. */
  amount: CheckResult
  date: CheckResult
  /** The receipt's beneficiary account against the store's. */
  payee: CheckResult
  /** The amount the customer typed against the order total. */
  typedAmount: CheckResult
}

export interface Expected {
  utr: string
  /** YYYY-MM-DD */
  paidOn: string
  typedAmount: number
  orderTotal: number
  accountNumber: string | null
  /** The order's currency: abroad a receipt prints its own sign and may use a decimal comma. */
  currency?: string
}

export const sameAmount = (a: number, b: number) => Math.abs(a - b) < 0.005

export const cleanUtr = (v: string) => v.replace(/\s+/g, '').toUpperCase()

function findUtr(text: string, typed: string): { value: string | null; check: CheckResult } {
  const upper = text.toUpperCase()
  // A manual-method reference may carry dashes; nothing typed is nothing to compare.
  const want = typed.replace(/[^A-Z0-9]/g, '')
  if (!want) return { value: null, check: 'not_found' }
  if (upper.replace(/[^A-Z0-9]/g, '').includes(want)) return { value: typed, check: 'match' }
  const labelled = /(?:UTR|RRN|REFERENCE|REF\.?|TRANSACTION\s*ID|TXN\.?\s*ID|TXN)\s*(?:NO\.?|NUMBER|ID|#)?\s*[:\-.]?\s*([A-Z0-9]{8,35})/g
  for (const m of upper.matchAll(labelled)) {
    if ((m[1].match(/\d/g)?.length ?? 0) >= 6) return { value: m[1], check: 'mismatch' }
  }
  return { value: null, check: 'not_found' }
}

const toAmount = (v: string) => Number(v.replace(/,/g, ''))

// Abroad a receipt prints the store's sign or code before or after the figure, and may group with dots, spaces or
// apostrophes and use a decimal comma ("1.234,56 €", "EUR 1,234.56", "1 234,56").
const NUMBER = String.raw`[0-9]{1,3}(?:[.,\s'\u00a0\u202f][0-9]{3})+(?:[.,][0-9]{1,2})?|[0-9]+(?:[.,][0-9]{1,2})?`
const LABELS = 'AMOUNT|TOTAL|BETRAG|MONTANT|IMPORTE|IMPORTO|BEDRAG'
const escapeRe = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A figure in either number style: the last separator is the decimal one when one or two digits follow it. */
export function toLocalAmount(raw: string): number {
  const s = raw.replace(/[\s'\u00a0\u202f]/g, '')
  const sep = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','))
  return sep >= 0 && s.length - sep - 1 <= 2 ? Number(`${s.slice(0, sep).replace(/[.,]/g, '')}.${s.slice(sep + 1)}`) : Number(s.replace(/[.,]/g, ''))
}

function amountsAbroad(text: string, currency: string): { marked: number[]; all: number[] } {
  const signs = [...new Set([currency, currencySymbol(currency)])].map(escapeRe).join('|')
  const read = (re: RegExp) => [...text.matchAll(re)].map(m => toLocalAmount(m[1]))
  const before = read(new RegExp(`(?:${signs}|\\b(?:${LABELS})\\b\\s*[:\\-]?)\\s*(${NUMBER})`, 'gi'))
  const after = read(new RegExp(`(?<![0-9.,])(${NUMBER})\\s*(?:${signs})`, 'gi'))
  return { marked: [...before, ...after], all: read(new RegExp(`(?<![0-9.,])(${NUMBER})(?![0-9])`, 'g')) }
}

function findAmount(text: string, total: number, currency?: string): { value: number | null; check: CheckResult } {
  const marked = [...text.matchAll(/(?:₹|\bRS\.?|\bINR|\bAMOUNT(?:\s+PAID)?\s*[:\-]?)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi)].map(m => toAmount(m[1]))
  const decimals = [...text.matchAll(/(?<![0-9.,])([0-9][0-9,]*\.[0-9]{2})(?![0-9.])/g)].map(m => toAmount(m[1]))
  // OCR often reads ₹ as a digit-less symbol or drops it: any figure equal to the total counts.
  const plain = [...text.matchAll(/(?<![0-9A-Z.\-/])([0-9]{1,3}(?:,[0-9]{2,3})+|[0-9]{1,9})(?![0-9A-Z\-/])/gi)].map(m => toAmount(m[1]))
  const abroad = currency && currency !== DEFAULT_CURRENCY ? amountsAbroad(text, currency) : { marked: [], all: [] }
  if ([...marked, ...decimals, ...plain, ...abroad.all].some(n => sameAmount(n, total))) return { value: total, check: 'match' }
  const other = abroad.marked.find(n => n > 0) ?? marked.find(n => n > 0) ?? decimals.find(n => n > 0)
  return other === undefined ? { value: null, check: 'not_found' } : { value: other, check: 'mismatch' }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

function iso(y: number, m: number, d: number): string | null {
  const year = y < 100 ? 2000 + y : y
  if (year < 2000 || year > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null
  return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** Dates as Indian receipts print them: day first for numbers, or with the month named. */
export function datesIn(text: string): string[] {
  const out: (string | null)[] = []
  for (const m of text.matchAll(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g)) out.push(iso(+m[1], +m[2], +m[3]))
  for (const m of text.matchAll(/(?<![\d-])(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?![\d-])/g)) out.push(iso(+m[3], +m[2], +m[1]))
  const month = (v: string) => MONTHS.indexOf(v.slice(0, 3).toLowerCase()) + 1
  for (const m of text.matchAll(/(?<!\d)(\d{1,2})(?:st|nd|rd|th)?[\s\-/]*([A-Za-z]{3,9})[\s\-/,']*(\d{4}|\d{2})(?!\d)/g)) out.push(iso(+m[3], month(m[2]), +m[1]))
  for (const m of text.matchAll(/\b([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?!\d)/g)) out.push(iso(+m[3], month(m[1]), +m[2]))
  return out.filter((d): d is string => !!d)
}

function findDate(text: string, paidOn: string): { value: string | null; check: CheckResult } {
  const dates = datesIn(text)
  if (dates.includes(paidOn)) return { value: paidOn, check: 'match' }
  return dates.length ? { value: dates[0], check: 'mismatch' } : { value: null, check: 'not_found' }
}

function findAccount(text: string, account: string | null): { value: string | null; check: CheckResult } {
  const want = (account ?? '').replace(/\s+/g, '').toUpperCase()
  if (!want) return { value: null, check: 'not_found' }
  if (text.toUpperCase().replace(/[\s-]/g, '').includes(want)) return { value: want, check: 'match' }
  // A handle (PayPal email, $cashtag) has no number to find masked on a receipt.
  if (want.replace(/\D/g, '').length < 6) return { value: null, check: 'not_found' }
  // Receipts mask the number (XXXX1234, **1234, "ending 1234") and often show the sender's account too.
  const seen = [
    ...[...text.matchAll(/(?:[Xx*•]{2,}[\s-]*|\bending(?:\s+(?:with|in))?\s+)(\d{3,6})(?!\d)/gi)].map(m => ({ shown: m[0].trim(), tail: m[1] })),
    ...[...text.matchAll(/(?:\bA\/?C\b|\bACCOUNT\b|\bBENEFICIARY\b)[^0-9\n]{0,30}?(\d{6,18})(?!\d)/gi)].map(m => ({ shown: m[1], tail: m[1] })),
  ]
  const hit = seen.find(s => want.endsWith(s.tail))
  if (hit) return { value: hit.shown, check: 'match' }
  return seen.length ? { value: seen[0].shown, check: 'mismatch' } : { value: null, check: 'not_found' }
}

/** The typed-amount check needs no receipt, so it is there even when OCR fails. */
export function typedChecks(e: Pick<Expected, 'typedAmount' | 'orderTotal'>): ProofChecks {
  return {
    utr: 'not_found',
    amount: 'not_found',
    date: 'not_found',
    payee: 'not_found',
    typedAmount: sameAmount(e.typedAmount, e.orderTotal) ? 'match' : 'mismatch',
  }
}

export function compareReceipt(text: string, e: Expected): { fields: OcrFields; checks: ProofChecks } {
  const utr = findUtr(text, cleanUtr(e.utr))
  const amount = findAmount(text, e.orderTotal, e.currency)
  const date = findDate(text, e.paidOn)
  const account = findAccount(text, e.accountNumber)
  return {
    fields: { utr: utr.value, amount: amount.value, date: date.value, account: account.value },
    checks: { ...typedChecks(e), utr: utr.check, amount: amount.check, date: date.check, payee: account.check },
  }
}
