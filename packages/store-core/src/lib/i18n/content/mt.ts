// The free engine: the platform's own machine translation model behind the gateway. Markup and line breaks never
// reach the model: HTML, lists and paragraphs go as plain segments and are put back together here.
import type { Locale } from '@jeffi/i18n'
import type { FieldKind } from './registry'
import { acceptTranslation, type BatchResult, type TranslateItem } from './translate'

// One call's worth: the model runs on CPU, and the gateway caps a call.
const SEGMENTS_PER_CALL = 64
export const CHARS_PER_CALL = 6000
const KEEP_LIMIT = 50

const ENTITIES: [string, string][] = [['&nbsp;', ' '], ['&quot;', '"'], ['&#39;', "'"], ['&lt;', '<'], ['&gt;', '>'], ['&amp;', '&']]
const decode = (s: string) => ENTITIES.reduce((out, [from, to]) => out.split(from).join(to), s)
const encode = (s: string) => s.replace(/&(?!#?\w+;)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

type Slot = { lead: string; at: number; tail: string }
export type Piece = string | Slot

/** Pure: the text as fixed pieces and slots; each slot's words are pushed onto `segments`. */
export function cutSegments(text: string, kind: FieldKind, segments: string[]): Piece[] {
  // Odd parts are the separators (tags, or line breaks).
  return text.split(kind === 'html' ? /(<[^>]*>)/ : /(\n+)/).map((part, i) => {
    const core = part.trim()
    if (i % 2 || !/\p{L}/u.test(core)) return part
    const start = part.indexOf(core)
    const at = segments.push(kind === 'html' ? decode(core) : core) - 1
    return { lead: part.slice(0, start), at, tail: part.slice(start + core.length) }
  })
}

export function joinSegments(pieces: Piece[], kind: FieldKind, translated: readonly string[]): string {
  return pieces
    .map(p => {
      if (typeof p === 'string') return p
      const words = (translated[p.at] ?? '').replace(/\s*\n\s*/g, ' ').trim()
      return `${p.lead}${kind === 'html' ? encode(words) : words}${p.tail}`
    })
    .join('')
}

/** Pure: runs of segments that fit one call; a segment longer than the cap goes alone. */
export function chunkSegments(segments: readonly string[]): string[][] {
  const chunks: string[][] = []
  let chars = 0
  for (const segment of segments) {
    const last = chunks[chunks.length - 1]
    if (!last || last.length >= SEGMENTS_PER_CALL || chars + segment.length > CHARS_PER_CALL) {
      chunks.push([segment])
      chars = segment.length
    } else {
      last.push(segment)
      chars += segment.length
    }
  }
  return chunks
}

export async function translateFree(input: {
  source: Locale
  locale: Locale
  items: readonly TranslateItem[]
  glossary: readonly string[]
}): Promise<BatchResult> {
  const { aiTranslate } = await import('@/lib/shared/ai-client')
  const segments: string[] = []
  const cut = input.items.map(item => cutSegments(item.text, item.kind, segments))
  const translated: string[] = []
  let model = 'mt'
  for (const part of chunkSegments(segments)) {
    const keep = input.glossary.filter(term => part.some(s => s.includes(term))).slice(0, KEEP_LIMIT)
    const res = await aiTranslate({ source: input.source, target: input.locale, segments: part, ...(keep.length ? { keep } : {}) })
    translated.push(...res.translations)
    model = `mt/${res.model}`
  }
  const values: Record<string, string> = {}
  const rejected: string[] = []
  input.items.forEach((item, i) => {
    const value = joinSegments(cut[i], item.kind, translated)
    if (acceptTranslation(item.text, item.kind, value, { locale: input.locale, keep: input.glossary })) values[item.key] = value.trim()
    else rejected.push(item.key)
  })
  return { values, rejected, model: model.slice(0, 120), chargedInr: 0 }
}
