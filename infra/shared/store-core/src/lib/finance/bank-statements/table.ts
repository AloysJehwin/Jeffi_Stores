import { MAX_ROWS, StatementError, defuse, joinRow } from './cells'
import { findHeader, isHeaderRepeat, mapHeader, markOf, settleMarkers, type ColumnMap, type FoundHeader, type Role } from './columns'
import type { Grid } from './grid'
import { PAGE_SPAN } from './positioned'
import { parseAmount, parseDate, type Amount, type DateOrder } from './values'

// Rows under the header become transactions: wrapped narrations merged, footers, totals and repeated headers skipped.

export interface RawLine {
  txnDate: string
  valueDate: string | null
  parts: string[] // narration pieces as printed, one per wrapped line
  reference: string | null
  debitPaise: number
  creditPaise: number
  sideKnown: boolean // false: an unsigned amount whose side comes from the balance
  balancePaise: number | null
  raw: Record<string, string>
}

export interface Table {
  labels: string[]
  map: ColumnMap
  preamble: string[][]
  footer: string[][]
  lines: RawLine[]
  openingPaise: number | null
  closingPaise: number | null
  warnings: string[]
}

// Text after which the rest of the page is not the table: summaries, disclaimers, end markers.
const HARD_FOOTER = new RegExp([
  String.raw`statement summary|transaction overview|end of (?:the )?(?:statement|report)|computer[- ]generated|computer output`,
  String.raw`system[- ]generated|auto[- ]?generated|generated through|does not require (?:a |any )?signature|requires? no signature`,
  String.raw`authenticated statement|unless (?:the )?constituent|\bdr count\b|\bcr count\b|^\*{2,}\s*end|^legends?\b|statement legends`,
  String.raw`abbreviations (?:used|are)|mandatory disclaimer|^disclaimer\b|important (?:messages|information)|beware of phishing`,
  String.raw`^note\s*:|^\*\s*denotes|effective available balance|^available\s*balance\b|there is no financial transaction`,
].join('|'), 'i')
// Page furniture between rows: page numbers, continuation marks, repeated letterhead.
const SOFT_SKIP = new RegExp([
  String.raw`^page\s*(?:no)?\s*[.:\-]*\s*\d+(?:\s*(?:of|\/)\s*\d+)?$|^\d+\s*(?:of|\/)\s*\d+$|^\(?\s*cont(?:d|inued)\b|continuous statement`,
  String.raw`^null(?:\s+null)*$|generated on|printed on|downloaded by|customer care|toll[- ]free|regd\.? office|registered office`,
  String.raw`^cin\b|www\.|https?:\/\/|dicgc|each depositor|insured up to|discrepancy|please (?:contact|send|notify)|^records from \d`,
  String.raw`^\*?\s*all dates are`,
].join('|'), 'i')
const OPENING = /^(?:your\s+)?(?:opening\s*bal(?:ance)?|balance\s*b\/?f|b\/f\b|brought\s*forward|balance\s*brought\s*forward|balance\s*forward)/i
const CLOSING = /^(?:your\s+)?(?:closing\s*bal(?:ance)?|balance\s*c\/?f|c\/f\b|carried\s*forward|balance\s*carried\s*forward)/i
const TOTAL = /^(?:grand\s*)?totals?\b|^transaction\s*total|^sub\s*total|^page\s*total/i
// Canara closes each transaction with a "Chq: 0" line.
const CHQ_LINE = /^chq\s*(?:no)?\s*[:.]\s*(\d*)$/i

// txn: dated with money. stub: dated, no money yet (the amount sits on a lower line of the same cell).
// orphan: money without a date. cont: narration text only.
interface RowInfo {
  kind: 'txn' | 'stub' | 'orphan' | 'cont' | 'skip'
  cells: string[]
  y: number | null
  date: string | null
  vdate: string | null
  desc: string
  ref: string
  debit: number
  credit: number
  sideKnown: boolean
  balance: number | null
  netted: boolean
}

function signedBalance(b: Amount, colMark: 'dr' | 'cr' | null): number {
  const mark = colMark ?? b.mark
  if (mark === 'dr') return -Math.abs(b.paise)
  if (mark === 'cr') return Math.abs(b.paise)
  return b.paise
}

