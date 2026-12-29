import { normLabel } from './cells'
import { parseAmount, parseDate } from './values'

// Column roles found from header labels. Bank presets only add labels; the matching is the same for all.
export type Role =
  | 'date' | 'valueDate' | 'description' | 'reference' | 'debit' | 'credit' | 'amount'
  | 'drcr' | 'balance' | 'balanceDrcr' | 'currency'

export type ColumnMap = Partial<Record<Role, number>>

const EXACT: Record<string, Role | 'marker'> = {
  'date': 'date', 'txn date': 'date', 'tran date': 'date', 'trans date': 'date', 'transaction date': 'date', 'txn dt': 'date',
  'tran dt': 'date', 'post date': 'date', 'posting date': 'date', 'posted date': 'date', 'book date': 'date', 'booking date': 'date',
  'entry date': 'date', 'date of transaction': 'date', 'transaction posted date': 'date',
  'value date': 'valueDate', 'value dt': 'valueDate', 'value dat': 'valueDate', 'val date': 'valueDate', 'valuedate': 'valueDate',
  'val dt': 'valueDate', 'date (value date)': 'date',
  'narration': 'description', 'description': 'description', 'particulars': 'description', 'remarks': 'description',
  'transaction remarks': 'description', 'transaction details': 'description', 'details': 'description', 'narrative': 'description',
  'transaction description': 'description', 'transaction particulars': 'description', 'description/narration': 'description',
  'account description': 'description', 'tran particulars': 'description', 'transaction narration': 'description',
  'naration': 'description', 'transaction reference': 'description',
  'chq/ref no': 'reference', 'chq no': 'reference', 'chqno': 'reference', 'cheque no': 'reference', 'cheque number': 'reference',
  'ref no': 'reference', 'reference no': 'reference', 'reference': 'reference', 'ref no/cheque no': 'reference',
  'cheque/reference no': 'reference', 'chq/ref number': 'reference', 'utr': 'reference', 'utr no': 'reference',
  'instrument no': 'reference', 'cheque id': 'reference', 'cheque details': 'reference', 'chq': 'reference',
  'instrument id': 'reference', 'instr id': 'reference', 'utr number': 'reference',
  'debit': 'debit', 'debits': 'debit', 'dr': 'debit', 'withdrawal': 'debit', 'withdrawals': 'debit', 'withdrawal amt': 'debit',
  'withdrawal amount': 'debit', 'debit amount': 'debit', 'debit amt': 'debit', 'dr amount': 'debit', 'paid out': 'debit',
  'credit': 'credit', 'credits': 'credit', 'cr': 'credit', 'deposit': 'credit', 'deposits': 'credit', 'deposit amt': 'credit',
  'deposit amount': 'credit', 'credit amount': 'credit', 'credit amt': 'credit', 'cr amount': 'credit', 'paid in': 'credit',
  'amount': 'amount', 'amt': 'amount', 'transaction amount': 'amount', 'txn amount': 'amount', 'tran amount': 'amount',
  'balance': 'balance', 'closing balance': 'balance', 'running balance': 'balance', 'available balance': 'balance', 'bal': 'balance',
  'dr/cr': 'drcr', 'cr/dr': 'drcr', 'debit/credit': 'drcr', 'credit/debit': 'drcr', 'd/c': 'drcr', 'c/d': 'drcr',
  'type': 'marker', 'txn type': 'marker', 'tran type': 'marker', 'transaction type': 'marker', 'cr/dr indicator': 'marker',
  'currency': 'currency', 'ccy': 'currency',
}

const DEBIT_WORD = /withdraw|\bdebit|\bdr\b|paid out|money out/
const CREDIT_WORD = /deposit|\bcredit|\bcr\b|paid in|money in|lodgement/

export function roleOf(label: string): Role | 'marker' | null {
  if (!label || label.length > 60) return null
  const exact = EXACT[label]
  if (exact) return exact
  if (/\bbalance\b|\bbal\b/.test(label)) return 'balance'
  if (/\b(?:amount|amt)\b/.test(label) && /dr\/cr|cr\/dr|debit\/credit|credit\/debit/.test(label)) return 'amount'
  // One column for both sides: "Withdrawal (Dr)/ Deposit (Cr)" (Kotak).
  if (DEBIT_WORD.test(label) && CREDIT_WORD.test(label) && !/^(?:dr\/cr|cr\/dr|debit\/credit|credit\/debit|d\/c|c\/d)$/.test(label)) return 'amount'
  if (/\bval(?:ue)?\s*(?:date|dt|dat)\b/.test(label)) return 'valueDate'
  if (/dr\/cr|cr\/dr|debit\/credit|credit\/debit|\bd\/c\b/.test(label)) return 'drcr'
  if (DEBIT_WORD.test(label)) return 'debit'
  if (CREDIT_WORD.test(label)) return 'credit'
  if (/\bchq\b|cheque|\bcheck no\b|\bref\b|reference|\butr\b|instrument|\binstr\b/.test(label)) return 'reference'
  if (/narr?ation|particular|description|remark|detail|narrative/.test(label)) return 'description'
  if (/\bdate\b|\bdt\b/.test(label)) return 'date'
  if (/\b(?:amount|amt)\b/.test(label)) return 'amount'
  return null
}

export interface HeaderMatch {
  map: ColumnMap
  score: number
  markers: number[] // Dr/Cr-like columns, settled against the data (validateMarkers)
}

