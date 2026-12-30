// Client-safe label layout, drawn as is by both the PDF renderer and the on-screen preview.
// Units are dots of a 203 dpi thermal head, so bars and QR modules are whole dots and print crisp.
import { currencyDigits } from '@jeffi/i18n'
import { INDIA_REGION } from '@/lib/region/store-region'
import { code128Widths, qrMatrix, type Ecc, type QrMatrix } from '@/lib/documents/label-codes'
import { ellipsize, textWidthPt, wrapText } from '@/lib/documents/label-text'

export const DOT_MM = 25.4 / 203
export const DOT_PT = 72 / 203

const MIN_PT = 5
const MIN_SCALE = 0.72
const MAX_X = 5
const MAX_QR_MODULE = 10
// Bars may give up height to a bigger QR, but not go under this.
const ROOMY_BAR_MM = 7

const dots = (mm: number) => Math.round(mm / DOT_MM)
const em = (pt: number) => pt / DOT_PT
const widthOf = (text: string, pt: number, bold = false) => textWidthPt(text, pt, bold) / DOT_PT
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)

export type LabelCodes = 'both' | 'barcode' | 'qr'

export interface LabelRow {
  text: string
  /** Higher survives longer when the label runs out of room. */
  keep: number
  bold?: boolean
  lines?: number
  /** Left out when the barcode already prints this value under its bars. */
  repeats?: string
}

export interface LabelPrice {
  price: number
  mrp: number | null
  exGst: number | null
  /** ISO 4217 code of the amounts; rupees when unset. */
  currency?: string
}

export interface LabelContent {
  title: string
  subtitle?: string | null
  rows: LabelRow[]
  price?: LabelPrice | null
  warnings?: string[]
  barcode: string
  qr: string
  codes?: LabelCodes
  /** The title is a headline (shelf location code). */
  display?: boolean
}

export type LabelOp =
  | { type: 'rect'; x: number; y: number; w: number; h: number }
  | { type: 'text'; x: number; y: number; w: number; sizePt: number; text: string; bold?: boolean; invert?: boolean }

/** omitted: too long for a scannable barcode, QR only; replaced: a barcode-only label that got a QR instead. */
export type LabelNote = 'barcode-omitted' | 'barcode-replaced'

export interface LabelLayout {
  width: number
  height: number
  ops: LabelOp[]
  notes: LabelNote[]
  /** x/y is the top-left dot; quietDots is the least white left either side of the bars. */
  barcode: { value: string; x: number; y: number; widthDots: number; moduleDots: number; heightDots: number; quietDots: number } | null
  qr: { value: string; x: number; y: number; version: number; ecc: Ecc; moduleDots: number; sizeDots: number; quietDots: number } | null
}

// ── Prices ──────────────────────────────────────────────────────────────────

const round2 = (v: number) => Math.round(v * 100) / 100
const positive = (v: unknown) => (Number(v) > 0 ? Number(v) : 0)
const isRupees = (currency?: string) => !currency || currency === INDIA_REGION.currency
const money = (v: number, currency?: string) => (isRupees(currency) ? `Rs. ${v.toFixed(2)}` : `${currency} ${v.toFixed(currencyDigits(currency!))}`)

/** MRP and base_price are GST-inclusive; price_ex_gst is the same price without GST. */
export function labelPrice(p: {
  mrp?: unknown
  base_price?: unknown
  price_ex_gst?: unknown
  gst_percentage?: unknown
  currency?: string | null
}): LabelPrice | null {
  const gst = positive(p.gst_percentage)
  const stored = positive(p.price_ex_gst)
  const price = round2(positive(p.base_price) || stored * (1 + gst / 100))
  if (!price) return null
  const storedAgrees = stored > 0 && Math.abs(stored * (1 + gst / 100) - price) <= 0.05
  const exGst = gst ? (storedAgrees ? stored : round2(price / (1 + gst / 100))) : null
  const mrp = positive(p.mrp) >= price ? positive(p.mrp) : null
  return p.currency ? { price, mrp, exGst, currency: p.currency } : { price, mrp, exGst }
}

// ── Text blocks ─────────────────────────────────────────────────────────────

interface Block {
  height: number
  /** Widest content, for blocks that cannot wrap. */
  width?: number
  draw: (x: number, y: number) => LabelOp[]
}

const EMPTY: Block = { height: 0, draw: () => [] }

