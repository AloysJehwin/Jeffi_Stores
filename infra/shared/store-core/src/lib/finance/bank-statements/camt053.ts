import { XMLParser } from 'fast-xml-parser'
import { StatementError, defuse } from './cells'
import { capLines, decimalPaise, emptyDraft, runBalances, setAccount, text, type DraftLine, type DraftStatement } from './structured'
import { parseDate } from './values'

// ISO 20022 camt.053 statements (camt.052 reports and camt.054 notifications read the same way). Booked entries only.

type Node = Record<string, unknown>

const arr = (v: unknown): Node[] => (v == null ? [] : (Array.isArray(v) ? v : [v]).filter(x => x != null) as Node[])
const obj = (v: unknown): Node => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Node) : {})
const at = (v: unknown, ...path: string[]): unknown => path.reduce<unknown>((o, k) => obj(o)[k], v)

function str(v: unknown): string {
  if (v == null) return ''
  if (typeof v === 'string' || typeof v === 'number') return String(v).trim()
  if (Array.isArray(v)) return v.map(str).filter(Boolean).join(' ')
  const t = obj(v)['#text']
  return t == null ? '' : String(t).trim()
}

const dateOf = (v: unknown) => parseDate((str(at(v, 'Dt')) || str(at(v, 'DtTm'))).slice(0, 10))
const code = (v: unknown) => (str(at(v, 'Cd')) || str(v)).toUpperCase()
const partyName = (p: unknown) => str(at(p, 'Nm')) || str(at(p, 'Pty', 'Nm'))
const useful = (s: string) => (s && !/^(?:NOTPROVIDED|NONREF|NONE|N\/A)$/i.test(s) ? s : '')

function amountOf(v: unknown): number | null {
  const p = decimalPaise(str(v))
  return p == null ? null : Math.abs(p)
}

function entryOf(n: Node): DraftLine | null {
  const status = code(n.Sts)
  if (status && status !== 'BOOK') return null
  const txnDate = dateOf(n.BookgDt) ?? dateOf(n.ValDt)
  const amount = amountOf(n.Amt)
  if (!txnDate || !amount) return null
  const debit = str(n.CdtDbtInd).toUpperCase() === 'DBIT'
  const tx = obj(arr(at(n, 'NtryDtls')).flatMap(d => arr(d.TxDtls))[0])
  const refs = obj(tx.Refs)
  const parties = obj(tx.RltdPties)
  const counterparty = debit ? partyName(parties.Cdtr) : partyName(parties.Dbtr)
  const notes = [str(n.AddtlNtryInf), str(at(tx, 'RmtInf', 'Ustrd')), str(tx.AddtlTxInf)].filter(Boolean)
  const description = text([...new Set(notes)].join(' ') || counterparty || str(at(n, 'BkTxCd', 'Prtry', 'Cd')), 1000)
  const reference = useful(str(refs.ClrSysRef)) || useful(str(refs.TxId)) || useful(str(refs.EndToEndId))
    || useful(str(n.AcctSvcrRef)) || useful(str(refs.AcctSvcrRef)) || useful(str(n.NtryRef))
  const valueDate = dateOf(n.ValDt)
  const raw: Record<string, string> = {}
  const put = (k: string, v: string) => { if (v) raw[k] = defuse(text(v, 300)) }
  put('Entry reference', str(n.NtryRef))
  put('Booking date', txnDate)
  put('Value date', valueDate ?? '')
  put('Amount', str(n.Amt))
  put('Credit/Debit', str(n.CdtDbtInd))
  put('Narrative', description)
  put('Counterparty', counterparty)
  put('Reference', reference)
  return {
    txnDate, valueDate, description, reference: text(reference, 60) || null,
    debitPaise: debit ? amount : 0, creditPaise: debit ? 0 : amount, unsigned: false, balancePaise: null, raw,
    counterparty: counterparty ? text(counterparty, 80) : null,
  }
}

export function parseCamt053(input: string): DraftStatement {
  // No DTD, no entities of the file's own: an upload never expands into something bigger than it is.
  if (/<!DOCTYPE|<!ENTITY/i.test(input)) throw new StatementError('unreadable', 'The XML file declares a DTD, which is not accepted')
  let doc: unknown
  try {
    doc = new XMLParser({
      ignoreAttributes: false, attributeNamePrefix: '@_', removeNSPrefix: true, parseTagValue: false,
      parseAttributeValue: false, trimValues: true, ignoreDeclaration: true,
    }).parse(input)
  } catch {
    throw new StatementError('unreadable', 'The XML file is not well formed')
  }
  const root = obj(at(doc, 'Document'))
  const statements = [
    ...arr(at(root, 'BkToCstmrStmt', 'Stmt')),
    ...arr(at(root, 'BkToCstmrAcctRpt', 'Rpt')),
    ...arr(at(root, 'BkToCstmrDbtCdtNtfctn', 'Ntfctn')),
  ]
  if (!statements.length) throw new StatementError('unsupported_format', 'Not a camt.053 bank statement')
  const d = emptyDraft('camt053')
  const first = statements[0], last = statements[statements.length - 1]
  const acct = obj(first.Acct)
  setAccount(d, str(at(acct, 'Id', 'IBAN')) || str(at(acct, 'Id', 'Othr', 'Id')))
  d.accountHolder = text(str(at(acct, 'Ownr', 'Nm')) || str(acct.Nm), 120) || null
  d.currency = str(acct.Ccy) || null
  const fin = obj(at(acct, 'Svcr', 'FinInstnId'))
  d.bic = str(fin.BICFI) || str(fin.BIC) || null
  const member = str(at(fin, 'ClrSysMmbId', 'MmbId'))
  if (/^[A-Z]{4}0[A-Z0-9]{6}$/.test(member)) d.ifsc = member
  d.text = [str(fin.Nm), d.bic ?? '', member].filter(Boolean).join('\n')
  d.periodFrom = parseDate(str(at(first, 'FrToDt', 'FrDtTm')).slice(0, 10))
  d.periodTo = parseDate(str(at(last, 'FrToDt', 'ToDtTm')).slice(0, 10))

  const balance = (s: Node, codes: string[]) => {
    const b = arr(s.Bal).find(x => codes.includes(code(at(x, 'Tp', 'CdOrPrtry'))))
    const p = b && amountOf(b.Amt)
    if (b && !d.currency) d.currency = str(obj(b.Amt)['@_Ccy']) || null
    return p == null || !b ? null : str(b.CdtDbtInd).toUpperCase() === 'DBIT' ? -p : p
  }
  d.openingPaise = balance(first, ['OPBD', 'PRCD'])
  d.closingPaise = balance(last, ['CLBD'])
  for (const s of statements) {
    for (const n of arr(s.Ntry)) {
      const line = entryOf(n)
      if (line) d.lines.push(line)
    }
  }
  capLines(d)
  runBalances(d)
  return d
}
