import { createHash } from 'node:crypto'
import type { BankStatementLine } from '@/lib/finance/bank-statements/types'
import { compact, normUtr } from './normalize'

type FpLine = Pick<BankStatementLine, 'txnDate' | 'debitPaise' | 'creditPaise' | 'utr' | 'description'>

/** What makes two statement lines the same movement: day, side, amount, then the UTR, else the narration's start. */
export function lineKey(l: FpLine): string {
  const credit = l.creditPaise > 0
  const amount = credit ? l.creditPaise : l.debitPaise
  const utr = normUtr(l.utr, 8)
  const id = utr ? `U:${utr}` : `N:${compact(l.description).slice(0, 32)}`
  return `${l.txnDate}|${credit ? 'C' : 'D'}|${amount}|${id}`
}

/**
 * One fingerprint per line, in order. Identical lines in one file get #1, #2…, so all of them are kept,
 * while the same lines in an overlapping statement collide with them. The balance is left out: not every
 * export of the same account prints it.
 */
export function fingerprintLines(lines: FpLine[]): string[] {
  const seen = new Map<string, number>()
  return lines.map(l => {
    const key = lineKey(l)
    const n = (seen.get(key) ?? 0) + 1
    seen.set(key, n)
    return createHash('sha256').update(`${key}#${n}`).digest('hex')
  })
}

export const sha256Hex = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')
