// The AI engine: one gateway call translates a batch of strings into one language, billed to the store. Everything
// here but translateBatch is pure.
import { LOCALE_INFO, asLocale, type Locale } from '@jeffi/i18n'
import type { FieldKind, FieldPolicy } from './registry'
import { LOCALE_SCRIPT, scriptProblem } from './script'

export const TRANSLATION_FEATURE = 'content_translation'

export type TranslateItem = { key: string; text: string; kind: FieldKind }

// A batch's whole reply must fit one call. Measured on Claude Haiku, a source character takes about 1.2 reply tokens
// in Hindi, 1.6 in Malayalam, 2.3 in Tamil and Telugu and up to 2.9 in Kannada: at 6000 characters and an 8000 token
// cap most replies were cut off and the whole batch failed.
const MAX_BATCH_CHARS = 2000
const MAX_BATCH_ITEMS = 40
const REPLY_TOKENS_PER_CHAR = 3.5
const MAX_REPLY_TOKENS = 16000
// A reply that is cut off or unreadable is asked again in halves, this many times deep.
const MAX_SPLITS = 2

/** The reply token budget for this much source text. */
export function replyTokens(chars: number): number {
  return Math.min(MAX_REPLY_TOKENS, Math.ceil(chars * REPLY_TOKENS_PER_CHAR) + 300)
}

/** Greedy batches by size; one oversized item still goes alone. */
export function batchItems<T extends { text: string }>(items: readonly T[], maxChars = MAX_BATCH_CHARS, maxItems = MAX_BATCH_ITEMS): T[][] {
  const batches: T[][] = []
  let current: T[] = []
  let chars = 0
  for (const item of items) {
    if (current.length && (chars + item.text.length > maxChars || current.length >= maxItems)) {
      batches.push(current)
      current = []
      chars = 0
    }
    current.push(item)
    chars += item.text.length
  }
  if (current.length) batches.push(current)
  return batches
}

export function systemPrompt(input: {
  locale: Locale
  policy: Exclude<FieldPolicy, 'keep'>
  context: string
  glossary: readonly string[]
  html: boolean
  lines?: boolean
}): string {
  const locale = asLocale(input.locale)
  const language = LOCALE_INFO[locale].english
  const lines =
    input.policy === 'transliterate'
      ? [`Write each value of the JSON object in the ${language} script so it sounds the same. Do not translate its meaning.`]
      : [
          `Translate the values of the JSON object into ${language}. ${input.context}`,
          `Write ${language} in the ${LOCALE_SCRIPT[locale]} script, never in another language or script.`,
          `Write what a ${language} reader would naturally read: clear and short, using the common word where one exists.`,
        ]
  lines.push(
    'Keep exactly as written: brand names, model and part numbers, SKUs, codes, sizes and units of measure (mm, cm, kg, g, ml, L, V, W, inch, ") and anything inside {}.',
    'Keep every number as written, in Latin digits.'
  )
  if (input.glossary.length) lines.push(`Brand names in this store, never translated: ${input.glossary.join(', ')}.`)
  if (input.html) lines.push('Some values are HTML: keep every tag and attribute exactly, translate only the text between tags.')
  if (input.lines) lines.push('Some values are lists, one item a line: keep the same number of lines, in the same order.')
  lines.push('Do not add, drop or explain anything. Reply with only a JSON object with the same keys.')
  return lines.join('\n')
}

const NUMBERS = /\d+(?:[.,]\d+)*/g
const TAGS = /<\/?([a-z][a-z0-9-]*)\b[^>]*>/gi

const tagList = (s: string) => [...s.matchAll(TAGS)].map(m => m[1].toLowerCase()).sort().join(',')
const numberList = (s: string): string[] => [...(s.match(NUMBERS) ?? [])].sort()
const lineCount = (s: string) => s.split('\n').filter(l => l.trim()).length

/**
 * A reply value is kept only when it is real text that carries the source's numbers (and tags for html) and, when the
 * target is given, is written in its script.
 */
export function acceptTranslation(
  source: string,
  kind: FieldKind,
  value: unknown,
  target?: { locale: Locale; keep?: readonly string[]; from?: Locale | null }
): value is string {
  if (typeof value !== 'string') return false
  const out = value.trim()
  if (!out) return false
  if (out.length > Math.max(60, source.length * 4)) return false
  const have = numberList(out)
  for (const n of numberList(source)) {
    const at = have.indexOf(n)
    if (at === -1) return false
    have.splice(at, 1)
  }
  if (kind === 'html' && tagList(out) !== tagList(source)) return false
  if (kind === 'lines' && lineCount(out) !== lineCount(source)) return false
  return !target || !scriptProblem(source, out, target.locale, target.keep, target.from)
}

