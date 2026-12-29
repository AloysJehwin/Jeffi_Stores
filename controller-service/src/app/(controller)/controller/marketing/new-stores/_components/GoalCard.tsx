'use client'

import { useLocale, useTranslations } from 'next-intl'
import { btnPrimary } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/card'
import type { NewStoresView } from '@controller/lib/marketing/new-stores/model'
import { dayWords, goalWords, type T } from '@controller/lib/marketing/new-stores/words'

/** How many stores count, against the goal staff typed in. The same in every period. */
export default function GoalCard({ view: { goal, state, unseen, range }, onSet }: { view: Pick<NewStoresView, 'goal' | 'state' | 'unseen' | 'range'>; onSet?: () => void }) {
  const t = useTranslations('controller.marketing.newStores')
  const locale = useLocale()
  if (!goal || !state)
    return (
      <Card>
        <p className="text-sm font-semibold text-foreground">{t('goal.none')}</p>
        <p className="mt-1 text-sm text-foreground-muted">{t('goal.noneHint')}</p>
        {onSet && <button type="button" onClick={onSet} className={`${btnPrimary} mt-3`}>{t('goal.set')}</button>}
      </Card>
    )
  const at = (stores: number) => `${Math.min(100, (stores / goal.best) * 100)}%`
  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-2xl font-bold tabular-nums text-foreground">{t('goal.count', { count: state.stores, planned: goal.planned })}</p>
        <p className="text-sm text-foreground-muted">{goal.until < range.to ? t('goal.ended', { day: dayWords(goal.until, locale) }) : t('goal.daysLeft', { count: state.daysLeft })}</p>
      </div>
      <div
        role="meter"
        aria-label={t('settings.goal')}
        aria-valuenow={Math.min(state.stores, goal.best)}
        aria-valuemin={0}
        aria-valuemax={goal.best}
        aria-valuetext={t('goal.count', { count: state.stores, planned: goal.planned })}
        className="relative mt-3 h-2 rounded-full bg-surface-secondary"
      >
        <div className={`absolute inset-y-0 start-0 rounded-full ${state.behind ? 'bg-amber-500' : 'bg-primary-600'}`} style={{ width: at(state.stores) }} />
        {[goal.least, goal.planned].map((n, i) => <span key={i} aria-hidden className="absolute -inset-y-1 w-0.5 bg-foreground-muted" style={{ insetInlineStart: at(n) }} />)}
      </div>
      <p className="mt-2 text-xs text-foreground-muted">{t('goal.scale', { least: goal.least, planned: goal.planned, best: goal.best })}</p>
      <p className={`mt-3 text-sm font-medium ${state.behind ? 'text-amber-700 dark:text-amber-400' : 'text-foreground'}`}>{goalWords(t as T, state, locale)}</p>
      {state.left > 0 && <p className="mt-1 text-sm text-foreground-secondary">{t('goal.left', { count: state.left })}</p>}
      {unseen > 0 && <p className="mt-1 text-sm text-foreground-secondary">{t('goal.unseen', { count: unseen })}</p>}
      <p className="mt-1 text-xs text-foreground-muted">{t('goal.rule')}</p>
    </Card>
  )
}
