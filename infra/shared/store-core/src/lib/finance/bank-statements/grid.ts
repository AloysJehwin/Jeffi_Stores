import * as XLSX from 'xlsx'
import Papa from 'papaparse'
import { parse as parseHtml } from 'node-html-parser'
import { MAX_COLS, MAX_ROWS, StatementError, cleanText } from './cells'
import { isoDate } from './values'

// Every reader turns its file into rows of cleaned cell text, preamble and footer included.
export interface Grid {
  rows: string[][]
  ys?: number[] // vertical position of each row for text laid out on a page (PDF, fixed-width text)
  headerIndex?: number // set when the reader already found the header (positioned text)
  workbook?: boolean // a spreadsheet: a date column may hold serial numbers
}

export const ROW_CAP = MAX_ROWS + 2000

export function tooMany(): never {
  throw new StatementError('unreadable', `The file has more than ${MAX_ROWS.toLocaleString('en-IN')} rows`)
}

function numberText(v: number): string {
  if (!Number.isFinite(v)) return ''
  if (Number.isInteger(v) && Math.abs(v) < 1e21) return v.toFixed(0)
  return String(v)
}

function cellText(c: XLSX.CellObject | undefined): string {
  if (!c) return ''
  if (c.v == null) return c.w ? cleanText(c.w) : ''
  switch (c.t) {
    case 'n': {
      const v = c.v as number
      if (c.z != null && XLSX.SSF.is_date(c.z)) {
        const d = XLSX.SSF.parse_date_code(v)
        const iso = d && isoDate(d.y, d.m, d.d)
        if (iso) return iso
      }
      return numberText(v)
    }
    case 'd': {
      const d = c.v instanceof Date ? c.v : new Date(String(c.v))
      return Number.isNaN(d.getTime()) ? cleanText(c.w) : isoDate(d.getFullYear(), d.getMonth() + 1, d.getDate()) ?? ''
    }
    case 'b':
      return c.v ? 'TRUE' : 'FALSE'
    case 'e':
    case 'z':
      return ''
    default:
      return cleanText(c.v)
  }
}

function sheetGrid(ws: XLSX.WorkSheet | undefined): Grid {
  const rows: string[][] = []
  if (!ws || !ws['!ref']) return { rows, workbook: true }
  const range = XLSX.utils.decode_range(ws['!ref'])
  const dense = (ws as { '!data'?: XLSX.CellObject[][] })['!data']
  const lastCol = Math.min(range.e.c, range.s.c + MAX_COLS - 1)
  for (let r = range.s.r; r <= range.e.r; r++) {
    if (rows.length >= ROW_CAP) tooMany()
    const row: string[] = []
    for (let c = range.s.c; c <= lastCol; c++) row.push(cellText(dense ? dense[r]?.[c] : ws[XLSX.utils.encode_cell({ r, c })]))
    rows.push(row)
  }
  return { rows, workbook: true }
}

// .xls (BIFF), .xlsx and SpreadsheetML; one grid per sheet.
export function workbookGrids(bytes: Uint8Array | string): Grid[] {
  let wb: XLSX.WorkBook
  try {
    wb = XLSX.read(bytes, {
      type: typeof bytes === 'string' ? 'string' : 'array',
      cellNF: true, cellDates: false, cellHTML: false, cellFormula: false, cellStyles: false,
      raw: true, dense: true, sheetRows: ROW_CAP + 1,
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : ''
    if (/password|encrypt/i.test(msg)) {
      throw new StatementError('unreadable', 'The workbook is password-protected: open it, remove the password, save and upload it again')
    }
    throw new StatementError('unreadable', 'The spreadsheet could not be read')
  }
  return wb.SheetNames.slice(0, 20).map(name => sheetGrid(wb.Sheets[name])).filter(g => g.rows.some(r => r.some(Boolean)))
}

// A bank "Excel" that is an HTML page: every table row in page order, so preamble tables come along.
export function htmlGrid(text: string): Grid {
  const root = parseHtml(text, { lowerCaseTagName: true, comment: false, blockTextElements: { script: false, style: false, noscript: false } })
  const rows: string[][] = []
  for (const tr of root.querySelectorAll('tr')) {
    if (tr.querySelector('table')) continue
    if (rows.length >= ROW_CAP) tooMany()
    const row: string[] = []
    for (const cell of tr.querySelectorAll('td, th')) {
      if (row.length >= MAX_COLS) break
      row.push(cleanText(cell.structuredText))
      const span = Math.min(Number(cell.getAttribute('colspan')) || 1, 20)
      for (let i = 1; i < span && row.length < MAX_COLS; i++) row.push('')
    }
    rows.push(row)
  }
  return { rows }
}

const DELIMITERS = [',', '\t', ';', '|']

function fieldCount(line: string, d: string): number {
  let n = 1, quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') quoted = !quoted
    else if (ch === d && !quoted) n++
  }
  return n
}

export function splitLines(text: string): string[] {
  return text.split(/\r\n|\n|\r/)
}

// CSV, TSV and the like. Null when no delimiter splits the lines into a steady number of columns.
export function delimitedGrid(text: string): Grid | null {
  const lines = splitLines(text).filter(l => l.trim()).slice(0, 400)
  let best: { d: string; rows: number } | null = null
  for (const d of DELIMITERS) {
    const counts = new Map<number, number>()
    for (const line of lines) {
      const k = fieldCount(line, d)
      if (k >= 3) counts.set(k, (counts.get(k) ?? 0) + 1)
    }
    // One row is enough: a statement with no transactions has only its header.
    const modal = counts.size ? Math.max(...counts.values()) : 0
    if (modal >= 1 && (!best || modal > best.rows)) best = { d, rows: modal }
  }
  if (!best) return null
  let parsed = Papa.parse<string[]>(text, { delimiter: best.d, skipEmptyLines: false, preview: ROW_CAP + 1 })
  // A stray quote in a narration swallows lines; read it again with quoting off.
  if (parsed.errors.some(e => e.type === 'Quotes') && parsed.data.length < splitLines(text).length * 0.9) {
    parsed = Papa.parse<string[]>(text, { delimiter: best.d, skipEmptyLines: false, preview: ROW_CAP + 1, quoteChar: '\u0000' })
    parsed.data = parsed.data.map(r => r.map(c => c.replace(/^"(.*)"$/, '$1')))
  }
  if (parsed.data.length > ROW_CAP) tooMany()
  return { rows: parsed.data.map(r => r.slice(0, MAX_COLS).map(c => cleanText(c))) }
}
