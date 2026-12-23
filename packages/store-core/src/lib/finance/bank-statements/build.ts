import { settle } from './balance'
import { GENERIC } from './banks'
import { brandOf } from './brands'
import { StatementError, keep } from './cells'
import { detectBank } from './detect'
import { parseNarration } from './narration'
import type { DraftStatement } from './structured'
import type { BankStatementLine, ParsedStatement, StatementFileKind } from './types'

// Draft lines become contract lines: narration read, the holder's own account number masked, sides and balances
// settled, the bank named.

const MAX_WARNINGS = 20

// The statement's own account number can sit in narrations ("TRF FROM 50100012345678"): only its last 4 stay.
function scrubber(digits: string | null): (s: string) => string {
  const d = (digits ?? '').replace(/\D/g, '')
  if (d.length < 6 || /[xX*]/.test(digits ?? '')) return s => s
  const forms = [...new Set([d, d.replace(/^0+/, '')])].filter(f => f.length >= 6).sort((a, b) => b.length - a.length)
  const re = new RegExp(forms.join('|'), 'g')
  const masked = 'XXXX' + d.slice(-4)
  return s => (s ? s.replace(re, masked) : s)
}

export interface AssembleOptions {
  fileKind: StatementFileKind
  hint?: string
  labels?: string[]
}

export function assemble(d: DraftStatement, o: AssembleOptions): ParsedStatement {
  const det = detectBank({ hint: o.hint, ifsc: d.ifsc, bic: d.bic, text: d.text, labels: o.labels ?? [], fileKind: o.fileKind })
  const scrub = scrubber(d.accountDigits)
  const lines: BankStatementLine[] = []
  const unsigned: boolean[] = []
  let dropped = 0
  for (const l of d.lines) {
    if (!l.txnDate || (l.debitPaise > 0) === (l.creditPaise > 0)) { dropped++; continue }
    const description = scrub(keep(l.description, 1000))
    const reference = scrub(keep(l.reference ?? '', 120)) || null
    const n = parseNarration(description, { reference, compact: l.compact ? scrub(l.compact) : undefined })
    const named = l.counterparty ? scrub(keep(l.counterparty, 80)) : null
    const namedBrand = named ? brandOf(named) : null
    const raw: Record<string, string> = {}
    for (const [k, v] of Object.entries(l.raw)) raw[k] = scrub(v)
    lines.push({
      index: lines.length + 1,
      txnDate: l.txnDate,
      valueDate: l.valueDate,
      description,
      reference,
      debitPaise: l.debitPaise,
      creditPaise: l.creditPaise,
      balancePaise: l.balancePaise,
      channel: n.channel,
      utr: n.utr,
      counterparty: named || n.counterparty,
      counterpartyVpa: n.counterpartyVpa,
      counterpartyKind: namedBrand?.kind ?? (n.counterpartyBrand ? n.counterpartyKind : named ? 'person_or_business' : n.counterpartyKind),
      counterpartyBrand: namedBrand?.code ?? n.counterpartyBrand,
      raw,
    })
    unsigned.push(l.unsigned)
  }
  if (!lines.length) {
    throw new StatementError('no_transactions', 'The statement has a transaction table but no transactions in it', det.candidates)
  }
  const s = settle(lines, unsigned, d.openingPaise, d.closingPaise)
  const dates = lines.map(l => l.txnDate).sort()
  const warnings = [...d.warnings, ...det.warnings, ...s.warnings]
  if (dropped) warnings.push(`${dropped} row${dropped > 1 ? 's' : ''} with no amount ${dropped > 1 ? 'were' : 'was'} left out`)
  return {
    bankCode: det.bank?.code ?? GENERIC.code,
    bankName: det.bank?.name ?? GENERIC.name,
    format: det.format ?? (d.format || `generic-${o.fileKind}`),
    fileKind: o.fileKind,
    accountNumberMasked: d.accountNumberMasked,
    ifsc: d.ifsc,
    accountHolder: d.accountHolder,
    currency: d.currency || 'INR',
    periodFrom: d.periodFrom ?? dates[0],
    periodTo: d.periodTo ?? dates[dates.length - 1],
    openingBalancePaise: s.openingPaise,
    closingBalancePaise: s.closingPaise,
    lines,
    warnings: warnings.slice(0, MAX_WARNINGS),
  }
}
