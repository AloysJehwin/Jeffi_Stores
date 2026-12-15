import type { Translate } from '@controller/components/controller/infrastructure/format'
import type { SpendCategory } from '@controller/lib/overviews/tenant-spend-types'

// The Spend pages' category colours and names, and their links; safe in client components.

const c = (scale: 'accent' | 'primary' | 'secondary', shade: number) => `rgb(var(--c-${scale}-${shade}))`

export const CATEGORY_COLOR: Record<SpendCategory, string> = {
  ai: c('primary', 500),
  cloud: c('accent', 600),
  sms: c('accent', 400),
  whatsapp: c('accent', 200),
  email: c('primary', 300),
  push: c('secondary', 300),
  apis: c('primary', 700),
  delivery: c('accent', 800),
  other: c('secondary', 400),
}

// i18n-keys: controller.console.spend.categories.*
export const categoryText = (t: Translate, c: SpendCategory) => t(`spend.categories.${c}`)

/** A Spend page with the period kept. */
export function spendHref(path: string, q: { from?: string | null; to?: string | null }, extra: Record<string, string> = {}) {
  const p = new URLSearchParams(extra)
  if (q.from) p.set('from', q.from)
  if (q.to) p.set('to', q.to)
  const s = p.toString()
  return `${path}${s ? `?${s}` : ''}`
}