function stack(blocks: Block[], gap = 0): Block {
  const used = blocks.filter(b => b.height > 0)
  return {
    height: used.reduce((sum, b) => sum + b.height, 0) + gap * Math.max(0, used.length - 1),
    width: Math.max(0, ...used.map(b => b.width ?? 0)),
    draw: (x, y) => {
      let at = y
      return used.flatMap(b => {
        const ops = b.draw(x, at)
        at += b.height + gap
        return ops
      })
    },
  }
}

function textBlock(lines: string[], sizePt: number, bold = false): Block {
  const line = Math.round(em(sizePt) * 1.14)
  return {
    height: line * lines.length,
    width: Math.max(0, ...lines.map(t => widthOf(t, sizePt, bold))),
    draw: (x, y) =>
      lines.map((text, i) => ({
        type: 'text' as const,
        x,
        y: y + i * line + Math.round(em(sizePt) * 0.82),
        w: widthOf(text, sizePt, bold),
        sizePt,
        text,
        bold,
      })),
  }
}

/** Largest size from `pt` down to the minimum at which `text` fits on one line. */
function shrink(text: string, pt: number, maxDots: number, bold: boolean, min = MIN_PT): number {
  const w = widthOf(text, pt, bold)
  return w <= maxDots ? pt : Math.max(min, (pt * maxDots) / w)
}

function priceBlock(price: LabelPrice, width: number, s: number, inline: boolean, withExGst: boolean): Block {
  // "MRP", "incl. of all taxes" and "ex. GST" are India's label words; elsewhere the amounts stand alone.
  const india = isRupees(price.currency)
  const tag = india ? 'MRP ' : ''
  const amount = (v: number) => money(v, price.currency)
  const old = price.mrp != null && price.mrp > price.price ? amount(price.mrp) : null
  const struck = old && widthOf(`${tag}${old}`, MIN_PT) <= width ? old : null
  const small = shrink(`${tag}${struck ?? ''}`, Math.max(MIN_PT, 5 * s), width, false)
  const main = india && price.mrp === price.price ? `MRP ${amount(price.price)}` : amount(price.price)
  const mainPt = shrink(main, Math.max(6, 8.5 * s), width, true, 4.5)
  const note = !india
    ? null
    : price.exGst
      ? `ex. GST ${amount(price.exGst)}`
      : price.mrp === price.price
        ? 'incl. of all taxes'
        : null

  // "MRP " followed by the old amount, struck through.
  const mrp: Block = struck
    ? {
        height: Math.round(em(small) * 1.14),
        width: widthOf(`${tag}${struck}`, small),
        draw: (x, y) => {
          const baseline = y + Math.round(em(small) * 0.82)
          const lead = widthOf(tag, small)
          const w = widthOf(struck, small)
          const label: LabelOp[] = tag ? [{ type: 'text', x, y: baseline, w: widthOf('MRP', small), sizePt: small, text: 'MRP' }] : []
          return [
            ...label,
            { type: 'text', x: x + lead, y: baseline, w, sizePt: small, text: struck },
            {
              type: 'rect',
              x: Math.round(x + lead),
              y: baseline - Math.round(em(small) * 0.3),
              w: Math.round(w),
              h: Math.max(1, Math.round(em(small) * 0.08)),
            },
          ]
        },
      }
    : EMPTY

  const mainBlock = textBlock([main], mainPt, true)
  const beside = widthOf(main, mainPt, true) + em(small) * 0.6
  const fitsBeside = inline && struck && beside + widthOf(`${tag}${struck}`, small) <= width
  const head: Block = fitsBeside
    ? {
        height: mainBlock.height,
        width: beside + widthOf(`${tag}${struck}`, small),
        draw: (x, y) => [
          ...mainBlock.draw(x, y),
          ...mrp.draw(x + beside, y + Math.round((em(mainPt) - em(small)) * 0.82)),
        ],
      }
    : stack([mrp, mainBlock])

  const tail = withExGst && note ? textBlock([note], shrink(note, small, width, false), false) : EMPTY
  return stack([head, tail])
}

const SHORT_WARNING: Record<string, string> = { FLAMMABLE: 'FLAM', HAZARDOUS: 'HAZ', FRAGILE: 'FRAG' }

