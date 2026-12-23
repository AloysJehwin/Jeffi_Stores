import { BANKS, bankByCode, type BankPreset, type FormatSig } from './banks'
import { normLabel } from './cells'
import type { StatementFileKind } from './types'

// Which bank a statement is from: the user's pick, else the IFSC, the SWIFT code, the name printed on the page,
// and last the header row when only one bank uses it.

export interface Detection {
  bank: BankPreset | null
  format: string | null // `${signature}-${fileKind}` when a header signature matched
  candidates: string[]
  warnings: string[]
}

export interface DetectInput {
  hint?: string
  ifsc: string | null
  bic: string | null
  text: string
  labels: string[]
  fileKind: StatementFileKind
}

const IFSC_IN_TEXT = /\b([A-Z]{4})0[A-Z0-9]{6}\b/g

export const bankOfIfsc = (ifsc: string | null | undefined) =>
  ifsc ? BANKS.find(b => b.ifsc.includes(ifsc.slice(0, 4).toUpperCase())) : undefined

const bankOfBic = (bic: string | null | undefined) => {
  const p = (bic ?? '').slice(0, 4).toUpperCase()
  return p ? BANKS.find(b => b.bic.includes(p)) ?? BANKS.find(b => b.ifsc.includes(p)) : undefined
}

// The bank named most often (then first) in the text around the table.
function bankOfName(text: string): BankPreset | undefined {
  let best: { bank: BankPreset; count: number; first: number } | undefined
  for (const bank of BANKS) {
    const re = new RegExp(bank.names.source, 'gi')
    let count = 0, first = Infinity
    for (const m of text.matchAll(re)) { count++; first = Math.min(first, m.index ?? 0) }
    if (count && (!best || count > best.count || (count === best.count && first < best.first))) best = { bank, count, first }
  }
  return best?.bank
}

// Every bank layout the header carries, longest first: a longer signature is the more specific layout.
function signatures(labels: string[]): { bank: BankPreset; sig: FormatSig }[] {
  const have = new Set(labels.map(normLabel).filter(Boolean))
  const hits = BANKS.flatMap(bank => bank.formats.filter(f => f.labels.every(l => have.has(l))).map(sig => ({ bank, sig })))
  return hits.sort((a, b) => b.sig.labels.length - a.sig.labels.length)
}

export function detectBank(o: DetectInput): Detection {
  const warnings: string[] = []
  const ifscInText = [...o.text.toUpperCase().matchAll(IFSC_IN_TEXT)].map(m => bankOfIfsc(m[0])).find(Boolean)
  const byIfsc = bankOfIfsc(o.ifsc) ?? ifscInText
  const byBic = bankOfBic(o.bic)
  const byName = bankOfName(o.text)
  const sigs = signatures(o.labels)
  const most = sigs[0]?.sig.labels.length ?? 0
  const sigBanks = [...new Set(sigs.filter(s => s.sig.labels.length === most).map(s => s.bank))]
  const bySig = sigBanks.length === 1 ? sigBanks[0] : undefined
  const detected = byIfsc ?? byBic ?? byName ?? bySig ?? null
  const hinted = o.hint && o.hint !== 'generic' ? bankByCode(o.hint) : undefined
  const bank = hinted ?? detected
  if (hinted && detected && hinted !== detected) {
    warnings.push(`The file looks like a ${detected.name} statement; it was read as ${hinted.name}, as chosen`)
  }
  const sig = bank ? sigs.find(s => s.bank === bank)?.sig : undefined
  const candidates = [...new Set([byIfsc, byBic, byName, ...sigBanks].filter((b): b is BankPreset => !!b).map(b => b.code))]
  return { bank, format: sig ? `${sig.id}-${o.fileKind}` : null, candidates, warnings }
}
