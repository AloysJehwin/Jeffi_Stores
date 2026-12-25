import type { PaperTax } from '@jeffi/gst'
import { taxLineName } from '@jeffi/i18n'
import type { DocText } from './doc-text'

/** The tax a store abroad charged, a row per rate: what it was worked out on and what it came to. */
export function taxTable(tax: PaperTax, text: DocText, fmt: (n: number) => string): string[][] {
  return [
    [text.t('paperTax.tax'), text.t('paperTax.net'), text.t('paperTax.amount')],
    ...tax.lines.map(l => [taxLineName(l, text.locale), fmt(l.taxable), fmt(l.amount)]),
  ]
}

export const TAX_ROW_H = 14

/** Draws it in the style of the Tally layout, in the paper's regular and bold font; answers where it ends. */
export function drawTaxTable(doc: any, rows: string[][], x: number, y: number, w: number, [regular, bold]: [string, string]): number {
  const cols = [w * 0.5, w * 0.25, w * 0.25]
  rows.forEach((cells, i) => {
    let cx = x
    cells.forEach((cell, k) => {
      doc.rect(cx, y, cols[k], TAX_ROW_H).stroke()
      doc.font(i ? regular : bold).fontSize(7).text(cell, cx + 3, y + 3, { width: cols[k] - 6, align: k ? 'right' : 'left' })
      cx += cols[k]
    })
    y += TAX_ROW_H
  })
  return y
}
