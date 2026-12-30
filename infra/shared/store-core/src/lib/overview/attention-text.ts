import type { AttentionItem } from './attention'

type Translate = ((key: string, values?: Record<string, string | number>) => string) & { has: (key: string) => boolean }

// i18n-keys: admin.core.attention.*
/** An attention row's title and sub in the reader's language; the English the builder wrote when it carries no keys. */
export function attentionText(t: Translate, item: Pick<AttentionItem, 'title' | 'sub' | 'i18n'>): { title: string; sub?: string } {
  const i = item.i18n
  if (!i) return { title: item.title, sub: item.sub }
  const word = (key: string | undefined, fallback: string | undefined) => (key && t.has(`attention.${key}`) ? t(`attention.${key}`, i.params) : fallback)
  return { title: word(i.title, item.title) ?? item.title, sub: word(i.sub, item.sub) }
}
