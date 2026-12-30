'use client'

import { useLocale, useTranslations } from 'next-intl'
import { formatDate, ltrText } from '@jeffi/i18n'
import { change, pct } from '@/components/admin/kit/core'
import { changeStr } from '@/components/admin/kit/format'

// Small pieces shared by the admin Traffic tabs and a Showcase's analytics tabs.

export const ratio = (a: number, b: number) => (b > 0 ? a / b : null)

/** Small "+12.0%" next to a value, green when the move is good. */
export function Change({ cur, prev, invert }: { cur: number; prev: number; invert?: boolean }) {
  const t = useTranslations('admin.marketing')
  const d = change(cur, prev)
  if (d == null) return <span className="text-[11px] text-foreground-muted">{t('traffic.shared.new')}</span>
  const good = invert ? d < 0 : d > 0
  return (
    <span dir="ltr" className={`text-[11px] tabular-nums ${d === 0 ? 'text-foreground-muted' : good ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
      {changeStr(d * 100, { plus: true })}
    </span>
  )
}

/** Change in percentage points between two rates. */
export function PointChange({ cur, prev, invert }: { cur: number | null; prev: number | null; invert?: boolean }) {
  const t = useTranslations('admin.marketing')
  const locale = useLocale()
  if (cur == null || prev == null) return null
  const d = (cur - prev) * 100
  const good = invert ? d < 0 : d > 0
  return (
    <span className={`text-[11px] tabular-nums ${Math.abs(d) < 0.05 ? 'text-foreground-muted' : good ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
      {t('traffic.shared.points', { value: ltrText(`${d > 0 ? '+' : ''}${d.toFixed(1)}`, locale) })}
    </span>
  )
}

export const rateText = (a: number, b: number, d = 1) => pct(ratio(a, b), d)

/** English unless `words` is given; `useBucketLabel` supplies it. */
export function bucketLabel(bucket: string, kind: 'day' | 'week', words?: { locale: string; week: (date: string) => string }) {
  // A calendar day, the same in every zone.
  const s = formatDate(bucket.slice(0, 10), words?.locale, { day: 'numeric', month: 'short' }, 'UTC')
  if (kind !== 'week') return s
  return words ? words.week(s) : `wk ${s}`
}

export function useBucketLabel() {
  const locale = useLocale()
  const t = useTranslations('admin.marketing')
  const words = { locale, week: (date: string) => t('traffic.shared.week', { date }) }
  return (bucket: string, kind: 'day' | 'week') => bucketLabel(bucket, kind, words)
}

export function Note({ children }: { children: React.ReactNode }) {
  return <p className="text-xs text-foreground-muted">{children}</p>
}
