import type { Grid } from './grid'
import { readMeta } from './meta'
import { emptyDraft, type DraftStatement } from './structured'
import { readTable, type Table } from './table'
import type { DateOrder } from './values'

// Spreadsheets, CSV, HTML "Excel" files, PDFs and fixed-width text: the table and the facts around it.

// Indian banks print day first; a US-locale export shows itself by a "month" above 12.
export function guessOrder(rows: string[][]): DateOrder {
  let dayFirst = 0, monthFirst = 0
  for (const row of rows.slice(0, 5000)) {
    for (const cell of row) {
      const m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2}|\d{4})\b/.exec(cell)
      if (!m) continue
      const a = Number(m[1]), b = Number(m[2])
      if (a > 12 && b <= 12) dayFirst++
      else if (b > 12 && a <= 12) monthFirst++
    }
  }
  return monthFirst > 0 && dayFirst === 0 ? 'mdy' : 'dmy'
}

// Printed lines of one narration: a line that ends or starts on a separator was cut there, not between words.
export function joinParts(parts: string[]): string {
  let out = ''
  for (const p of parts) {
    if (!out) out = p
    else out += /[\/\-*:|_]$/.test(out) || /^[\/\-*:|_]/.test(p) ? p : ' ' + p
  }
  return out
}

export interface TabularRead {
  draft: DraftStatement
  labels: string[]
}

// The sheet (or reading) whose table has the most lines wins; null when no grid has a header row.
export function fromGrids(grids: Grid[]): TabularRead | null {
  let best: { table: Table; order: DateOrder } | null = null
  for (const grid of grids) {
    const order = guessOrder(grid.rows)
    const table = readTable(grid, order)
    if (table && (!best || table.lines.length > best.table.lines.length)) best = { table, order }
  }
  if (!best) return null
  const { table, order } = best
  const meta = readMeta(table.preamble, table.footer, order)
  const d = emptyDraft('')
  d.lines = table.lines.map(l => ({
    txnDate: l.txnDate,
    valueDate: l.valueDate,
    description: joinParts(l.parts),
    compact: l.parts.length > 1 ? l.parts.join('') : undefined,
    reference: l.reference,
    debitPaise: l.debitPaise,
    creditPaise: l.creditPaise,
    unsigned: !l.sideKnown,
    balancePaise: l.balancePaise,
    raw: l.raw,
  }))
  Object.assign(d, {
    accountNumberMasked: meta.accountNumberMasked, accountDigits: meta.accountDigits, ifsc: meta.ifsc,
    accountHolder: meta.accountHolder, currency: meta.currency, periodFrom: meta.periodFrom, periodTo: meta.periodTo,
    openingPaise: meta.openingPaise ?? table.openingPaise, closingPaise: meta.closingPaise ?? table.closingPaise,
    text: meta.text, warnings: [...table.warnings],
  })
  return { draft: d, labels: table.labels }
}