function badgeBlock(warnings: string[], width: number, s: number, short = false): Block {
  if (!warnings.length) return EMPTY
  if (short) warnings = warnings.map(w => SHORT_WARNING[w] ?? w)
  const longest = Math.max(...warnings.map(t => widthOf(t, 100, true))) / 100
  const pt = Math.min(Math.max(MIN_PT, 5 * s), (width * 0.9) / longest)
  const h = Math.round(em(pt) * 1.25)
  const pad = Math.round(em(pt) * 0.3)
  const gap = Math.max(2, Math.round(em(pt) * 0.25))
  const placed: { text: string; x: number; row: number; w: number }[] = []
  let x = 0
  let row = 0
  for (const text of warnings) {
    const w = Math.ceil(widthOf(text, pt, true)) + pad * 2
    if (x > 0 && x + w > width) {
      x = 0
      row++
    }
    placed.push({ text, x, row, w })
    x += w + gap
  }
  if (row > 0 && !short) return badgeBlock(warnings, width, s, true)
  return {
    height: (row + 1) * h + row * gap,
    draw: (left, top) =>
      placed.flatMap(b => {
        const bx = Math.round(left + b.x)
        const by = Math.round(top + b.row * (h + gap))
        return [
          { type: 'rect' as const, x: bx, y: by, w: b.w, h },
          {
            type: 'text' as const,
            x: bx + pad,
            y: by + Math.round(h / 2 + em(pt) * 0.36),
            w: widthOf(b.text, pt, true),
            sizePt: pt,
            text: b.text,
            bold: true,
            invert: true,
          },
        ]
      }),
  }
}

// ── Fitting text into a region ──────────────────────────────────────────────

interface Plan {
  titleLines: number
  subLines: number
  inlinePrice: boolean
  exGst: boolean
  rows: LabelRow[]
}

interface Fitted {
  loss: number
  height: number
  draw: (x: number, y: number, h: number) => LabelOp[]
}

interface FitInput {
  content: LabelContent
  rows: LabelRow[]
  width: number
  scale: number
  /** header: name; top: name and rows; body: rows and price; foot: price. */
  part: Part
  titleLines: number
}

type Part = 'all' | 'header' | 'top' | 'body' | 'foot'
const hasName = (p: Part) => p === 'all' || p === 'header' || p === 'top'
const hasRows = (p: Part) => p === 'all' || p === 'top' || p === 'body'
const hasPrice = (p: Part) => p === 'all' || p === 'body' || p === 'foot'

function titlePart({ content, width, scale: s }: FitInput, plan: Plan): { block: Block; loss: number } {
  const titlePt = content.display ? Math.max(9, 15 * s) : Math.max(MIN_PT, 7 * s)
  const fittedPt = content.display ? shrink(content.title, titlePt, width, true, 9) : titlePt
  const title = wrapText(content.title, width * DOT_PT, fittedPt, true, plan.titleLines)
  // A name cut to a few letters identifies nothing, so that costs far more than a trimmed tail.
  const shown = content.title.length - title.hidden
  let loss = title.hidden ? 3 + title.hidden * 0.15 + Math.max(0, 24 - shown) * 0.6 : 0
  const blocks = [textBlock(title.lines, fittedPt, true)]
  if (content.subtitle) {
    if (plan.subLines) {
      const subPt = Math.max(MIN_PT, 6 * s)
      const sub = wrapText(content.subtitle, width * DOT_PT, subPt, false, plan.subLines)
      if (sub.hidden) loss += 1 + sub.hidden * 0.1
      blocks.push(textBlock(sub.lines, subPt))
    } else loss += 5
  }
  return { block: stack(blocks), loss }
}

