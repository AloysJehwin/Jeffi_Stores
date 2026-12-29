import { formatDate } from '@jeffi/i18n'
import { signed } from '@/components/admin/kit/format'
import { COUNTS, isCounted, type Cost, type GoalState, type Way, type WayNumbers } from './model'

// The words the page and the evening mail share. `t` speaks controller.marketing.newStores.

export type T = (key: string, values?: Record<string, string | number>) => string

export const rupees = (paise: number) => signed(paise / 100, undefined, { maximumFractionDigits: 0 })

/** A calendar day, "7 January". */
export const dayWords = (day: string, locale: string) => formatDate(new Date(`${day}T00:00:00Z`), locale, { day: 'numeric', month: 'long' }, 'UTC')

/** "₹85", "unknown", or "at least ₹85" when only a part is known. */
export function costWords(t: T, c: Cost): string {
  if (!c.gaps.length) return rupees(c.paise)
  return c.paise ? t('cost.partly', { amount: rupees(c.paise) }) : t('cost.unknown')
}

/** What a way brought and cost, without the zeros: "12 contacts, 3 answers, cost ₹85". Null when there was nothing. */
// i18n-keys: controller.marketing.newStores.brought.*
export function wayWords(t: T, way: Way | null, n: WayNumbers): string | null {
  const words = COUNTS.filter(k => n[k] > 0 && (!way || isCounted(way, k))).map(k => t(`brought.${k}`, { count: n[k] }))
  if (n.cost.paise || n.cost.gaps.length) words.push(t('cost.line', { cost: costWords(t, n.cost) }))
  return words.length ? words.join(', ') : null
}

/** Where we stand, in one sentence. */
export function goalWords(t: T, s: GoalState, locale: string): string {
  if (s.behind && s.due) return t('goal.behind', { count: s.behind, due: s.due.stores, day: dayWords(s.due.day, locale) })
  if (s.next) return t('goal.next', { count: s.next.stores, day: dayWords(s.next.day, locale) })
  return t('goal.reached')
}
