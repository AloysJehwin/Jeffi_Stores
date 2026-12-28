import type { ResultSeries, WidgetResult } from '@/lib/dashboards/types'

// A card as a file: its answer as a table (CSV) or the card as it stands as a picture (PNG).

/** Text a spreadsheet would read as a formula starts with a quote. */
const cell = (v: string) => {
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const num = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '' : String(v))

/** A row per step or part, a column per value (and its comparison); a card of totals is a row per value. */
export function resultCsv(r: WidgetResult, name: (s: ResultSeries) => string, words: { name: string; value: string; comparison: (name: string) => string }): string {
  const compared = r.series.some((s) => s.compareTotal != null || s.compareValues?.some((v) => v != null))
  const rows: string[][] = []
  if (r.kind === 'total') {
    rows.push([words.name, words.value, ...(compared ? [words.comparison(words.value)] : [])])
    for (const s of r.series) rows.push([cell(name(s)), num(s.total), ...(compared ? [num(s.compareTotal)] : [])])
  } else {
    rows.push(['', ...r.series.map((s) => cell(name(s))), ...(compared ? r.series.map((s) => cell(words.comparison(name(s)))) : [])])
    r.labels.forEach((label, i) => rows.push([cell(r.names?.[label] ?? label), ...r.series.map((s) => num(s.values[i])), ...(compared ? r.series.map((s) => num(s.compareValues?.[i])) : [])]))
  }
  return rows.map((row) => row.join(',')).join('\r\n') + '\r\n'
}

/** Every element's computed style written on its copy, so the copy draws the same outside the page. */
function inline(from: Element, to: Element) {
  const cs = getComputedStyle(from)
  let style = ''
  for (let i = 0; i < cs.length; i++) style += `${cs[i]}:${cs.getPropertyValue(cs[i])};`
  to.setAttribute('style', style)
  for (let i = 0; i < from.children.length; i++) inline(from.children[i], to.children[i])
}

/** The element drawn as a PNG at twice its size; null where the browser can't (a picture from elsewhere in it). */
export async function elementPng(el: HTMLElement): Promise<Blob | null> {
  const { width, height } = el.getBoundingClientRect()
  const w = Math.ceil(width)
  const h = Math.ceil(height)
  if (!w || !h) return null
  const copy = el.cloneNode(true) as HTMLElement
  inline(el, copy)
  copy.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%">${new XMLSerializer().serializeToString(copy)}</foreignObject></svg>`
  try {
    const img = new Image()
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = w * 2
    canvas.height = h * 2
    const g = canvas.getContext('2d')
    if (!g) return null
    g.scale(2, 2)
    const bg = getComputedStyle(document.body).backgroundColor
    g.fillStyle = !bg || bg === 'transparent' || /^rgba\(.*,\s*0\)$/.test(bg) ? '#fff' : bg
    g.fillRect(0, 0, w, h)
    g.drawImage(img, 0, 0)
    return await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'))
  } catch {
    return null
  }
}

const asBlob = (data: Blob | string, type: string) => (typeof data === 'string' ? new Blob(['\uFEFF', data], { type }) : data)

/** A touch screen hands the file to the phone's own share sheet (keep it in Files, send it…); a computer, or a phone
 * that can't share files, downloads it. Putting the sheet away keeps nothing and downloads nothing. */
export async function deliver(data: Blob | string, file: string, type = 'text/csv;charset=utf-8'): Promise<void> {
  const blob = asBlob(data, type)
  const nav = typeof navigator === 'undefined' ? undefined : navigator
  if (nav?.share && nav.canShare && window.matchMedia?.('(pointer: coarse)').matches) {
    const shared = new File([blob], file, { type: blob.type || type })
    if (nav.canShare({ files: [shared] })) {
      try {
        await nav.share({ files: [shared], title: file })
        return
      } catch (e) {
        if ((e as { name?: string } | null)?.name === 'AbortError') return
      }
    }
  }
  saveFile(blob, file, type)
}

export function saveFile(data: Blob | string, file: string, type = 'text/csv;charset=utf-8') {
  const blob = asBlob(data, type)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = file
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

/** A file name from a card's name and dates. */
export const fileName = (name: string, from: string | undefined, to: string | undefined, ext: string) =>
  `${(name.normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'card').slice(0, 60)}${from ? `-${from}` : ''}${to && to !== from ? `-${to}` : ''}.${ext}`
