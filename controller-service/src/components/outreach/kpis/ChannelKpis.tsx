'use client'

import { useTranslations } from 'next-intl'
import { count, pct } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { GroupLabel, PctBadge } from '@/components/admin/kit/stats'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { delta, ratio } from '@/lib/overview/period'
import type { ChannelCard, ChannelMetric } from '@controller/lib/outreach/kpis/report'
import { TAB_AREAS, type AreaOf } from './areas'
import MetricInfo from './MetricInfo'

const WORSE_WHEN_UP = new Set(['failed', 'optedOut'])

// i18n-keys: controller.workflows.kpis.channels.metrics.*
/** One channel number: its share of the base and the change against the previous period, or "not recorded". */
export function ChannelStat({ metric: m }: { metric: ChannelMetric }) {
  const t = useTranslations('controller.workflows.kpis.channels')
  const label = t(`metrics.${m.id}`)
  if (m.value == null) {
    return (
      <div className="flex items-center justify-between gap-3 py-1">
        <span title={label} className="min-w-0 truncate text-xs text-foreground-muted">
          {label}
        </span>
        <span className="shrink-0 text-xs italic text-foreground-muted">{t('notRecorded')}</span>
      </div>
    )
  }
  const share = ratio(m.value, m.base)
  const change = delta(m.value, m.prev)
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <span title={label} className="min-w-0 truncate text-xs text-foreground-muted">
        {label}
      </span>
      <span className="shrink-0 text-end">
        <span className="text-sm font-bold tabular-nums text-foreground">{count(m.value)}</span>
        {(share != null || change != null) && (
          <span className="flex items-center justify-end gap-1.5 text-[11px] leading-tight tabular-nums text-foreground-muted">
            {share != null && <span>{pct(share)}</span>}
            {change != null && <PctBadge value={Math.round(change * 100)} invert={WORSE_WHEN_UP.has(m.id)} />}
          </span>
        )}
      </span>
    </div>
  )
}

// i18n-keys: controller.workflows.kpis.channels.names.*, controller.workflows.kpis.channels.measured.*, controller.workflows.kpis.channels.improve.*
/** WhatsApp, SMS, email, Showcase and store sign-ups for the same filters. */
export default function ChannelKpis({ channels, area = TAB_AREAS }: { channels: ChannelCard[]; area?: AreaOf }) {
  const t = useTranslations('controller.workflows.kpis')
  return (
    <section className="space-y-2">
      <GroupLabel title={t('sections.channels')} hint={t('sections.channelsHint')} />
      <WidgetArea area={area('channels')} kind="blocks" cols={3} className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {channels.map(c => {
          const name = t(`channels.names.${c.channel}`)
          return (
            <Card key={c.channel} title={name} action={<MetricInfo label={name} measured={t(`channels.measured.${c.channel}`)} improve={t(`channels.improve.${c.channel}`)} />}>
              <div className="divide-y divide-border-default">
                {c.metrics.map(m => (
                  <ChannelStat key={m.id} metric={m} />
                ))}
              </div>
            </Card>
          )
        })}
      </WidgetArea>
    </section>
  )
}
