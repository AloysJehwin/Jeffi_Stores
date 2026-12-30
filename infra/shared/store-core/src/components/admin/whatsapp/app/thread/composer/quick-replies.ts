import { firstNameOf } from '@/components/admin/support/templates'
import type { WaQuickReply } from '@/lib/support/inbox-types'

export const fillName = (text: string, name: string | null | undefined) => text.replace(/\{name\}/g, firstNameOf(name) || 'there')

/** Where replies were kept before the team list (per browser). */
export const LOCAL_KEY = () => `jeffi:wa:quick-replies:${typeof window !== 'undefined' ? window.location.hostname : ''}`

/** The replies this browser saved itself (empty when none or unreadable). */
export function loadLocalReplies(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_KEY()) ?? 'null')
    if (Array.isArray(raw)) return raw.filter((x): x is string => typeof x === 'string' && !!x.trim())
  } catch {
    /* unavailable or corrupt */
  }
  return []
}

/** "/shortcut" being typed at the caret: at the start or after whitespace. */
export function slashQuery(text: string, caret: number): { start: number; query: string } | null {
  const m = /(^|\s)\/([a-z0-9_-]*)$/i.exec(text.slice(0, caret))
  return m ? { start: caret - m[2].length - 1, query: m[2].toLowerCase() } : null
}

/** Shortcuts starting with the query first, then those containing it. */
export function matchReplies(list: WaQuickReply[], query: string): WaQuickReply[] {
  if (!query) return list
  return [...list.filter(r => r.shortcut.startsWith(query)), ...list.filter(r => !r.shortcut.startsWith(query) && r.shortcut.includes(query))]
}

export const cleanShortcut = (s: string) => s.toLowerCase().replace(/^\/+/, '').replace(/[^a-z0-9_-]/g, '').slice(0, 32)

/** A shortcut for a saved text: its first words, unique among `taken`. */
export function shortcutFor(body: string, taken: Set<string>): string {
  const base = (body.toLowerCase().replace(/\{name\}/g, ' ').match(/[a-z0-9]+/g) ?? []).slice(0, 2).join('-') || 'reply'
  let s = base.slice(0, 28)
  for (let i = 2; taken.has(s); i++) s = `${base.slice(0, 28)}-${i}`
  taken.add(s)
  return s
}
