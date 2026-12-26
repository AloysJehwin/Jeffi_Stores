// Right-to-left papers. pdfkit joins Arabic letters but lays every line out from the left. Here the words of a line are
// put in reading order, and a mirrored page sits under the renderer, which goes on drawing as if it read left to right.
//
// It is the part of the Unicode bidirectional rules a paper's short texts need: Arabic words run from right to left; a
// number, amount, code or Latin name between them stays one piece, read left to right.

const RANGE = '\\u0590-\\u08ff\\ufb1d-\\ufdff\\ufe70-\\ufefc'
const DIGITS = '\\u0660-\\u066c\\u06f0-\\u06f9'
const RTL = `(?![${DIGITS}])[${RANGE}]`
const LTR = `(?!${RTL})[\\p{L}\\p{N}]`
const OTHER = `(?!${RTL})[^\\n]`
// "INV/9", "+49 151 23", "-€42.00", "€ 42.00", "10%", "3 × 42.00 EUR"
const LTR_RUN = `[+\\-\\u2212#@]?(?:\\p{Sc}[ \\u00a0]?)?${LTR}(?:(?:${OTHER})*(?:${LTR}|[%+°\\p{Sc}]))?`

const hasRtl = new RegExp(RTL, 'u')
const FIRST_LETTER = new RegExp(`(${RTL})|\\p{L}`, 'u')
const TOKENS = new RegExp(`(${LTR_RUN})|((?:${RTL}|[\\u200c\\u200d])+)|(\\s+)|([^])`, 'gu')
// From the first right-to-left letter to the last one (or a number after it) without a Latin letter between them.
const PHRASE = new RegExp(`${RTL}(?:(?:(?!\\p{L})[^]|${RTL})*(?:${RTL}|\\p{N}))?`, 'gu')
// Marks that steer the browser's layout: this one goes by the words, and a font prints them as boxes.
const CONTROLS = /[\u200b\u200e\u200f\u061c\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g

const OPEN = '([{«‹'
const CLOSE = ')]}»›'
const FLIP: Record<string, string> = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«', '‹': '›', '›': '‹' }

interface Piece {
  text: string
  /** As in the bidirectional rules: 1 runs from right to left, 0 and 2 from left to right. */
  level: 0 | 1 | 2
}

export interface PlacedLine {
  pieces: { text: string; x: number }[]
  width: number
}

export const isRtlText = (text: string): boolean => hasRtl.test(text)

const words = (text: string, level: 0 | 2): Piece[] => text.split(/(\s+)/).filter(Boolean).map(t => ({ text: t, level }))

function rightToLeftPieces(text: string): Piece[] {
  const out: Piece[] = []
  for (const [, run, word, space, mark] of text.matchAll(TOKENS)) {
    if (run) out.push(...words(run, 2))
    else out.push({ text: word ?? space ?? FLIP[mark] ?? mark, level: 1 })
  }
  return out
}

function piecesOf(text: string, rtl: boolean): Piece[] {
  if (rtl) return rightToLeftPieces(text)
  const out: Piece[] = []
  let at = 0
  for (const phrase of text.matchAll(PHRASE)) {
    let from = phrase.index!
    let to = from + phrase[0].length
    // Both brackets of a pair belong to the phrase: "الطابق (7)", "(الطابق) 7".
    const open = [...phrase[0]].reduce((n, c) => n + (OPEN.includes(c) ? 1 : CLOSE.includes(c) ? -1 : 0), 0)
    if (open > 0 && text[to] && CLOSE.includes(text[to])) to++
    if (open < 0 && from > at && OPEN.includes(text[from - 1])) from--
    out.push(...words(text.slice(at, from), 0), ...rightToLeftPieces(text.slice(from, to)))
    at = to
  }
  return [...out, ...words(text.slice(at), 0)]
}

const blank = (piece: Piece) => !piece.text.trim()

/** Fills lines word by word; a word wider than the line is cut. */
function breakLines(pieces: Piece[], max: number, width: (text: string) => number): Piece[][] {
  const lines: Piece[][] = [[]]
  let used = 0
  const push = (piece: Piece) => {
    lines[lines.length - 1].push(piece)
    used += width(piece.text)
  }
  const next = () => {
    lines.push([])
    used = 0
  }
  for (let i = 0; i < pieces.length; ) {
    if (blank(pieces[i])) {
      push(pieces[i++])
      continue
    }
    let end = i
    while (end < pieces.length && !blank(pieces[end])) end++
    const word = pieces.slice(i, end)
    const wide = word.reduce((sum, piece) => sum + width(piece.text), 0)
    if (used && used + wide > max + 0.01) next()
    for (const piece of word) {
      if (used + width(piece.text) <= max + 0.01) push(piece)
      else {
        for (const char of piece.text) {
          if (used && used + width(char) > max + 0.01) next()
          const line = lines[lines.length - 1]
          const last = line[line.length - 1]
          if (last && last.level === piece.level && used && !blank(last)) {
            used -= width(last.text)
            last.text += char
            used += width(last.text)
          } else push({ text: char, level: piece.level })
        }
      }
    }
    i = end
  }
  return lines
}

function inVisualOrder(line: Piece[]): Piece[] {
  let out = [...line]
  while (out.length && blank(out[out.length - 1])) out.pop()
  while (out.length && blank(out[0])) out.shift()
  for (const level of [2, 1]) {
    const next: Piece[] = []
    for (let i = 0; i < out.length; ) {
      let end = i
      while (end < out.length && out[end].level >= level) end++
      if (end === i) next.push(out[i++])
      else {
        next.push(...out.slice(i, end).reverse())
        i = end
      }
    }
    out = next
  }
  return out
}

/** The lines of a text, each with its pieces from left to right. `rtl`: the paragraph itself reads right to left. */
export function placeLines(text: string, rtl: boolean, max: number | null, width: (text: string) => number): PlacedLine[] {
  const pieces = piecesOf(text, rtl)
  return (max === null ? [pieces] : breakLines(pieces, max, width)).map(line => {
    let x = 0
    const placed = inVisualOrder(line).map(piece => {
      const at = { text: piece.text, x }
      x += width(piece.text)
      return at
    })
    return { pieces: placed.filter(p => p.text.trim()), width: x }
  })
}

type Draw = (...args: any[]) => any

const SWAP: Record<string, string> = { left: 'right', right: 'left' }

/**
 * Lays out a pdfkit document's right-to-left texts, and with `mirrored` turns the whole page: every x counts from the
 * right edge, "left" is the side a line starts on. Shapes, lines, pictures and texts placed by x and y turn; inside a
 * translate or rotate (a stamp across the page) nothing does. Goes on top of `applyScriptFonts`, which picks the font of each piece.
 */
export function rightToLeft(doc: object, mirrored: boolean): void {
  const d = doc as Record<string, any>
  const own = (name: string): Draw => d[name].bind(doc)
  const text = own('text')
  const widthOf = own('widthOfString')
  const heightOf = own('heightOfString')
  // pdfkit calls its own moveTo, rect and save while it draws a text.
  let drawing = false
  let turned = false
  const pageWidth = () => d.page.width as number
  const flipped = () => mirrored && !turned
  const clean = (value: unknown) => (typeof value === 'string' ? value.replace(CONTROLS, '') : String(value ?? ''))
  const inner = (...args: unknown[]) => {
    const was = drawing
    drawing = true
    try {
      return text(...args)
    } finally {
      drawing = was
    }
  }

  const layout = (value: string, max: number | null) =>
    value.split('\n').flatMap(line => {
      const first = line.match(FIRST_LETTER)
      return placeLines(line, mirrored && (!first || !!first[1]), max, t => widthOf(t))
    })
  // Arabic letters reach lower than Latin ones: lines that hold some stand further apart.
  const pitch = (gap: unknown) => Math.max(d.currentLineHeight(true), 1.4 * (d._fontSize ?? 12)) + (Number(gap) || 0)
  const room = (x: number, options: Record<string, any>): number | null =>
    options.lineBreak === false ? null : (options.width ?? pageWidth() - x - (d.page.margins?.right ?? 0))

  d.widthOfString = (value: unknown, ...rest: unknown[]) => {
    const words = clean(value)
    if (!hasRtl.test(words)) return widthOf(mirrored ? words : value, ...rest)
    return Math.max(...layout(words, null).map(line => line.width))
  }

  d.heightOfString = (value: unknown, options: Record<string, any> = {}) => {
    const words = clean(value)
    if (!hasRtl.test(words)) return heightOf(mirrored ? words : value, options)
    return layout(words, room(d.x, options)).length * pitch(options.lineGap)
  }

  d.text = (value: unknown, x?: any, y?: any, opts?: any) => {
    const placed = typeof x === 'number'
    const options: Record<string, any> = (placed ? opts : x && typeof x === 'object' ? x : opts) ?? {}
    const words = clean(value)
    const latin = !hasRtl.test(words)
    if (drawing || options.continued || (latin && (!flipped() || !placed))) return inner(mirrored ? words : value, x, y, opts)

    const left: number = placed ? x : d.x
    const top: number = typeof y === 'number' ? y : d.y
    const max = room(left, options)
    if (latin) {
      const box = options.width ?? max ?? widthOf(words)
      return inner(words, pageWidth() - left - box, top, { ...options, width: box, align: SWAP[options.align ?? 'left'] ?? options.align })
    }

    const lines = layout(words, max)
    const box = options.width ?? max ?? Math.max(...lines.map(line => line.width))
    const start = flipped() ? pageWidth() - left - box : left
    const toRight = flipped() ? options.align !== 'right' : options.align === 'right'
    const step = pitch(options.lineGap)
    // One baseline for every piece, the one a Latin text at the same y has.
    const base = top + ((d._font?.ascender ?? 750) / 1000) * (d._fontSize ?? 12)
    lines.forEach((line, i) => {
      const from = start + (options.align === 'center' ? (box - line.width) / 2 : toRight ? box - line.width : 0)
      for (const piece of line.pieces) inner(piece.text, from + piece.x, base + i * step, { lineBreak: false, baseline: 'alphabetic' })
      if (options.link) d.link(from, top + i * step, line.width, step, options.link)
    })
    d.x = left
    d.y = top + lines.length * step
    return doc
  }

  if (!mirrored) return
  const turn = (name: string, mirror: (args: any[]) => any[]) => {
    if (typeof d[name] !== 'function') return
    const original = own(name)
    d[name] = (...args: any[]) => original(...(flipped() && !drawing ? mirror(args) : args))
  }
  const box = ([x, y, w, ...rest]: any[]) => [pageWidth() - x - w, y, w, ...rest]
  const point = ([x, ...rest]: any[]) => [pageWidth() - x, ...rest]
  turn('rect', box)
  turn('roundedRect', box)
  turn('moveTo', point)
  turn('lineTo', point)
  turn('circle', point)
  turn('image', ([src, x, y, options]) => {
    const w = options?.width ?? options?.fit?.[0] ?? options?.cover?.[0]
    if (typeof x !== 'number' || !w) return [src, x, y, options]
    return [src, pageWidth() - x - w, y, { ...options, align: SWAP[options.align ?? 'left'] ?? options.align }]
  })

  const states: boolean[] = []
  const save = own('save')
  const restore = own('restore')
  d.save = () => {
    states.push(turned)
    return save()
  }
  d.restore = () => {
    turned = states.pop() ?? false
    return restore()
  }
  for (const name of ['translate', 'rotate', 'scale']) {
    if (typeof d[name] !== 'function') continue
    const original = own(name)
    d[name] = (...args: any[]) => {
      turned = true
      return original(...args)
    }
  }
}