function rawKeys(labels: string[]): string[] {
  const seen = new Map<string, number>()
  return labels.map((l, i) => {
    const base = defuse(l) || `column ${i + 1}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return n > 1 ? `${base} (${n})` : base
  })
}

function headerAt(rows: string[][], index: number): FoundHeader | null {
  const labels = rows[index]
  const match = labels && mapHeader(labels)
  return match ? { index, span: 1, labels, match } : null
}

const SKIP = { kind: 'skip', date: null, vdate: null, desc: '', ref: '', debit: 0, credit: 0, sideKnown: true, balance: null, netted: false } as const

export function readTable(grid: Grid, order: DateOrder = 'dmy'): Table | null {
  const found = grid.headerIndex != null ? headerAt(grid.rows, grid.headerIndex) : findHeader(grid.rows)
  if (!found) return null
  const start = found.index + found.span
  const body = grid.rows.slice(start)
  if (body.length > MAX_ROWS + 2000) throw new StatementError('unreadable', 'The file has too many rows')
  const map = settleMarkers(found.match, body)
  const keys = rawKeys(found.labels)
  const serials = !!grid.workbook
  const dataCols = new Set((['debit', 'credit', 'amount', 'balance', 'drcr', 'balanceDrcr', 'date', 'valueDate'] as Role[])
    .map(r => map[r]).filter((i): i is number => i != null))
  const cell = (cells: string[], role: Role) => (map[role] != null ? cells[map[role]!] ?? '' : '')

  let opening: number | null = null, closing: number | null = null
  const footer: string[][] = []
  let footerPage: number | null = null
  const infos: RowInfo[] = []

  body.forEach((cells, idx) => {
    const y = grid.ys ? grid.ys[start + idx] : null
    const page = y != null ? Math.floor(y / PAGE_SPAN) : 0
    const text = joinRow(cells)
    const skip = (): void => { infos.push({ ...SKIP, cells, y }) }
    if (!text) return skip()
    if (isHeaderRepeat(cells, found.labels)) { footerPage = null; return skip() }
    if (/^[-=*_~.|\s]+$/.test(text)) return skip()
    if (footerPage != null && page !== footerPage) footerPage = null
    const desc = map.description != null ? cell(cells, 'description') : cells.filter((c, i) => c && !dataCols.has(i)).join(' ')
    const head = desc || text
    let date = parseDate(cell(cells, 'date'), order, serials)
    const vdate = parseDate(cell(cells, 'valueDate'), order, serials)
    if (!date && map.date == null) date = vdate
    if (!date && HARD_FOOTER.test(text)) { footerPage = page; footer.push(cells); return skip() }
    if (footerPage != null) { footer.push(cells); return skip() }
    const bal = parseAmount(cell(cells, 'balance'))
    const balance = bal ? signedBalance(bal, markOf(cell(cells, 'balanceDrcr'))) : null
    const lastAmount = () => {
      for (let i = cells.length - 1; i >= 0; i--) { const a = parseAmount(cells[i]); if (a && /\d/.test(cells[i])) return a.paise }
      return null
    }
    if (OPENING.test(head) || (!date && OPENING.test(text))) { opening ??= balance ?? lastAmount(); return skip() }
    if (CLOSING.test(head) || (!date && CLOSING.test(text))) { closing = balance ?? lastAmount(); return skip() }
    if (!date && (TOTAL.test(head) || TOTAL.test(text) || SOFT_SKIP.test(text))) return skip()

    let debit = 0, credit = 0, sideKnown = true, netted = false
    if (map.debit != null || map.credit != null) {
      debit = Math.abs(parseAmount(cell(cells, 'debit'))?.paise ?? 0)
      credit = Math.abs(parseAmount(cell(cells, 'credit'))?.paise ?? 0)
      if (debit && credit) { netted = true; const net = credit - debit; debit = net < 0 ? -net : 0; credit = net > 0 ? net : 0 }
    }
    if (!debit && !credit && map.amount != null) {
      const amt = parseAmount(cell(cells, 'amount'))
      if (amt && amt.paise) {
        const side = markOf(cell(cells, 'drcr')) ?? amt.mark ?? (amt.paise < 0 ? 'dr' : null)
        if (side === 'dr') debit = Math.abs(amt.paise)
        else { credit = Math.abs(amt.paise); sideKnown = side === 'cr' }
      }
    }
    let ref = cell(cells, 'reference').replace(/^(\d+)\.0+$/, '$1') // cheque numbers read as floats (KVB)
    let descText = desc
    const chq = CHQ_LINE.exec(desc)
    if (chq && !date) { descText = ''; if (/[1-9]/.test(chq[1]) && !ref) ref = chq[1] }
    const money = debit > 0 || credit > 0
    const words = !!(descText || ref)
    const kind: RowInfo['kind'] = date ? (money ? 'txn' : words ? 'stub' : 'skip') : money ? 'orphan' : words ? 'cont' : 'skip'
    infos.push({ kind, cells, y, date, vdate, desc: descText, ref, debit, credit, sideKnown, balance, netted })
  })

  // Line spacing on the page, to tell a wrapped narration from the next block of text.
  const gaps: number[] = []
  for (let i = 1; i < infos.length; i++) {
    const a = infos[i - 1].y, b = infos[i].y
    if (a != null && b != null && b > a && b - a < PAGE_SPAN / 2) gaps.push(b - a)
  }
  gaps.sort((a, b) => a - b)
  const lineGap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 1
  const pageOf = (y: number | null) => (y == null ? 0 : Math.floor(y / PAGE_SPAN))

  const lines: RawLine[] = []
  const warnings: string[] = []
  let orphans = 0
  let pending: RowInfo[] = [] // narration above its dated row (a vertically centred date)
  let open: { line: RawLine; y: number | null; stub: boolean } | null = null

  const rawOf = (cells: string[]) => Object.fromEntries(keys.map((k, i) => [k, defuse(cells[i] ?? '')]))
  const append = (line: RawLine, r: RowInfo, front = false) => {
    const lastPart = line.parts[line.parts.length - 1]
    // A cut first line printed again in full below it (BoB branch report) replaces itself.
    if (r.desc && !front && lastPart && r.desc.length > lastPart.length && r.desc.startsWith(lastPart)) line.parts[line.parts.length - 1] = r.desc
    else if (r.desc) front ? line.parts.unshift(r.desc) : line.parts.push(r.desc)
    if (r.ref) line.reference = front ? r.ref + (line.reference ?? '') : (line.reference ?? '') + r.ref
    keys.forEach((k, i) => {
      const v = defuse(r.cells[i] ?? '')
      if (v) line.raw[k] = line.raw[k] ? (front ? `${v} ${line.raw[k]}` : `${line.raw[k]} ${v}`) : v
    })
  }
  const begin = (r: RowInfo, date: string, stub: boolean) => {
    const line: RawLine = {
      txnDate: date, valueDate: r.vdate, parts: r.desc ? [r.desc] : [], reference: r.ref || null,
      debitPaise: r.debit, creditPaise: r.credit, sideKnown: r.sideKnown, balancePaise: r.balance, raw: rawOf(r.cells),
    }
    for (const p of pending.reverse()) append(line, p, true)
    pending = []
    if (!stub) {
      if (r.netted) warnings.push(`Line ${lines.length + 1} had both a withdrawal and a deposit; the difference was kept`)
      lines.push(line)
    }
    open = { line, y: r.y, stub }
  }

  infos.forEach((r, i) => {
    if (r.kind === 'skip') return
    if (r.kind === 'cont') {
      const cur = open as { line: RawLine; y: number | null; stub: boolean } | null
      if (r.y == null) { if (cur) append(cur.line, r); return }
      const prevGap = cur && cur.y != null && pageOf(cur.y) === pageOf(r.y) ? r.y - cur.y : Infinity
      let nextGap = Infinity
      for (let j = i + 1; j < infos.length; j++) {
        const n = infos[j]
        if (n.kind === 'txn' || n.kind === 'stub') { if (n.y != null && pageOf(n.y) === pageOf(r.y)) nextGap = n.y - r.y; break }
        if (n.y != null && n.y - r.y > lineGap * 3) break
      }
      if (nextGap < prevGap * 0.9 && nextGap <= lineGap * 2.5) pending.push(r)
      else if (cur && prevGap <= lineGap * 2.5) { append(cur.line, r); cur.y = r.y }
      return
    }
    if (r.kind === 'orphan') {
      const cur = open as { line: RawLine; y: number | null; stub: boolean } | null
      if (cur?.stub) {
        // The amount line of a dated row printed above it.
        Object.assign(cur.line, { debitPaise: r.debit, creditPaise: r.credit, sideKnown: r.sideKnown, balancePaise: r.balance ?? cur.line.balancePaise })
        append(cur.line, r)
        lines.push(cur.line)
        open = { line: cur.line, y: r.y, stub: false }
        return
      }
      if (!cur || !(r.desc || r.ref)) { pending = []; return }
      orphans++
      begin(r, cur.line.txnDate, false)
      return
    }
    begin(r, r.date!, r.kind === 'stub')
  })
  const last = open as { line: RawLine } | null
  if (last && pending.length && lines.includes(last.line)) for (const p of pending) append(last.line, p)
  if (orphans) warnings.push(`${orphans} row${orphans > 1 ? 's' : ''} without a date took the date of the row above`)

  return {
    labels: keys, map, preamble: grid.rows.slice(0, found.index), footer, lines,
    openingPaise: opening, closingPaise: closing, warnings,
  }
}
