import { cleanText, normLabel } from './cells'
import { mapHeader, roleOf } from './columns'
import type { Grid } from './grid'
import { ROW_CAP, splitLines, tooMany } from './grid'

// Text placed on a page (a PDF, or a fixed-width TXT report): rebuild the table from where each word sits.
export interface Word { x0: number; x1: number; text: string }
export interface Line { y: number; h: number; page: number; words: Word[] }

export const PAGE_SPAN = 100_000 // ys of page n start at n * PAGE_SPAN

// Words closer than `gap` form one phrase: a header label, or a preamble field.
export function phrases(words: Word[], gap: number): Word[] {
  const out: Word[] = []
  for (const w of words) {
    const last = out[out.length - 1]
    if (last && w.x0 - last.x1 <= gap) { last.text += ' ' + w.text; last.x1 = Math.max(last.x1, w.x1) }
    else out.push({ ...w })
  }
  return out
}

function mergeHeaderLines(top: Word[], bottom: Word[]): Word[] {
  const cols = top.map(w => ({ ...w }))
  for (const b of bottom) {
    const hit = cols.find(c => Math.min(c.x1, b.x1) - Math.max(c.x0, b.x0) > 0)
    if (hit) { hit.text += ' ' + b.text; hit.x0 = Math.min(hit.x0, b.x0); hit.x1 = Math.max(hit.x1, b.x1) }
    else cols.push({ ...b })
  }
  return cols.sort((a, b) => a.x0 - b.x0)
}

// Column edges: between two header labels, at the middle of the widest stretch the data rows leave emptiest.
// A left-aligned narration runs far past its label and a right-aligned amount starts before its own, so the
// midpoint between labels would cut both.
function regions(cols: Word[], data: Line[], unit: number): [number, number][] {
  const edges = cols.slice(0, -1).map((c, i) => {
    const lo = c.x1, hi = cols[i + 1].x0
    if (hi - lo <= unit * 2) return (lo + hi) / 2
    const n = Math.min(2000, Math.ceil((hi - lo) / unit))
    const step = (hi - lo) / n
    const cover = new Int32Array(n + 1)
    for (const line of data) {
      for (const w of line.words) {
        if (w.x1 <= lo || w.x0 >= hi) continue
        const a = Math.max(0, Math.floor((w.x0 - lo) / step)), b = Math.min(n, Math.ceil((w.x1 - lo) / step))
        for (let k = a; k <= b; k++) cover[k]++
      }
    }
    let min = Infinity
    for (let k = 1; k < n; k++) min = Math.min(min, cover[k])
    let best = [0, 0], start = -1
    for (let k = 1; k <= n; k++) {
      const low = k < n && cover[k] === min
      if (low && start < 0) start = k
      if (!low && start >= 0) { if (k - start > best[1] - best[0]) best = [start, k]; start = -1 }
    }
    return best[1] > best[0] ? lo + ((best[0] + best[1] - 1) / 2) * step : (lo + hi) / 2
  })
  return cols.map((_, i) => [i === 0 ? -Infinity : edges[i - 1], i === cols.length - 1 ? Infinity : edges[i]])
}

function columnOf(w: Word, regs: [number, number][]): number {
  let best = 0, bestOverlap = -Infinity
  const mid = (w.x0 + w.x1) / 2
  regs.forEach(([a, b], i) => {
    const overlap = Math.min(w.x1, b) - Math.max(w.x0, a)
    const score = overlap > 0 ? overlap : mid >= a && mid < b ? 0 : -Math.min(Math.abs(mid - a), Math.abs(mid - b))
    if (score > bestOverlap) { bestOverlap = score; best = i }
  })
  return best
}

interface HeaderPick { line: number; span: 1 | 2; cols: Word[]; score: number; loose: number; gap: number }

// Labels that name no column. Word positions inside one printed string are estimated, so a label's own space can
// look as wide as a column gap ("TRAN" "DATE"): on equal scores the reading with fewer stray words wins.
const looseLabels = (cols: Word[]) => cols.filter(c => !roleOf(normLabel(c.text))).length
const better = (score: number, loose: number, pick: HeaderPick | null) =>
  !pick || score > pick.score || (score === pick.score && loose < pick.loose)

// gapFactors: phrase gaps to try, in line heights (PDF) or characters (text).
export function linesToGrid(lines: Line[], gapFactors: number[]): Grid | null {
  let pick: HeaderPick | null = null
  const scan = Math.min(lines.length, 400)
  for (let li = 0; li < scan; li++) {
    const line = lines[li]
    for (const f of gapFactors) {
      const gap = f * line.h
      const one = phrases(line.words, gap)
      if (one.length >= 3) {
        const m = mapHeader(one.map(w => w.text))
        const loose = m ? looseLabels(one) : 0
        if (m && better(m.score, loose, pick)) pick = { line: li, span: 1, cols: one, score: m.score, loose, gap }
      }
      const next = lines[li + 1]
      if (next && next.page === line.page && next.y - line.y <= 1.8 * Math.max(line.h, next.h)) {
        const two = mergeHeaderLines(one, phrases(next.words, f * next.h))
        const m = two.length >= 3 ? mapHeader(two.map(w => w.text)) : null
        const loose = m ? looseLabels(two) : 0
        if (m && better(m.score, loose, pick)) pick = { line: li, span: 2, cols: two, score: m.score, loose, gap }
      }
    }
  }
  if (!pick) return null
  const regs = regions(pick.cols, lines.slice(pick.line + pick.span), Math.min(1, lines[pick.line].h / 4))
  const rows: string[][] = []
  const ys: number[] = []
  for (let li = 0; li < pick.line; li++) {
    rows.push(phrases(lines[li].words, pick.gap).map(w => cleanText(w.text)))
    ys.push(lines[li].page * PAGE_SPAN + lines[li].y)
  }
  const headerIndex = rows.length
  rows.push(pick.cols.map(c => cleanText(c.text)))
  ys.push(lines[pick.line].page * PAGE_SPAN + lines[pick.line].y)
  for (let li = pick.line + pick.span; li < lines.length; li++) {
    const cells: string[][] = pick.cols.map(() => [])
    for (const w of lines[li].words) cells[columnOf(w, regs)].push(w.text)
    rows.push(cells.map(c => cleanText(c.join(' '))))
    ys.push(lines[li].page * PAGE_SPAN + lines[li].y)
  }
  return { rows, ys, headerIndex }
}

// A fixed-width text report: character columns stand in for page positions.
export function textLines(text: string): Line[] {
  const out: Line[] = []
  splitLines(text).forEach((raw, i) => {
    const line = raw.replace(/\t/g, '    ')
    const words: Word[] = []
    for (const m of line.matchAll(/\S+/g)) words.push({ x0: m.index!, x1: m.index! + m[0].length, text: m[0] })
    if (!words.length) return
    if (out.length >= ROW_CAP) tooMany()
    out.push({ y: i, h: 1, page: 0, words })
  })
  return out
}
