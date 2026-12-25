import type { PaperTax, TaxLine } from '@jeffi/gst'
import { taxLineName } from '@jeffi/i18n'
import type { DocText } from './doc-text'

/**
 * Behind each line abroad, the rate it has ("VAT 7%"), when the lines carry more than one. Null for each when they share
 * one, or when a line's rate is unknown or not one the paper's tax lines account for (an older paper).
 */
export function lineRateLabels(tax: PaperTax | null, rates: (number | string | null | undefined)[], locale: string): (string | null)[] {
  const none = rates.map(() => null)
  const own = rates.map(r => (r == null || r === '' ? NaN : Number(r)))
  if (!tax || own.some(r => !Number.isFinite(r)) || new Set(own).size < 2) return none
  const named = new Map(own.map(r => [r, taxesOf(tax.lines, r)]))
  if ([...named.values()].some(n => !n)) return none
  return own.map(r => named.get(r)!.map(l => taxLineName(l, locale)).join(' + '))
}

/** The fewest tax lines whose rates add up to a line's own (a provincial tax comes on top of the federal one); null when two such sets fit. */
function taxesOf(lines: TaxLine[], rate: number): TaxLine[] | null {
  let best: TaxLine[] | null = null
  let tie = false
  for (let mask = 1; mask < 1 << Math.min(lines.length, 10); mask++) {
    const pick = lines.filter((_, i) => mask & (1 << i))
    if (Math.abs(pick.reduce((s, l) => s + l.rate, 0) - rate) >= 0.01) continue
    if (!best || pick.length < best.length) [best, tie] = [pick, false]
    else if (pick.length === best.length) tie = true
  }
  return tie ? null : best
}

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
