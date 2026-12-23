import { assemble } from './build'
import { parseCamt053 } from './camt053'
import { MAX_BYTES, StatementError, joinRow } from './cells'
import { detectBank } from './detect'
import { delimitedGrid, htmlGrid, workbookGrids, type Grid } from './grid'
import { parseMt940 } from './mt940'
import { parseOfx } from './ofx'
import { pdfLines } from './pdf'
import { linesToGrid, textLines } from './positioned'
import { fileKindOf, sniff } from './sniff'
import { fromGrids, type TabularRead } from './tabular'
import type { ParseInput, ParsedStatement, StatementFileKind } from './types'

// File in, statement out: sniff what the file really is, read it with the matching reader, then assemble.

// PDF phrase gaps in line heights: tight first (columns set close), then looser.
const PDF_GAPS = [0.6, 0.35, 1.0]
const TEXT_GAPS = [1, 2]

function noTable(grids: Grid[], fileKind: StatementFileKind, hint?: string): never {
  const text = grids.flatMap(g => g.rows.slice(0, 200).map(joinRow)).join('\n')
  const det = detectBank({ hint, ifsc: null, bic: null, text, labels: [], fileKind })
  const where = fileKind === 'pdf' ? 'in the PDF' : 'in the file'
  throw new StatementError(
    'unsupported_format',
    `No transaction table found ${where}: no row has a date, an amount and a description heading`,
    det.candidates,
  )
}

function tabular(read: TabularRead | null, grids: Grid[], fileKind: StatementFileKind, hint?: string): ParsedStatement {
  if (!read) noTable(grids, fileKind, hint)
  return assemble(read.draft, { fileKind, hint, labels: read.labels })
}

export async function parse(input: ParseInput): Promise<ParsedStatement> {
  const bytes = input?.bytes
  if (!(bytes instanceof Uint8Array) || !bytes.length) throw new StatementError('unreadable', 'The file is empty')
  if (bytes.length > MAX_BYTES) throw new StatementError('unreadable', 'The file is larger than 15 MB')
  const hint = typeof input.bankHint === 'string' ? input.bankHint : undefined
  const sniffed = sniff(bytes)
  const fileKind = fileKindOf(sniffed, String(input.fileName ?? ''))

  if (sniffed.kind === 'unknown') throw new StatementError('unsupported_format', `The file is ${sniffed.detail}`)
  if (sniffed.kind === 'pdf') {
    const grid = linesToGrid(await pdfLines(bytes, input.password), PDF_GAPS)
    const grids = grid ? [grid] : []
    return tabular(fromGrids(grids), grids, fileKind, hint)
  }
  if (sniffed.kind === 'workbook') {
    const grids = workbookGrids(bytes)
    return tabular(fromGrids(grids), grids, fileKind, hint)
  }
  const { flavor, text } = sniffed
  switch (flavor) {
    case 'mt940': return assemble(parseMt940(text), { fileKind, hint })
    case 'camt053': return assemble(parseCamt053(text), { fileKind, hint })
    case 'ofx': return assemble(parseOfx(text), { fileKind, hint })
    case 'html': {
      const grids = [htmlGrid(text)]
      return tabular(fromGrids(grids), grids, fileKind, hint)
    }
    case 'spreadsheetml': {
      const grids = workbookGrids(text)
      return tabular(fromGrids(grids), grids, fileKind, hint)
    }
    default: {
      // Delimited first; a report laid out in fixed-width columns only when that finds no table.
      const delimited = delimitedGrid(text)
      const first = delimited ? fromGrids([delimited]) : null
      if (first) return tabular(first, [delimited!], fileKind, hint)
      const fixed = linesToGrid(textLines(text), TEXT_GAPS)
      const grids = fixed ? [fixed] : delimited ? [delimited] : []
      return tabular(fixed ? fromGrids([fixed]) : null, grids, fileKind, hint)
    }
  }
}