// A header row: a date, an amount and enough other known labels, and no cell that reads as data.
export function mapHeader(cells: string[]): HeaderMatch | null {
  const map: ColumnMap = {}
  const dates: number[] = []
  const markers: number[] = []
  let known = 0, dataLike = 0, weakRef: number | null = null, sideColumn: number | null = null
  cells.forEach((cell, i) => {
    if (!cell) return
    if (parseDate(cell) || (parseAmount(cell) && /\d/.test(cell))) { dataLike++; return }
    const label = normLabel(cell)
    // A bank's own transaction id is a reference only when no cheque/ref/UTR column exists.
    if (/^(?:tran|txn|transaction) id$/.test(label)) { weakRef ??= i; known++; return }
    const role = roleOf(label)
    if (!role) return
    known++
    if (role === 'date') dates.push(i)
    else if (role === 'drcr' || role === 'marker') {
      markers.push(i)
      if (role === 'drcr' && /^(?:debit\/credit|credit\/debit)$/.test(label)) sideColumn ??= i
    } else if (map[role] == null) map[role] = i
  })
  if (dataLike > 1) return null
  if (dates.length) map.date = dates[0]
  if (map.reference == null && weakRef != null) map.reference = weakRef
  // "DEBIT/CREDIT(₹)" with no other amount column holds the amount itself (Kotak current account).
  if (map.amount == null && (map.debit == null || map.credit == null) && sideColumn != null) {
    map.amount = sideColumn
    markers.splice(markers.indexOf(sideColumn), 1)
  }
  const hasDate = map.date != null || map.valueDate != null
  const hasAmount = (map.debit != null && map.credit != null) || map.amount != null
  if (!hasDate || !hasAmount || known < 3) return null
  const score = known + (map.description != null ? 1 : 0) + (map.balance != null ? 1 : 0)
  return { map, score, markers }
}

const MARK_VALUE = /^(?:dr|cr|d|c|db|debit|credit|dbit|crdt|w|wdl|dep)\.?$/i

export function markOf(cell: string | undefined): 'dr' | 'cr' | null {
  const s = (cell ?? '').trim().toLowerCase().replace(/\.$/, '')
  if (!s) return null
  if (['dr', 'd', 'db', 'debit', 'dbit', 'w', 'wdl'].includes(s)) return 'dr'
  if (['cr', 'c', 'credit', 'crdt', 'dep'].includes(s)) return 'cr'
  return null
}

// Marker columns hold Dr/Cr values; the one next to the balance is the balance's own.
export function settleMarkers(match: HeaderMatch, rows: string[][]): ColumnMap {
  const map = { ...match.map }
  const valid = match.markers.filter(i => {
    let seen = 0, ok = 0
    for (const r of rows) {
      const v = (r[i] ?? '').trim()
      if (!v) continue
      if (++seen > 500) break
      if (MARK_VALUE.test(v)) ok++
    }
    return seen > 0 && ok / seen >= 0.8
  })
  const twoColumns = map.debit != null && map.credit != null
  for (const i of valid) {
    // With two amount columns a marker can only be the balance's, and it sits beside it (Kotak, Federal).
    if (twoColumns) { if (map.balance != null && Math.abs(i - map.balance) === 1) map.balanceDrcr ??= i; continue }
    const nextToAmount = map.amount != null && i === map.amount + 1
    const nextToBalance = map.balance != null && i === map.balance + 1
    if (nextToAmount && map.drcr == null) map.drcr = i
    else if (nextToBalance && map.balanceDrcr == null) map.balanceDrcr = i
    else if (map.drcr == null) map.drcr = i
    else map.balanceDrcr ??= i
  }
  return map
}

export interface FoundHeader {
  index: number // first header row
  span: 1 | 2 // a header split over two rows ("Withdrawal" above "Amt.")
  labels: string[]
  match: HeaderMatch
}

const isValue = (c: string) => !!c && (!!parseDate(c) || (!!parseAmount(c) && /\d/.test(c)))

function stack(a: string[], b: string[]): string[] {
  const n = Math.max(a.length, b.length)
  return Array.from({ length: n }, (_, i) => [a[i], b[i]].filter(Boolean).join(' '))
}

export function findHeader(rows: string[][], limit = 400): FoundHeader | null {
  let best: FoundHeader | null = null
  const end = Math.min(rows.length, limit)
  for (let i = 0; i < end; i++) {
    const row = rows[i]
    if (!row || row.filter(Boolean).length < 3) continue
    const one = mapHeader(row)
    if (one && (!best || one.score > best.match.score)) best = { index: i, span: 1, labels: row, match: one }
    const next = rows[i + 1]
    // A second label row holds no dates or amounts. When it reads as a header alone ("Date | Amt | Amt | Balance"),
    // the row above must name columns too ("Txn | Withdrawal | Deposit"), or a preamble line would be glued on.
    if (next && next.some(Boolean) && !next.some(isValue)) {
      const alone = mapHeader(next)
      const named = row.filter(c => c && roleOf(normLabel(c))).length
      const labels = stack(row, next)
      const two = !alone || named >= 2 ? mapHeader(labels) : null
      if (two && two.score > Math.max(one?.score ?? 0, alone?.score ?? 0) && (!best || two.score > best.match.score)) {
        best = { index: i, span: 2, labels, match: two }
      }
    }
  }
  return best
}

// Same labels as the header: a header repeated on a later page.
export function isHeaderRepeat(row: string[], labels: string[]): boolean {
  const want = labels.map(normLabel).filter(Boolean)
  if (want.length < 3) return false
  const got = new Set(row.map(normLabel).filter(Boolean))
  const hits = want.filter(l => got.has(l)).length
  return hits >= Math.max(3, Math.ceil(want.length * 0.6))
}
