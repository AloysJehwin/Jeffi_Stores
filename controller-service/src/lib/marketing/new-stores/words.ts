import { signed } from '@/components/admin/kit/format'
import { COUNTS, isCounted, type Cost, type CountKey, type GoalState, type Way, type WayNumbers } from './model'

// The words the page and the evening mail share. `t` speaks controller.marketing.newStores.

export type T = (key: string, values?: Record<string, string | number>) => string

export const rupees = (paise: number) => signed(paise / 100, undefined, { maximumFractionDigits: 0 })

/** "₹85", "unknown", or both when only a part is known. */
export function costWords(t: T, c: Cost): string {
  if (!c.gaps.length) return rupees(c.paise)
  return c.paise ? t('cost.partly', { amount: rupees(c.paise) }) : t('cost.unknown')
}

/** What a way brought, without the zeros: "12 contacts, 3 answers". */
// i18n-keys: controller.marketing.newStores.brought.*
export const broughtWords = (t: T, way: Way | null, n: WayNumbers): string[] =>
  COUNTS.filter((k: CountKey) => n[k] > 0 && (!way || isCounted(way, k))).map(k => t(`brought.${k}`, { count: n[k] }))

/** Where we stand, in one sentence. `day` writes a date. */
export function goalWords(t: T, s: GoalState, day: (d: string) => string): string {
  if (s.behind && s.due) return t('goal.behind', { count: s.behind, due: s.due.stores, day: day(s.due.day) })
  if (s.next) return t('goal.next', { count: s.next.stores, day: day(s.next.day) })
  return t('goal.reached')
}
