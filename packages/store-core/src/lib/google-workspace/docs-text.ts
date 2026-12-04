// Plain text <-> Google Docs. Our long-text fields are plain text, so lists and links are written the
// way a reader sees them ("• item", "1. item", "label (url)"); bold and other styling has no home.

export type DocRequest = Record<string, unknown>

const BULLET = /^\s*[•\-*]\s+(.*)$/
const NUMBER = /^\s*(\d{1,3})[.)]\s+(.*)$/
const URL_RE = /https?:\/\/[^\s<>()"]+[^\s<>()".,;:!?'\]]/g

/** The document body for `text`, and the batchUpdate requests that build it. */
export function textToDoc(text: string): { body: string; requests: DocRequest[] } {
  const lines: { text: string; list: 'bullet' | 'number' | null }[] = []
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const bullet = BULLET.exec(raw)
    const number = NUMBER.exec(raw)
    // "2024. A good year" is prose: a numbered list starts at 1 or continues one.
    if (bullet) lines.push({ text: bullet[1], list: 'bullet' })
    else if (number && (number[1] === '1' || lines[lines.length - 1]?.list === 'number')) lines.push({ text: number[2], list: 'number' })
    else lines.push({ text: raw, list: null })
  }
  const body = lines.map(l => l.text).join('\n')
  if (!body.trim()) return { body: '', requests: [] }

  const requests: DocRequest[] = [{ insertText: { location: { index: 1 }, text: body } }]
  // Docs indexes count UTF-16 units, as JS string lengths do; the body starts at 1.
  for (const m of body.matchAll(URL_RE)) {
    const start = 1 + m.index
    requests.push({ updateTextStyle: { range: { startIndex: start, endIndex: start + m[0].length }, textStyle: { link: { url: m[0] } }, fields: 'link' } })
  }
  let at = 1
  let group: { list: 'bullet' | 'number'; start: number; end: number } | null = null
  const flush = () => {
    if (group) {
      requests.push({
        createParagraphBullets: {
          range: { startIndex: group.start, endIndex: group.end },
          bulletPreset: group.list === 'bullet' ? 'BULLET_DISC_CIRCLE_SQUARE' : 'NUMBERED_DECIMAL_ALPHA_ROMAN',
        },
      })
    }
    group = null
  }
  for (const l of lines) {
    const end = at + l.text.length + 1
    if (!l.list) flush()
    else if (group && group.list === l.list) group.end = end
    else {
      flush()
      group = { list: l.list, start: at, end }
    }
    at = end
  }
  flush()
  return { body, requests }
}

interface TextRun {
  content?: string
  textStyle?: { link?: { url?: string } }
}
interface ParagraphElement {
  textRun?: TextRun
  richLink?: { richLinkProperties?: { title?: string; uri?: string } }
  person?: { personProperties?: { name?: string; email?: string } }
}
interface Paragraph {
  elements?: ParagraphElement[]
  paragraphStyle?: { namedStyleType?: string }
  bullet?: { listId?: string; nestingLevel?: number }
}
export interface StructuralElement {
  paragraph?: Paragraph
  table?: { tableRows?: { tableCells?: { content?: StructuralElement[] }[] }[] }
}
export interface GoogleDocument {
  title?: string
  body?: { content?: StructuralElement[] }
  lists?: Record<string, { listProperties?: { nestingLevels?: { glyphType?: string; startNumber?: number }[] } }>
}

const ORDERED = new Set(['DECIMAL', 'ZERO_DECIMAL', 'UPPER_ALPHA', 'ALPHA', 'UPPER_ROMAN', 'ROMAN'])

function inline(p: Paragraph): string {
  // Runs of one link are split by styling: join them before writing "label (url)".
  const parts: { text: string; url?: string }[] = []
  for (const e of p.elements ?? []) {
    let text = ''
    let url: string | undefined
    if (e.textRun) {
      text = e.textRun.content ?? ''
      url = e.textRun.textStyle?.link?.url
    } else if (e.richLink) {
      text = e.richLink.richLinkProperties?.title ?? ''
      url = e.richLink.richLinkProperties?.uri
    } else if (e.person) text = e.person.personProperties?.name || e.person.personProperties?.email || ''
    const last = parts[parts.length - 1]
    if (last && url && last.url === url) last.text += text
    else parts.push({ text, url })
  }
  return parts
    .map(({ text, url }) => {
      const clean = text.replace(/\n$/, '')
      const label = clean.trim()
      if (!url || !label || label === url || label === url.replace(/\/$/, '') || !/^(https?|mailto):/i.test(url)) return clean
      return `${clean.trimEnd()} (${url})${/\s$/.test(clean) ? ' ' : ''}`
    })
    .join('')
    .replace(/\u000b/g, '\n')
}

export function docToText(doc: GoogleDocument): string {
  const out: string[] = []
  const counters = new Map<string, number[]>()

  const paragraph = (p: Paragraph) => {
    const text = inline(p).replace(/[ \t]+$/g, '')
    if (p.bullet?.listId) {
      const level = p.bullet.nestingLevel ?? 0
      const spec = doc.lists?.[p.bullet.listId]?.listProperties?.nestingLevels?.[level]
      let mark = '•'
      if (spec?.glyphType && ORDERED.has(spec.glyphType)) {
        const seen = counters.get(p.bullet.listId) ?? []
        seen.length = level + 1
        seen[level] = (seen[level] ?? (spec.startNumber ?? 1) - 1) + 1
        counters.set(p.bullet.listId, seen)
        mark = `${seen[level]}.`
      }
      out.push(`${'  '.repeat(level)}${mark} ${text.trim()}`)
      return
    }
    if (/^(HEADING|TITLE|SUBTITLE)/.test(p.paragraphStyle?.namedStyleType ?? '') && text.trim()) out.push('', text.trim(), '')
    else out.push(text)
  }

  for (const el of doc.body?.content ?? []) {
    if (el.paragraph) paragraph(el.paragraph)
    for (const row of el.table?.tableRows ?? []) {
      out.push(
        (row.tableCells ?? [])
          .map(c => (c.content ?? []).map(x => (x.paragraph ? inline(x.paragraph).trim() : '')).filter(Boolean).join(' '))
          .join(' | ')
      )
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}
