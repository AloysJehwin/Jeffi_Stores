import PDFDocument from 'pdfkit'
import * as XLSX from 'xlsx'
import { parseBankStatement, type ParseInput, type ParseResult, type ParsedStatement } from '@/lib/finance/bank-statements'

// Synthetic statement files for the parser tests. Every name, account number, VPA and reference is made up.

export const enc = (s: string): Uint8Array => new TextEncoder().encode(s)

export function read(fileName: string, body: string | Uint8Array, extra: Partial<ParseInput> = {}): Promise<ParseResult> {
  return parseBankStatement({ fileName, bytes: typeof body === 'string' ? enc(body) : body, ...extra })
}

export async function parsed(fileName: string, body: string | Uint8Array, extra: Partial<ParseInput> = {}): Promise<ParsedStatement> {
  const r = await read(fileName, body, extra)
  if (!r.ok) throw new Error(`expected a statement, got ${r.error}: ${r.detail ?? ''}`)
  return r.statement
}

export async function failed(fileName: string, body: string | Uint8Array, extra: Partial<ParseInput> = {}) {
  const r = await read(fileName, body, extra)
  if (r.ok) throw new Error('expected an error, got a statement')
  return r
}

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
export const csv = (rows: string[][]): string => rows.map(r => r.map(csvCell).join(',')).join('\n') + '\n'
export const tsv = (rows: string[][]): string => rows.map(r => r.join('\t')).join('\n') + '\n'

export function workbook(aoa: unknown[][], bookType: XLSX.BookType = 'xlsx'): Uint8Array {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa, { cellDates: true }), 'Statement')
  if (bookType === 'xlml') return enc(XLSX.write(wb, { type: 'string', bookType }))
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType }))
}

// A page is a list of printed lines; a line is the texts on it, each at its x position.
export type PdfLine = [x: number, text: string][]

export function pdf(pages: PdfLine[][], opts: PDFKit.PDFDocumentOptions = {}): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 20, ...opts })
    const chunks: Buffer[] = []
    doc.on('data', (c: Buffer) => chunks.push(c))
    doc.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))))
    doc.on('error', reject)
    doc.font('Helvetica').fontSize(8)
    pages.forEach((lines, p) => {
      if (p) doc.addPage()
      lines.forEach((line, i) => line.forEach(([x, t]) => { if (t) doc.text(t, x, 30 + i * 12, { lineBreak: false }) }))
    })
    doc.end()
  })
}

// One line's money as the contract keeps it, for compact expectations.
export const money = (s: ParsedStatement) => s.lines.map(l => [l.txnDate, l.debitPaise, l.creditPaise, l.balancePaise])