function compose(input: FitInput, plan: Plan, split: boolean): Fitted & { width: number } {
  const { content, rows, width, scale: s, part } = input
  const gap = Math.round(em(1.4 * s))
  // With no price or badges for it, a wide label's second column takes the detail rows.
  const rowsBeside = split && !content.price && !content.warnings?.length
  const leftW = split ? Math.round(width * 0.6) : width
  const rightW = split ? width - leftW - gap * 2 : width
  let loss = rows.filter(r => !plan.rows.includes(r)).reduce((sum, r) => sum + r.keep, 0)

  const head = hasName(part) ? titlePart({ ...input, width: leftW }, plan) : { block: EMPTY, loss: 0 }
  loss += head.loss

  const rowBlocks = !hasRows(part)
    ? []
    : plan.rows.map(row => {
          const bold = !!row.bold
          const lines = row.lines ?? 1
          const rowW = rowsBeside ? rightW : leftW
          const base = Math.max(MIN_PT, 5.5 * s)
          const floor = Math.max(MIN_PT, base * 0.7)
          // A row that may wrap keeps its size before shrinking; a one-line row shrinks to fit.
          let pt = lines > 1 ? base : shrink(row.text, base, rowW, bold)
          let wrapped = wrapText(row.text, rowW * DOT_PT, pt, bold, lines)
          while (wrapped.hidden && pt > floor) {
            pt = Math.max(floor, pt - 0.5)
            wrapped = wrapText(row.text, rowW * DOT_PT, pt, bold, lines)
          }
          if (wrapped.hidden) loss += lines > 1 ? 20 : 2
          return textBlock(wrapped.lines, pt, bold)
        })

  const badges = hasPrice(part) ? badgeBlock(content.warnings ?? [], rightW, s) : EMPTY
  const price =
    hasPrice(part) && content.price ? priceBlock(content.price, rightW, s, plan.inlinePrice, plan.exGst) : EMPTY
  if (hasPrice(part) && content.price && !plan.exGst) loss += 1

  const top = stack(rowsBeside ? [head.block] : [head.block, stack(rowBlocks)], gap)
  const bottom = rowsBeside ? stack(rowBlocks) : stack([badges, price], gap)
  const overflows = (bottom.width ?? 0) > rightW + 0.5 || (top.width ?? 0) > leftW + 0.5
  const height = overflows
    ? Infinity
    : split
      ? Math.max(top.height, bottom.height)
      : top.height + bottom.height + (top.height && bottom.height ? gap : 0)

  return {
    loss,
    height,
    width,
    draw: (x, y, h) => [
      ...top.draw(x, y),
      ...bottom.draw(split ? x + width - rightW : x, rowsBeside ? y : y + h - bottom.height),
    ],
  }
}

/** Drops detail step by step until the text fits the region; null when even the bare name does not. */
function fit(input: FitInput, height: number): Fitted | null {
  const { content, part } = input
  const wide = part === 'all' && height > 0 && input.width > height * 3.2
  const priced = !!content.price || !!content.warnings?.length
  const first = degrade(input, height, wide && priced)
  if (!wide || priced || !input.rows.length || first?.loss === 0) return first
  const beside = degrade(input, height, true)
  return beside && (!first || beside.loss < first.loss) ? beside : first
}

function degrade(input: FitInput, height: number, split: boolean): Fitted | null {
  const { content, part } = input
  const plan: Plan = {
    titleLines: input.titleLines,
    subLines: 2,
    inlinePrice: false,
    exGst: true,
    rows: hasRows(part) ? input.rows : [],
  }
  if (!hasRows(part)) input = { ...input, rows: [] }
  for (;;) {
    const result = compose(input, plan, split)
    if (result.height <= height) return result
    const hasMrp = !!content.price?.mrp && content.price.mrp > content.price.price
    const weakest = [...plan.rows].sort((a, b) => a.keep - b.keep)[0]
    const name = hasName(part)
    if (hasPrice(part) && hasMrp && !plan.inlinePrice) plan.inlinePrice = true
    else if (name && plan.subLines > 1) plan.subLines = 1
    else if (hasPrice(part) && content.price && plan.exGst) plan.exGst = false
    else if (name && plan.titleLines > 2) plan.titleLines--
    else if (weakest && weakest.keep < 6) plan.rows = plan.rows.filter(r => r !== weakest)
    else if (name && plan.titleLines > 1) plan.titleLines = 1
    else if (weakest) plan.rows = plan.rows.filter(r => r !== weakest)
    else if (name && plan.subLines) plan.subLines = 0
    else return null
  }
}

// ── Page arrangement ────────────────────────────────────────────────────────

interface Frame {
  width: number
  height: number
  pad: number
  gap: number
  hrPt: number
  hrLine: number
  minBar: number
  maxScale: number
  titleLines: number
}

/**
 * side: QR top right; column: QR full height right; header: name on top, QR beside the details;
 * band: name and details on top, QR beside the price; plain: no QR.
 */
type Arrangement = 'side' | 'column' | 'header' | 'band' | 'plain'

interface Candidate {
  score: number
  /** Text size kept less detail lost. */
  fitted: number
  ops: LabelOp[]
  barcode: LabelLayout['barcode']
  qr: LabelLayout['qr']
}

