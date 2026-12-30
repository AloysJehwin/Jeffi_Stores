import 'server-only'
import { AiTranslateUnavailable, aiChat, aiTransliterate, aiTranslate } from '@/lib/shared/ai-client'
import { chunkSegments } from '@/lib/i18n/content/mt'
import { classifyText, type TextClass } from './lang-detect'
import { isPhoneOnlyText } from './phone-only'
import { chooseEngine, type Engine } from './translate-engine'
import { languageLabel } from './types'

// Translating what the inbox shows. Per text: nothing when the reader already reads it, the free engine for native
// script and plain English, transliteration then the free engine for romanised text, the AI engine for mixed text and
// whenever a free step is down. Only the AI engine is billed; an empty AI wallet is reported, never thrown.

export interface InboxItem {
  id: string
  text: string
}
export interface InboxOutcome {
  translations: Record<string, string>
  /** Texts the reader already reads: nothing to show. */
  skipped: string[]
  failed: string[]
  /** The AI wallet could not pay: auto-translating should pause quietly. */
  walletEmpty: boolean
}

const AI_BATCH = 20
const DOWN_MS = 60_000
// When a free step last failed as unavailable: it is not retried for a minute, so every message is not a slow failure.
const downUntil = { free: 0, translit: 0 }

const isWalletError = (err: unknown) => (err as { name?: string } | null)?.name === 'AiWalletError'
const usable = (v: unknown): v is string => typeof v === 'string' && !!v.trim()

/** How the AI is told what the text is written in. */
export function sourceHint(cls: TextClass): string {
  const language = languageLabel(cls.lang)
  if (cls.kind === 'romanised') return `${language} written in English letters`
  if (cls.kind === 'mixed') return `${language} mixed with English`
  return language || 'unknown'
}

async function viaFree(group: InboxItem[], from: string, to: string, out: InboxOutcome, retry: InboxItem[]) {
  try {
    const translated: string[] = []
    for (const part of chunkSegments(group.map(i => i.text))) translated.push(...(await aiTranslate({ source: from, target: to, segments: part })).translations)
    group.forEach((item, i) => (usable(translated[i]) ? (out.translations[item.id] = translated[i].trim()) : out.failed.push(item.id)))
  } catch (err) {
    if (err instanceof AiTranslateUnavailable) {
      downUntil.free = Date.now() + DOWN_MS
      retry.push(...group)
    } else group.forEach(i => out.failed.push(i.id))
  }
}

async function viaTranslit(group: InboxItem[], from: string, to: string, out: InboxOutcome, retry: InboxItem[]) {
  let native: string[]
  try {
    native = []
    for (const part of chunkSegments(group.map(i => i.text))) native.push(...(await aiTransliterate({ lang: from, segments: part })).transliterations)
  } catch (err) {
    if (err instanceof AiTranslateUnavailable) downUntil.translit = Date.now() + DOWN_MS
    retry.push(...group)
    return
  }
  // If the free step then fails, the AI gets the romanised originals, not the converted text.
  const again: InboxItem[] = []
  await viaFree(group.map((item, i) => ({ id: item.id, text: native[i] })), from, to, out, again)
  const ids = new Set(again.map(i => i.id))
  retry.push(...group.filter(i => ids.has(i.id)))
}

async function viaAi(items: InboxItem[], to: string, out: InboxOutcome) {
  for (let at = 0; at < items.length; at += AI_BATCH) {
    const part = items.slice(at, at + AI_BATCH)
    if (out.walletEmpty) {
      part.forEach(i => out.failed.push(i.id))
      continue
    }
    try {
      const payload: Record<string, { from: string; text: string }> = {}
      part.forEach((item, i) => (payload[String(i)] = { from: sourceHint(classifyText(item.text)), text: item.text }))
      const r = await aiChat({
        messages: [
          {
            role: 'system',
            content:
              `You translate customer chat messages into ${languageLabel(to)}. Each value has "from" (what the text is written in; it may be a language typed in English letters, or two languages mixed) and "text". ` +
              'Understand romanised and mixed text the way a native speaker would. Keep the meaning and tone; sound natural. Keep unchanged: order numbers, amounts and currency, product names, SKUs, URLs, emails, phone numbers, codes and emoji. ' +
              'Reply with only a JSON object with the same keys, each value the translated string.',
          },
          { role: 'user', content: JSON.stringify(payload) },
        ],
        jsonMode: true,
        modelHint: 'fast',
        temperature: 0.2,
        maxTokens: Math.min(4000, 200 + part.reduce((n, i) => n + i.text.length * 3, 0)),
        noCache: true,
        feature: 'support_translate',
      })
      const reply = JSON.parse(r.content || '{}')
      part.forEach((item, i) => (usable(reply[String(i)]) ? (out.translations[item.id] = reply[String(i)].trim()) : out.failed.push(item.id)))
    } catch (err) {
      if (isWalletError(err)) out.walletEmpty = true
      part.forEach(i => out.failed.push(i.id))
    }
  }
}

/** Each item in `to`, by the cheapest engine that can read it. Never throws. */
export async function translateInbox(items: readonly InboxItem[], to: string): Promise<InboxOutcome> {
  const out: InboxOutcome = { translations: {}, skipped: [], failed: [], walletEmpty: false }
  const now = Date.now()
  const up = { free: now >= downUntil.free, translit: now >= downUntil.translit }
  const free = new Map<string, InboxItem[]>()
  const translit = new Map<string, InboxItem[]>()
  const ai: InboxItem[] = []
  for (const item of items) {
    // The stored marker of a message only the phone can show: nothing to translate.
    if (isPhoneOnlyText(item.text)) {
      out.skipped.push(item.id)
      continue
    }
    const cls = classifyText(item.text)
    const engine: Engine = chooseEngine(item.text, to, up, cls)
    const from = cls.lang ?? 'en'
    if (engine === 'skip') out.skipped.push(item.id)
    else if (engine === 'ai') ai.push(item)
    else {
      const bucket = engine === 'free' ? free : translit
      bucket.set(from, [...(bucket.get(from) ?? []), item])
    }
  }
  for (const [from, group] of translit) await viaTranslit(group, from, to, out, ai)
  for (const [from, group] of free) await viaFree(group, from, to, out, ai)
  await viaAi(ai, to, out)
  return out
}

/** A staff reply in the customer's language, for the preview: null `text` when it could not be made. */
export async function translateReply(text: string, to: string): Promise<{ text: string | null; same: boolean; walletEmpty: boolean }> {
  const r = await translateInbox([{ id: 'reply', text }], to)
  return { text: r.translations.reply ?? null, same: r.skipped.length > 0, walletEmpty: r.walletEmpty }
}
