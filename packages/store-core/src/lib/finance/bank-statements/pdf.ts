import path from 'node:path'
import { createRequire } from 'node:module'
import { MAX_PDF_PAGES, StatementError } from './cells'
import type { Line, Word } from './positioned'

// A statement PDF's text layer as lines of positioned words. Same pdfjs build as lib/admin-agent/pdf.ts:
// two copies in one process break each other's fake worker. Nothing here logs the file or the password.

// pdfjs 6 calls Promise.withResolvers, which Node 20 lacks.
function ensureWithResolvers() {
  const P = Promise as PromiseConstructor & { withResolvers?: unknown }
  if (typeof P.withResolvers === 'function') return
  P.withResolvers = function <T>() {
    let resolve!: (value: T | PromiseLike<T>) => void
    let reject!: (reason?: unknown) => void
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
    return { promise, resolve, reject }
  }
}

interface Item { str: string; x: number; y: number; w: number; h: number }

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? s[Math.floor(s.length / 2)] : 0
}

function toLine(items: Item[], page: number): Line {
  items.sort((p, q) => p.x - q.x)
  const h = median(items.map(i => i.h)) || 8
  const runs: { x0: number; x1: number; text: string }[] = []
  for (const it of items) {
    const last = runs[runs.length - 1]
    const x1 = it.x + it.w
    // Pieces of one word (glyph-by-glyph output) touch; separate words and columns don't.
    if (last && it.x - last.x1 < h * 0.12) { last.text += it.str; last.x1 = Math.max(last.x1, x1) }
    else runs.push({ x0: it.x, x1, text: it.str })
  }
  const words: Word[] = []
  for (const r of runs) {
    // Word positions inside one string are estimated: a space is about half as wide as an average letter.
    const at = [0]
    for (const ch of r.text) at.push(at[at.length - 1] + (ch === ' ' ? 0.5 : 1))
    const per = (r.x1 - r.x0) / Math.max(1, at[at.length - 1])
    for (const m of r.text.matchAll(/\S+/g)) words.push({ x0: r.x0 + at[m.index!] * per, x1: r.x0 + at[m.index! + m[0].length] * per, text: m[0] })
  }
  return { y: items[0].y, h, page, words }
}

function groupLines(items: Item[], page: number): Line[] {
  items.sort((p, q) => p.y - q.y || p.x - q.x)
  const rows: Item[][] = []
  for (const it of items) {
    const row = rows[rows.length - 1]
    if (row && Math.abs(it.y - row[0].y) <= Math.max(1.2, Math.min(it.h, row[0].h) * 0.35)) row.push(it)
    else rows.push([it])
  }
  return rows.map(r => toLine(r, page)).filter(l => l.words.length)
}

export async function pdfLines(bytes: Uint8Array, password?: string): Promise<Line[]> {
  ensureWithResolvers()
  let pdfjs: typeof import('pdfjs-dist/legacy/build/pdf.mjs')
  try {
    pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  } catch {
    throw new StatementError('unreadable', 'PDF reading is not available here')
  }
  const root = path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    password: password || undefined,
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
    standardFontDataUrl: path.join(root, 'standard_fonts') + path.sep,
    cMapUrl: path.join(root, 'cmaps') + path.sep,
    cMapPacked: true,
  })
  try {
    let doc: Awaited<typeof task.promise>
    try {
      doc = await task.promise
    } catch (e) {
      const err = e as { name?: string; code?: number }
      if (err?.name === 'PasswordException') {
        throw new StatementError(err.code === pdfjs.PasswordResponses.INCORRECT_PASSWORD ? 'wrong_password' : 'password_required')
      }
      throw new StatementError('unreadable', 'The PDF could not be opened')
    }
    if (doc.numPages > MAX_PDF_PAGES) throw new StatementError('unreadable', `The PDF has more than ${MAX_PDF_PAGES} pages`)
    const lines: Line[] = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const top = page.view[3]
      const content = await page.getTextContent()
      const items: Item[] = []
      for (const it of content.items) {
        if (!('str' in it) || !it.str || !it.str.trim()) continue
        const [a, b, c, d, e, f] = it.transform as number[]
        // Rotated text is a watermark or a side note, not part of the table.
        if (Math.abs(b) > Math.abs(a) * 0.2 || Math.abs(c) > Math.abs(d) * 0.2) continue
        const h = Math.hypot(c, d) || it.height || 8
        items.push({ str: it.str, x: e, y: top - f, w: it.width || h * 0.5 * it.str.length, h })
      }
      lines.push(...groupLines(items, n - 1))
      page.cleanup()
    }
    if (lines.reduce((n, l) => n + l.words.length, 0) < 10) {
      throw new StatementError('unreadable', 'The PDF has no text layer (a scan); download the statement again from net banking')
    }
    return lines
  } finally {
    await task.destroy().catch(() => undefined)
  }
}
