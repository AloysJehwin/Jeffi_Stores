// The AI engine: one gateway call translates a batch of strings into one language, billed to the store. Everything
// here but translateBatch is pure.
import { LOCALE_INFO, asLocale, type Locale } from '@jeffi/i18n'
import type { FieldKind, FieldPolicy } from './registry'
import { LOCALE_SCRIPT, scriptProblem } from './script'

export const TRANSLATION_FEATURE = 'content_translation'

export type TranslateItem = { key: string; text: string; kind: FieldKind }

const MAX_BATCH_CHARS = 6000
const MAX_BATCH_ITEMS = 40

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
  target?: { locale: Locale; keep?: readonly string[] }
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
  return !target || !scriptProblem(source, out, target.locale, target.keep)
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
  model: string
  /** What this call debits the store, in INR. */
  chargedInr: number
}

export async function translateBatch(input: {
  locale: Locale
  policy: Exclude<FieldPolicy, 'keep'>
  context: string
  glossary: readonly string[]
  items: readonly TranslateItem[]
  /** The store the call is billed to: its tenant id, or 'platform'. */
  cacheNamespace: string
  /** A retry: a cached reply would be the one just rejected. */
  noCache?: boolean
}): Promise<BatchResult> {
  const ai = await import('@/lib/shared/ai-client')
  const chars = input.items.reduce((n, i) => n + i.text.length, 0)
  const request = {
    feature: TRANSLATION_FEATURE,
    modelHint: 'copy' as const,
    jsonMode: true,
    temperature: 0.2,
    // Indian scripts take about a token a character.
    maxTokens: Math.min(8000, Math.ceil(chars * 1.6) + 200),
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
  const reply = parseReply(res.content || '')
  const values: Record<string, string> = {}
  const rejected: string[] = []
  for (const item of input.items) {
    const value = reply[item.key]
    if (acceptTranslation(item.text, item.kind, value, { locale: input.locale, keep: input.glossary })) values[item.key] = value.trim()
    else rejected.push(item.key)
  }
  return { values, rejected, model: `${res.provider}/${res.model}`.slice(0, 120), chargedInr }
}