export function parseReply(content: string): Record<string, unknown> {
  const start = content.indexOf('{')
  const end = content.lastIndexOf('}')
  if (start === -1 || end <= start) throw new Error('reply has no JSON object')
  const parsed = JSON.parse(content.slice(start, end + 1))
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('reply is not a JSON object')
  return parsed as Record<string, unknown>
}

export type BatchResult = {
  values: Record<string, string>
  rejected: string[]
  /** Keys whose reply was cut off or unreadable even in the smallest batch. */
  unread?: string[]
  model: string
  /** What this call debits the store, in INR. */
  chargedInr: number
}

/** A reply that was cut off at the token limit or holds no JSON object. */
export class UnreadReply extends Error {}

type BatchInput = {
  locale: Locale
  policy: Exclude<FieldPolicy, 'keep'>
  context: string
  glossary: readonly string[]
  items: readonly TranslateItem[]
  /** The store the call is billed to: its tenant id, or 'platform'. */
  cacheNamespace: string
  /** A retry: a cached reply would be the one just rejected. */
  noCache?: boolean
  /** The source's language: a translation that repeats a source in Latin letters into another such language is refused. */
  from?: Locale | null
}

export async function translateBatch(input: BatchInput, splits = MAX_SPLITS): Promise<BatchResult> {
  const ai = await import('@/lib/shared/ai-client')
  const chars = input.items.reduce((n, i) => n + i.text.length, 0)
  const request = {
    feature: TRANSLATION_FEATURE,
    modelHint: 'copy' as const,
    jsonMode: true,
    temperature: 0.2,
    maxTokens: replyTokens(chars),
    cacheNamespace: input.cacheNamespace,
    ...(input.noCache ? { noCache: true } : {}),
    messages: [
      {
        role: 'system' as const,
        content: systemPrompt({ ...input, html: input.items.some(i => i.kind === 'html'), lines: input.items.some(i => i.kind === 'lines') }),
      },
      { role: 'user' as const, content: JSON.stringify(Object.fromEntries(input.items.map(i => [i.key, i.text]))) },
    ],
  }
  const res = await ai.aiChat(request)
  let chargedInr = 0
  try {
    chargedInr = await ai.chatPriceInr(request, res)
  } catch {
    // The debit itself is recorded by the client; only the figure shown is missing.
  }
  const model = `${res.provider}/${res.model}`.slice(0, 120)
  let reply: Record<string, unknown>
  try {
    reply = parseReply(res.content || '')
  } catch (err) {
    const unread = new UnreadReply(res.stopReason === 'max_tokens' ? 'reply cut off at the token limit' : err instanceof Error ? err.message : String(err))
    if (input.items.length < 2 || splits < 1) throw unread
    return translateHalves(input, splits - 1, { values: {}, rejected: [], model, chargedInr })
  }
  const values: Record<string, string> = {}
  const rejected: string[] = []
  for (const item of input.items) {
    const value = reply[item.key]
    if (acceptTranslation(item.text, item.kind, value, { locale: input.locale, keep: input.glossary, from: input.policy === 'translate' ? input.from : null })) values[item.key] = value.trim()
    else rejected.push(item.key)
  }
  return { values, rejected, model, chargedInr }
}

/** Each half gets the full budget for its own size. A half that still cannot be read is listed, not thrown. */
async function translateHalves(input: BatchInput, splits: number, out: BatchResult): Promise<BatchResult> {
  const half = Math.ceil(input.items.length / 2)
  for (const items of [input.items.slice(0, half), input.items.slice(half)]) {
    try {
      const part = await translateBatch({ ...input, items }, splits)
      Object.assign(out.values, part.values)
      out.rejected.push(...part.rejected)
      if (part.unread?.length) out.unread = [...(out.unread ?? []), ...part.unread]
      out.model = part.model
      out.chargedInr += part.chargedInr
    } catch (err) {
      if (!(err instanceof UnreadReply)) throw err
      out.unread = [...(out.unread ?? []), ...items.map(i => i.key)]
    }
  }
  return out
}
