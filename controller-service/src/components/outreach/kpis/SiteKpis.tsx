'use client'

import { useTranslations } from 'next-intl'
import { count, pct } from '@/components/admin/kit/core'
import { GroupLabel } from '@/components/admin/kit/stats'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { delta } from '@/lib/overview/period'
import type { SiteKpis as Sites } from '@controller/lib/outreach/kpis/sites'
import { TAB_AREAS, type AreaOf } from './areas'
import { MetricKpi, useMetricName } from './MetricInfo'
import { oneDecimal, rupees, useWaitTime } from './format'

/** The Showcase sites the calls led to, against the previous period: how many went live, what each cost, how fast, and the wishes carried out. */
export default function SiteKpis({ sites: s, previous: p, area = TAB_AREAS }: { sites: Sites; previous: Sites; area?: AreaOf }) {
  const t = useTranslations('controller.workflows.kpis')
  const name = useMetricName()
  const wait = useWaitTime()
  return (
    <section className="space-y-2">
      <GroupLabel title={t('sections.sites')} hint={t('sections.sitesHint')} />
      <WidgetArea area={area('sites')}>
        <MetricKpi key="sites_live" id="sitesLive" label={name('sitesLive')} value={count(s.live)} delta={delta(s.live, p.live)} highlight />
        <MetricKpi
          key="cost_per_live_site"
          id="costPerLiveSite"
          label={name('costPerLiveSite')}
          value={rupees(s.costPerLivePaise)}
          delta={delta(s.costPerLivePaise, p.costPerLivePaise)}
          invert
          sub={t('sub.siteAndCalls', { sites: rupees(s.spendPaise), calls: rupees(s.callCostPaise) })}
        />
        <MetricKpi
          key="ai_per_site"
          id="aiPerSite"
          label={name('aiPerSite')}
          value={rupees(s.aiPerSitePaise)}
          delta={delta(s.aiPerSitePaise, p.aiPerSitePaise)}
          invert
          sub={s.roundsPerSite == null ? undefined : t('sub.rounds', { value: oneDecimal(s.roundsPerSite) })}
        />
        <MetricKpi
          key="answered_to_live"
          id="answeredToLive"
          label={name('answeredToLive')}
          value={pct(s.answeredLiveRate)}
          delta={delta(s.answeredLiveRate, p.answeredLiveRate)}
          sub={t('sub.ofAnswered', { count: s.answeredLive, total: s.answered })}
        />
        <MetricKpi
          key="time_to_live"
          id="timeToLive"
          label={name('timeToLive')}
          value={wait(s.toLiveP50Ms)}
          delta={delta(s.toLiveP50Ms, p.toLiveP50Ms)}
          invert
          sub={s.toLiveP90Ms == null ? undefined : t('sub.p90', { value: wait(s.toLiveP90Ms) })}
        />
        <MetricKpi
          key="wishes_done"
          id="wishesDone"
          label={name('wishesDone')}
          value={pct(s.wishesDoneRate)}
          delta={delta(s.wishesDoneRate, p.wishesDoneRate)}
          sub={t('sub.wishes', { done: s.wishesDone, asked: s.wishes, failed: s.wishesFailed })}
        />
      </WidgetArea>
    </section>
  )
}
