'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import type { ActivityChannel, DashboardActivity } from '../../../lib/dashboard/activity-types'
import { activityToInsights } from '../../../lib/dashboard/activity-insights'
import type { InsightsQuery } from '../../../lib/insights/series'
import { InsightsDrawer, type InsightsSection } from '../insights/InsightsDrawer'
import { WeekdayRhythm } from './WeekdayRhythm'
import { TimeToShip } from './TimeToShip'
import { ThroughputLines } from './ThroughputLines'
import { ProductShippedTable } from './ProductShippedTable'

export interface ActivityDrawerProps {
  /** The activity already loaded for the dashboard (26 weeks, all channels); later queries go through `load`. */
  activity: DashboardActivity
  open: boolean
  onClose: () => void
  storeName?: string
  /** YYYY-MM-DD of today, for the daily-average maths in the chart tooltip. */
  today?: string
  load: (next: { weeks: number; channel: ActivityChannel }) => Promise<DashboardActivity | null>
}

const CHANNELS: ActivityChannel[] = ['all', 'online', 'cod', 'business']

/** The dashboard's "Orders shipped" insights drawer: the 3D shipped-orders chart and fulfilment breakdowns. */
export function ActivityDrawer({ activity, open, onClose, storeName, today, load }: ActivityDrawerProps) {
  const t = useTranslations('admin.kit')
  const initial = useMemo(() => activityToInsights(activity, today), [activity, today])
  // i18n-keys: admin.kit.dashboard.activity.channels.*
  const channels = CHANNELS.map(value => ({ value, label: t(`dashboard.activity.channels.${value}`) }))
  const sections: InsightsSection<DashboardActivity>[] = [
    { title: t('dashboard.activity.sections.weekdayRhythm'), half: true, render: s => <WeekdayRhythm weekday={s.extra!.weekday} /> },
    {
      title: t('dashboard.activity.sections.timeToShip'),
      half: true,
      render: ({ extra: a }) => <TimeToShip buckets={a!.timeToShip} medianDays={a!.medianDaysToShip} within2dPct={a!.shippedWithin2dPct} />,
    },
    { title: t('dashboard.activity.sections.throughput'), render: ({ extra: a }) => <ThroughputLines throughput={a!.throughput} backlog={a!.backlog} /> },
    { title: t('dashboard.activity.sections.topProducts'), render: s => <ProductShippedTable products={s.extra!.topProducts} /> },
  ]
  return (
    <InsightsDrawer<DashboardActivity>
      open={open}
      onClose={onClose}
      subtitle={storeName}
      initial={initial}
      title={t('dashboard.activity.title')}
      copy={{ subject: t('dashboard.activity.title'), unit: t('dashboard.activity.unit'), noun: t('dashboard.activity.noun'), empty: t('dashboard.activity.empty') }}
      filter={{ label: t('dashboard.channel'), options: channels, initial: activity.channel }}
      sections={sections}
      exportKey="dashboard.activity"
      exportFilters={f => ({ channels: f && f !== 'all' ? [f] : CHANNELS.filter(c => c !== 'all') })}
      load={async (q: InsightsQuery) => {
        const next = await load({ weeks: q.weeks, channel: (q.filter ?? 'all') as ActivityChannel })
        return next && activityToInsights(next, today)
      }}
    />
  )
}