const quietOf = (m: number) => 4 * m

function barModules(widths: number[]) {
  return widths.reduce((a, b) => a + b, 0)
}

/** Widest whole-dot module that keeps the bars inside the margins and 10 modules of quiet each side. */
export function barModuleDots(modules: number, span: number, pad: number): number {
  const x = Math.min(MAX_X, Math.floor((span - 2 * pad) / modules), Math.floor(span / (modules + 20)))
  // Under two dots (0.25 mm) a thermal head's bars and spaces run together.
  return x >= 2 ? x : 0
}

function barOps(widths: number[], x: number, y: number, moduleDots: number, h: number): LabelOp[] {
  const ops: LabelOp[] = []
  let at = x
  widths.forEach((w, i) => {
    if (i % 2 === 0) ops.push({ type: 'rect', x: at, y, w: w * moduleDots, h })
    at += w * moduleDots
  })
  return ops
}

function qrOps(qr: QrMatrix, x: number, y: number, m: number): LabelOp[] {
  const ops: LabelOp[] = []
  for (let row = 0; row < qr.modules; row++) {
    for (let col = 0; col < qr.modules; col++) {
      if (!qr.dark(col, row)) continue
      let run = 1
      while (col + run < qr.modules && qr.dark(col + run, row)) run++
      ops.push({ type: 'rect', x: x + col * m, y: y + row * m, w: run * m, h: m })
      col += run
    }
  }
  return ops
}

interface Attempt {
  frame: Frame
  content: LabelContent
  arrangement: Arrangement
  bars: number[] | null
  matrix: QrMatrix | null
  qrValue: string
  m: number
  barHeight: number
}

