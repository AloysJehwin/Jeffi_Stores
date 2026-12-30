// The note a save leaves for the browser: what changed and could be translated. A short-lived cookie, so every save
// path (server action, API call, publish) reaches the dialog without each form knowing about it. Pure.
import type { ContentEntityName } from './registry'

export const PROMPT_COOKIE = 'jeffi_translate_prompt'
export const PROMPT_SECONDS = 300

/** `fields` empty: too many to carry; the dialog lists what is missing or out of date. */
export type PromptItem = { entity: ContentEntityName; id: string; fields: string[] }

const MAX_ITEMS = 20
const MAX_BYTES = 3000

const size = (items: PromptItem[]) => encodeURIComponent(JSON.stringify(items)).length

export function encodePrompt(items: PromptItem[]): string {
  let list = items.slice(-MAX_ITEMS)
  if (size(list) > MAX_BYTES) list = list.map(i => ({ ...i, fields: [] }))
  while (list.length > 1 && size(list) > MAX_BYTES) list = list.slice(1)
  return JSON.stringify(list)
}

export function decodePrompt(raw: string | null | undefined): PromptItem[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(i => i && typeof i.entity === 'string' && typeof i.id === 'string' && Array.isArray(i.fields))
  } catch {
    return []
  }
}

/** Two saves in one request (sections and slides): one entry per record, fields joined. */
export function mergePrompt(had: PromptItem[], add: PromptItem[]): PromptItem[] {
  const out = new Map<string, PromptItem>()
  for (const item of [...had, ...add]) {
    const key = `${item.entity}:${item.id}`
    out.set(key, { ...item, fields: [...new Set([...(out.get(key)?.fields ?? []), ...item.fields])] })
  }
  return [...out.values()]
}
