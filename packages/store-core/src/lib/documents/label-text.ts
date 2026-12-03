// Helvetica metrics for client-safe text fitting; they match the PDF base fonts (kerning only narrows).

// Advance widths (1/1000 em) of ASCII 32–126.
const REGULAR = (
  '278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,' +
  '584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,' +
  '667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,' +
  '278,556,500,722,500,500,500,334,260,334,584'
)
  .split(',')
  .map(Number)

const BOLD = (
  '278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,' +
  '584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,' +
  '667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,' +
  '333,611,556,778,556,556,500,389,280,389,584'
)
  .split(',')
  .map(Number)

function advance(ch: string, table: number[]): number {
  const code = ch.codePointAt(0)!
  return code >= 32 && code <= 126 ? table[code - 32] : ch === '…' || ch === '—' ? 1000 : 667
}

/** Width of `text` in points. */
export function textWidthPt(text: string, sizePt: number, bold: boolean): number {
  const table = bold ? BOLD : REGULAR
  let units = 0
  for (const ch of text) units += advance(ch, table)
  return (units * sizePt) / 1000
}

/** How many leading characters of `text` fit in `maxPt`. */
function fitCount(text: string, maxPt: number, sizePt: number, bold: boolean): number {
  const table = bold ? BOLD : REGULAR
  let units = 0
  let n = 0
  while (n < text.length) {
    units += advance(text[n], table)
    if ((units * sizePt) / 1000 > maxPt) break
    n++
  }
  return n
}

export function ellipsize(text: string, maxPt: number, sizePt: number, bold: boolean): string {
  if (textWidthPt(text, sizePt, bold) <= maxPt) return text
  const n = fitCount(text, maxPt - textWidthPt('…', sizePt, bold), sizePt, bold)
  return `${text.slice(0, Math.max(1, n)).trimEnd()}…`
}

/** Greedy word wrap; over-long words break after - / _ or mid-word. `hidden` counts characters that did not fit. */
export function wrapText(
  text: string,
  maxPt: number,
  sizePt: number,
  bold: boolean,
  maxLines: number
): { lines: string[]; hidden: number } {
  let rest = text.replace(/\s+/g, ' ').trim()
  const lines: string[] = []
  while (rest && lines.length < maxLines) {
    if (textWidthPt(rest, sizePt, bold) <= maxPt) {
      lines.push(rest)
      rest = ''
      break
    }
    if (lines.length === maxLines - 1) break
    const fit = Math.max(1, fitCount(rest, maxPt, sizePt, bold))
    const head = rest.slice(0, fit + 1)
    const space = head.lastIndexOf(' ')
    const joint = Math.max(...['-', '/', '_'].map(c => head.slice(0, fit).lastIndexOf(c))) + 1
    // An early space ("SKU: AB-12…") would waste the line; break inside the value instead.
    const cut = space > fit * 0.4 ? space : joint > fit * 0.4 ? joint : space > 0 ? space : fit
    lines.push(rest.slice(0, cut).trimEnd())
    rest = rest.slice(cut).trimStart()
  }
  if (!rest) return { lines, hidden: 0 }
  const last = ellipsize(rest, maxPt, sizePt, bold)
  lines.push(last)
  return { lines, hidden: Math.max(0, rest.length - last.length + 1) }
}