function attempt(a: Attempt): Candidate | null {
  const { frame: f, content, arrangement, bars, matrix, m, barHeight } = a
  const { width: W, height: H, pad: P, gap: G } = f
  const symbol = matrix ? matrix.modules * m : 0
  const quiet = quietOf(m)
  const edge = Math.max(P, quiet)
  const qrX = W - edge - symbol
  const textRight = matrix ? qrX - quiet : W - P
  const stacked = arrangement === 'header' || arrangement === 'band'
  const textW = (stacked || arrangement === 'plain' ? W - P : textRight) - P
  if (matrix && (stacked ? textRight - P : textW) < W * 0.34) return null

  // Beside a full-height QR, the bars' own quiet zone (20 dots at least) must cover the rest of the QR's.
  const span = arrangement === 'column' ? qrX - Math.max(0, quiet - 20) : W
  const modules = bars ? barModules(bars) : 0
  const x = bars ? barModuleDots(modules, span, P) : 0
  const blockH = x ? barHeight + f.hrLine : 0
  const barTop = H - P - blockH
  const floor = x ? barTop - G : H - P
  const rows = content.rows.filter(r => !x || r.repeats !== content.barcode)

  if (arrangement === 'column' && matrix && symbol + 2 * edge > H) return null
  // The lowest dot row the QR and its quiet zone may use.
  const qrFloor = x ? barTop : H - Math.max(0, P - quiet)
  if (arrangement === 'side' && matrix && edge + symbol + quiet > qrFloor) return null

  let best: { s: number; head: Fitted | null; body: Fitted; bodyTop: number; value: number } | null = null
  for (let s = f.maxScale; s >= MIN_SCALE - 0.001; s -= Math.max(0.04, s * 0.045)) {
    const input = { content, rows, scale: s, titleLines: f.titleLines }
    let head: Fitted | null = null
    let bodyTop = P
    if (stacked) {
      const part: Part = arrangement === 'header' ? 'header' : 'top'
      // The header must also leave the QR and its quiet zone room below.
      const share = Math.round((floor - P) * (part === 'top' ? 0.7 : 0.55))
      const underQr = matrix ? qrFloor - quiet - symbol - Math.max(0, quiet - G) - G - P : share
      head = fit({ ...input, width: W - 2 * P, part }, Math.min(share, underQr))
      if (!head) continue
      bodyTop = P + head.height + G
      if (matrix && bodyTop + Math.max(0, quiet - G) + symbol + quiet > qrFloor) continue
    }
    const body = fit(
      {
        ...input,
        width: stacked ? textRight - P : textW,
        part: arrangement === 'header' ? 'body' : arrangement === 'band' ? 'foot' : 'all',
      },
      floor - bodyTop
    )
    if (!body) continue
    const loss = body.loss + (head?.loss ?? 0)
    const value = s * 60 - loss * 12
    if (!best || value > best.value) best = { s, head, body, bodyTop, value }
    if (loss === 0) break
  }
  if (!best) return null

  const { head, body, bodyTop } = best
  const qrMin = stacked ? bodyTop + Math.max(0, quiet - G) : edge
  const qrBottomLimit = arrangement === 'column' ? H - edge : qrFloor - quiet
  const qrY =
    arrangement === 'column'
      ? Math.round((H - symbol) / 2)
      : stacked
        ? clamp(Math.round((qrMin + qrBottomLimit - symbol) / 2), qrMin, qrBottomLimit - symbol)
        : edge

  // Room the text did not need goes to the bars.
  let hb = barHeight
  if (x) {
    const spare = floor - bodyTop - body.height
    const underQr = matrix && arrangement !== 'column' ? barTop - (qrY + symbol + quiet) : spare
    hb += Math.max(0, Math.min(spare, underQr, Math.round(H * 0.36) - barHeight))
  }
  const top = H - P - f.hrLine - hb

  const ops: LabelOp[] = []
  if (head) ops.push(...head.draw(P, P, head.height))
  ops.push(...body.draw(P, bodyTop, (x ? top - G : H - P) - bodyTop))
  let barcode: LabelLayout['barcode'] = null
  if (x && bars) {
    const barsW = modules * x
    const left = Math.floor((span - barsW) / 2)
    ops.push(...barOps(bars, left, top, x, hb))
    const pt = shrink(content.barcode, f.hrPt, span - 2 * P, false, 4.5)
    const text = ellipsize(content.barcode, (span - 2 * P) * DOT_PT, pt, false)
    const tw = widthOf(text, pt)
    ops.push({ type: 'text', x: left + (barsW - tw) / 2, y: top + hb + Math.round(em(pt) * 0.86), w: tw, sizePt: pt, text })
    barcode = { value: content.barcode, x: left, y: top, widthDots: barsW, moduleDots: x, heightDots: hb, quietDots: left }
  }
  if (matrix) ops.push(...qrOps(matrix, qrX, qrY, m))

  const score =
    best.value +
    (x ? 1000 + Math.min(x, 3) * 20 + (hb / H) * 160 : 0) +
    // Three-dot modules are worth text when the QR is the only code and the text keeps a usable column.
    (matrix ? Math.min(m, 3) * 20 + (!x && m >= 3 && textRight - P >= W * 0.45 ? 60 : 0) + (symbol / Math.min(W, H)) * (content.display ? 150 : 45) : 0)

  return {
    score,
    fitted: best.value,
    ops,
    barcode,
    qr: matrix
      ? { value: a.qrValue, x: qrX, y: qrY, version: matrix.version, ecc: matrix.ecc, moduleDots: m, sizeDots: symbol, quietDots: quiet }
      : null,
  }
}

function padDots(widthMm: number, heightMm: number, padMm?: number): number {
  const shortMm = Math.min(widthMm, heightMm)
  return dots(padMm ?? (shortMm < 25 ? 1.5 : shortMm < 60 ? 2 : 3))
}

/** Whether `value` can print as a scannable barcode across a label this size. */
export function barcodeFits(value: string, widthMm: number, heightMm: number, padMm?: number): boolean {
  const bars = code128Widths(value)
  return !!bars && barModuleDots(barModules(bars), Math.floor(widthMm / DOT_MM), padDots(widthMm, heightMm, padMm)) > 0
}

/** Smallest and average type size, so a bigger QR cannot quietly shrink a line. */
function typeSizes(ops: LabelOp[]) {
  const texts = ops.flatMap(op => (op.type === 'text' && op.text ? [{ pt: op.sizePt, n: op.text.length }] : []))
  const chars = texts.reduce((sum, t) => sum + t.n, 0)
  return { min: Math.min(...texts.map(t => t.pt)), mean: texts.reduce((sum, t) => sum + t.pt * t.n, 0) / (chars || 1) }
}

/** Whether `next` fills more of the label with its QR while the text and bars stay as good to scan and read. */
function growsQr(next: Candidate, base: Candidate): boolean {
  if (!next.qr || !base.qr || next.qr.sizeDots <= base.qr.sizeDots || next.fitted < base.fitted) return false
  if ((next.barcode?.moduleDots ?? 0) < (base.barcode?.moduleDots ?? 0)) return false
  if ((next.barcode?.heightDots ?? 0) < Math.min(base.barcode?.heightDots ?? 0, dots(ROOMY_BAR_MM))) return false
  const a = typeSizes(next.ops)
  const b = typeSizes(base.ops)
  return a.min >= b.min - 0.01 && a.mean >= b.mean - 0.01
}

export function layoutLabel(
  content: LabelContent,
  widthMm: number,
  heightMm: number,
  opts: { padMm?: number } = {}
): LabelLayout {
  const width = Math.floor(widthMm / DOT_MM)
  const height = Math.floor(heightMm / DOT_MM)
  const shortMm = Math.min(widthMm, heightMm)
  const pad = padDots(widthMm, heightMm, opts.padMm)
  const hrPt = clamp(height / 42, MIN_PT, 11)
  const frame: Frame = {
    width,
    height,
    pad,
    gap: dots(shortMm < 25 ? 0.75 : 1),
    hrPt,
    hrLine: Math.round(em(hrPt) * 1.05),
    minBar: Math.max(dots(5), Math.round(height * 0.12)),
    maxScale: clamp(Math.sqrt((widthMm * heightMm) / 1500) * 1.6, 1.15, 3),
    titleLines: content.display ? 1 : heightMm >= widthMm * 0.7 ? 5 : 3,
  }

  const codes = content.codes ?? 'both'
  const bars = codes === 'qr' ? null : code128Widths(content.barcode)
  const wantBarcode = codes !== 'qr' && !!content.barcode
  const notes: LabelNote[] = []
  let withQr = codes !== 'barcode'
  let qrValue = content.qr
  if (codes === 'barcode' && (!bars || !barModuleDots(barModules(bars), width, pad))) {
    withQr = true
    qrValue = content.barcode
    notes.push('barcode-replaced')
  }

  const matrices = withQr
    ? (['M', 'L'] as const).map(ecc => qrMatrix(qrValue, ecc)).filter((q): q is QrMatrix => !!q)
    : []
  const wantBarHeight = clamp(Math.round(height * 0.26), frame.minBar, dots(18))
  const barHeights = bars ? [...new Set([wantBarHeight, frame.minBar])] : [0]
  const arrangements: Arrangement[] = matrices.length ? ['side', 'column', 'header', 'band'] : ['plain']

  let best: Candidate | null = null
  const candidates: Candidate[] = []
  const consider = (a: Omit<Attempt, 'frame' | 'content' | 'bars' | 'qrValue'>) => {
    const c = attempt({ ...a, frame, content, bars, qrValue })
    if (!c) return
    candidates.push(c)
    if (!best || c.score > best.score) best = c
  }
  for (const arrangement of arrangements) {
    for (const barHeight of barHeights) {
      if (!matrices.length) consider({ arrangement, barHeight, matrix: null, m: 0 })
      for (const matrix of matrices) {
        const room = Math.floor(Math.min(height, width * 0.55) / (matrix.modules + 8 - 1))
        for (let m = Math.min(MAX_QR_MODULE, room); m >= 2; m--) {
          consider({ arrangement, barHeight, matrix, m })
        }
      }
    }
  }
  // Never a blank label: if no text fits at all, print the code on its own.
  if (!best && matrices[0]) {
    const bare = { title: '', rows: [], barcode: content.barcode, qr: qrValue }
    for (let m = MAX_QR_MODULE; m >= 1 && !best; m--) {
      best = attempt({ frame, content: bare, bars: null, qrValue, arrangement: 'side', barHeight: 0, matrix: matrices[0], m })
    }
  }
  // `consider` assigns inside a closure, which TypeScript does not track.
  const top = best as Candidate | null
  // Space the text leaves blank goes to the QR.
  const grown = top
    ? candidates.filter(c => growsQr(c, top)).sort((a, b) => b.qr!.sizeDots - a.qr!.sizeDots || b.score - a.score)[0]
    : undefined
  const chosen = grown ?? top

  if (wantBarcode && !chosen?.barcode && !notes.includes('barcode-replaced')) notes.push('barcode-omitted')

  return {
    width,
    height,
    ops: chosen?.ops ?? [],
    notes,
    barcode: chosen?.barcode ?? null,
    qr: chosen?.qr ?? null,
  }
}
